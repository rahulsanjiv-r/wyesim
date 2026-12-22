import { strToU8, zipSync } from 'fflate';
import {
  RackDeviceInstance,
  RackEvaluation,
  SimulationConfig,
} from '../types/power';
import {
  evaluateRack,
  getDeviceSpec,
  getPduSpec,
} from '../engine/powerEngine';
import { exportToNetboxYaml } from '../engine/netboxBridge';

export interface DiagnosticBundleFiles {
  'commissioning-sheet.csv': string;
  'rack-config.json': string;
  'netbox-rack.yaml': string;
  'n1-failover-report.txt': string;
}

export function buildCommissioningCsv(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): string {
  const pduA = getPduSpec(config.pduAModelId);
  const pduB = getPduSpec(config.pduBModelId);
  const pduC = getPduSpec(config.pduCModelId ?? config.pduBModelId);
  const is3Feed = (config.topologyMode ?? '2N') === '3-feed-N+1';
  const sorted = [...devices].sort((a, b) => b.uStart - a.uStart);

  const header = [
    'U-Slot',
    'Device',
    'Model',
    'Plug',
    'Feed',
    'Cord #',
    'PDU',
    'Branch',
    'Phase',
    'Outlet #',
    'Load Mode',
  ];

  const rows: string[][] = [header];

  for (const dev of sorted) {
    const spec = getDeviceSpec(dev.catalogId);
    const uRange = `U${dev.uStart}-U${dev.uStart + spec.uHeight - 1}`;

    const pushFeed = (
      feedLabel: 'A' | 'B' | 'C',
      cords: RackDeviceInstance['feedA'],
      pduSpec: ReturnType<typeof getPduSpec>
    ) => {
      cords.forEach((c, idx) => {
        const br = pduSpec.branches.find((b) => b.id === c.branchId);
        rows.push([
          uRange,
          dev.label,
          spec.model,
          spec.plug,
          `Feed ${feedLabel}`,
          `#${idx + 1}`,
          `PDU ${feedLabel} (${pduSpec.model})`,
          c.branchId,
          br?.phase ?? '-',
          `#${c.outletIndex + 1}`,
          dev.customWatts !== undefined ? `Telemetry (${dev.customWatts}W)` : dev.loadMode,
        ]);
      });
    };

    pushFeed('A', dev.feedA, pduA);
    pushFeed('B', dev.feedB, pduB);
    if (is3Feed && dev.feedC && dev.feedC.length > 0) {
      pushFeed('C', dev.feedC, pduC);
    }
  }

  return rows
    .map((r) => r.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');
}

function summarizeScenario(label: string, ev: RackEvaluation, isDelta: boolean): string {
  const lines: string[] = [];
  const totalKva =
    ev.pduA.apparentKva + ev.pduB.apparentKva + (ev.pduC ? ev.pduC.apparentKva : 0);
  lines.push(`--- ${label} ---`);
  lines.push(
    `  Active Power: ${(ev.totalActiveWatts / 1000).toFixed(2)} kW | Nominal: ${(ev.totalNominalWatts / 1000).toFixed(2)} kW | Apparent: ${totalKva.toFixed(2)} kVA`
  );
  lines.push(
    `  Tripped Branches: ${ev.trippedBranchCount} (Cascade Waves: ${ev.cascadeWaves.length}) | Offline Devices: ${ev.hardShutdownCount} | Throttled: ${ev.throttledCount}`
  );
  lines.push(
    `  PDU A: ${ev.pduA.apparentKva.toFixed(2)} kVA | Max Phase Unbalance ${ev.pduA.currentUnbalancePct.toFixed(1)}% | Neutral ${
      isDelta ? 'N/A (208V Delta)' : `${ev.pduA.totalNeutralAmps.toFixed(1)} A`
    }`
  );
  lines.push(
    `  PDU B: ${ev.pduB.apparentKva.toFixed(2)} kVA | Max Phase Unbalance ${ev.pduB.currentUnbalancePct.toFixed(1)}% | Neutral ${
      isDelta ? 'N/A (208V Delta)' : `${ev.pduB.totalNeutralAmps.toFixed(1)} A`
    }`
  );
  if (ev.pduC) {
    lines.push(
      `  PDU C: ${ev.pduC.apparentKva.toFixed(2)} kVA | Max Phase Unbalance ${ev.pduC.currentUnbalancePct.toFixed(1)}% | Neutral ${
        isDelta ? 'N/A (208V Delta)' : `${ev.pduC.totalNeutralAmps.toFixed(1)} A`
      }`
    );
  }
  if (ev.cascadeWaves.length > 0) {
    for (const w of ev.cascadeWaves) {
      lines.push(
        `  Wave ${w.wave}: Tripped [${w.trippedBranches.join(', ')}]${
          w.affectedDevices.length > 0 ? ` -> Affected [${w.affectedDevices.join(', ')}]` : ''
        }`
      );
    }
  }
  return lines.join('\n');
}

export function buildFailoverReportText(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): string {
  const isDelta = config.voltageStandard === '208V-DELTA';
  const is3Feed = (config.topologyMode ?? '2N') === '3-feed-N+1';

  const normal = evaluateRack(devices, {
    ...config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const failA = evaluateRack(devices, {
    ...config,
    feedAOnline: false,
    feedBOnline: true,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const failB = evaluateRack(devices, {
    ...config,
    feedAOnline: true,
    feedBOnline: false,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const failC = is3Feed
    ? evaluateRack(devices, {
        ...config,
        feedAOnline: true,
        feedBOnline: true,
        feedCOnline: false,
        trippedBranchOverrides: [],
      })
    : null;

  const sections = [
    'WYESIM 3-PHASE COMMISSIONING & N-1 FAILOVER DIAGNOSTIC REPORT',
    `Generated: ${new Date().toISOString()}`,
    `Voltage Standard: ${config.voltageStandard} | Topology: ${config.topologyMode ?? '2N'} | Hot Aisle: ${config.ambientTempC}°C`,
    `PDU A: ${getPduSpec(config.pduAModelId).model} | PDU B: ${getPduSpec(config.pduBModelId).model}${
      is3Feed ? ` | PDU C: ${getPduSpec(config.pduCModelId ?? config.pduBModelId).model}` : ''
    }`,
    `Mounted Devices: ${devices.length}`,
    '',
    summarizeScenario('Normal Operation (All Feeds Energized)', normal, isDelta),
    '',
    summarizeScenario('N-1 Fault: Utility Feed A Loss', failA, isDelta),
    '',
    summarizeScenario('N-1 Fault: Utility Feed B Loss', failB, isDelta),
  ];

  if (failC) {
    sections.push('', summarizeScenario('N-1 Fault: Utility Feed C Loss', failC, isDelta));
  }

  sections.push(
    '',
    'ENGINEERING NOTICE:',
    'Simulation estimates steady-state RMS load, NEC 210.20(A) continuous limits, thermal derating, and triplen neutral stacking.',
    'Final breaker coordination, short-circuit, and arc-flash studies must be reviewed and stamped by a licensed Professional Engineer (PE).'
  );

  return sections.join('\n');
}

export function buildDiagnosticBundleFiles(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): DiagnosticBundleFiles {
  return {
    'commissioning-sheet.csv': buildCommissioningCsv(devices, config),
    'rack-config.json': `${JSON.stringify({ v: 1, config, devices }, null, 2)}\n`,
    'netbox-rack.yaml': exportToNetboxYaml(devices, config),
    'n1-failover-report.txt': buildFailoverReportText(devices, config),
  };
}

/**
 * Packages the complete commissioning & failover diagnostic bundle into a single
 * standard ZIP archive using fflate.zipSync (zero server dependency).
 */
export function buildDiagnosticZipBytes(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): Uint8Array {
  const files = buildDiagnosticBundleFiles(devices, config);
  return zipSync(
    {
      'commissioning-sheet.csv': strToU8(files['commissioning-sheet.csv']),
      'rack-config.json': strToU8(files['rack-config.json']),
      'netbox-rack.yaml': strToU8(files['netbox-rack.yaml']),
      'n1-failover-report.txt': strToU8(files['n1-failover-report.txt']),
    },
    { level: 6 }
  );
}
