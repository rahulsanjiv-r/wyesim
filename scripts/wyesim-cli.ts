#!/usr/bin/env -S npx tsx
import fs from 'fs';
import path from 'path';
import YAML from 'yaml';
import {
  autoBalanceIntermediateTopology,
  buildChangeTicketPdfBytes,
  buildJsonAuditLog,
  buildRollupSummary,
  buildTechnicianCsvDiffPlan,
  ComplianceProfile,
  evaluatePreChangeValidation,
  IntermediateTopology,
  IntermediateTopologySchema,
  PatchMove,
} from '../packages/core/src/index';
import { evaluateRack } from '../src/engine/powerEngine';
import { autoBalance } from '../src/engine/autoBalancer';
import { parseNetboxYaml } from '../src/engine/netboxBridge';
import { DEMO_UNBALANCED_PRESET } from '../src/data/presets';
import { RackDeviceInstance, SimulationConfig } from '../src/types/power';

interface RackSnapshotFile {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}

interface RollupPayload {
  scope: 'power_panel' | 'site';
  scope_id: number | string;
  scope_name: string;
  racks: IntermediateTopology[];
}

function getFlagValue(args: string[], name: string): string | undefined {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  const idx = args.indexOf(name);
  if (idx !== -1 && idx + 1 < args.length && !args[idx + 1].startsWith('--')) {
    return args[idx + 1];
  }
  return undefined;
}

function printHelp() {
  console.log(`wyesim v1.0 — 3-Phase PDU Failover, Roll-Up & GitOps Audit CLI

Usage:
  wyesim check [file.json|file.yaml|-] [options]
  wyesim check --netbox-url <url> (--rack-id <id> | --power-panel-id <id> | --site-id <id>) [options]

Inputs:
  • Intermediate Schema v1.0 JSON (file or '-' for stdin)
  • Native wyesim JSON/YAML snapshot ({ config, devices })
  • NetBox DCIM rack YAML extract ({ rack, devices })
  • Live netbox-wyesim API (--netbox-url + --token + optional --branch)

Options:
  --netbox-url <url>       Base URL of NetBox (env: NETBOX_URL)
  --rack-id <id>           Rack ID to audit via /api/plugins/wyesim/racks/<id>/topology/
  --power-panel-id <id>    PowerPanel roll-up audit
  --site-id <id>           Site roll-up audit
  --token <token>          NetBox API token (env: NETBOX_TOKEN; supports v2 nbt_ Bearer & v1 Token)
  --branch <schema_id>     NetBox Branching schema header X-NetBox-Branch (env: NETBOX_BRANCH)
  --include-planned=bool   Include planned devices/cables (default: true)
  --compliance=<profile>   NEC_80 | IEC_100 | BS7671 | IS732
  --ambient=<C>            Override ambient temperature (°C)
  --thd=<pct>              Override SMPS 3rd harmonic THD (%)
  --balance                Run deterministic CSP auto-balancer before evaluating N-1
  --3-feed                 Evaluate legacy snapshot using physical 3-Feed N+1 (PDUs A/B/C)
  --format=<fmt>           json | table | csv | audit
  --export-pdf <path>      Write ITIL-ready PDF Change Ticket report
  --export-csv <path>      Write Technician CSV Patching Diff Plan
  --export-audit <path>    Write deterministic JSON Audit Log
  --ticket-ref <ref>       Change ticket identifier for PDF report header
  --strict                 Exit 1 on WARNING as well as FAIL
  -h, --help               Show this help message`);
}

function readStdin(): string {
  return fs.readFileSync(0, 'utf8');
}

function parseBool(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined) return fallback;
  const v = raw.trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return fallback;
}

function parseCompliance(raw: string | undefined): ComplianceProfile | undefined {
  if (!raw) return undefined;
  const norm = raw.trim().toUpperCase();
  if (norm === 'NEC_80' || norm === 'IEC_100' || norm === 'BS7671' || norm === 'IS732') {
    return norm;
  }
  throw new Error(`Invalid compliance profile: ${raw}`);
}

function isIntermediateSchema(obj: unknown): obj is IntermediateTopology {
  return (
    Boolean(obj) &&
    typeof obj === 'object' &&
    (obj as Record<string, unknown>).schema_version === '1.0' &&
    Array.isArray((obj as Record<string, unknown>).feeds)
  );
}

function isRollupPayload(obj: unknown): obj is RollupPayload {
  return (
    Boolean(obj) &&
    typeof obj === 'object' &&
    ((obj as Record<string, unknown>).scope === 'power_panel' ||
      (obj as Record<string, unknown>).scope === 'site') &&
    Array.isArray((obj as Record<string, unknown>).racks)
  );
}

async function fetchFromNetbox(args: string[]): Promise<IntermediateTopology | RollupPayload> {
  const baseUrl = (getFlagValue(args, '--netbox-url') ?? process.env.NETBOX_URL ?? '').replace(/\/+$/, '');
  if (!baseUrl) {
    throw new Error('Missing --netbox-url (or NETBOX_URL).');
  }
  const rackId = getFlagValue(args, '--rack-id');
  const panelId = getFlagValue(args, '--power-panel-id');
  const siteId = getFlagValue(args, '--site-id');
  const includePlanned = parseBool(getFlagValue(args, '--include-planned'), true);

  let endpoint: string;
  if (rackId) {
    endpoint = `/api/plugins/wyesim/racks/${encodeURIComponent(rackId)}/topology/?include_planned=${includePlanned}`;
  } else if (panelId) {
    endpoint = `/api/plugins/wyesim/power-panels/${encodeURIComponent(panelId)}/topology/?include_planned=${includePlanned}`;
  } else if (siteId) {
    endpoint = `/api/plugins/wyesim/sites/${encodeURIComponent(siteId)}/topology/?include_planned=${includePlanned}`;
  } else {
    throw new Error('Specify one of --rack-id, --power-panel-id, or --site-id with --netbox-url.');
  }

  const token = getFlagValue(args, '--token') ?? process.env.NETBOX_TOKEN;
  const branch = getFlagValue(args, '--branch') ?? process.env.NETBOX_BRANCH;
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (token) {
    headers.Authorization = token.startsWith('nbt_') ? `Bearer ${token}` : `Token ${token}`;
  }
  if (branch) {
    headers['X-NetBox-Branch'] = branch;
  }

  const res = await fetch(`${baseUrl}${endpoint}`, { headers });
  if (!res.ok) {
    throw new Error(`NetBox API ${endpoint} returned HTTP ${res.status} ${res.statusText}`);
  }
  return (await res.json()) as IntermediateTopology | RollupPayload;
}

function handleIntermediateTopology(
  rawTopo: IntermediateTopology,
  args: string[]
): number {
  const topology = IntermediateTopologySchema.parse(rawTopo);
  const complianceOverride = parseCompliance(getFlagValue(args, '--compliance'));
  const ambientArg = getFlagValue(args, '--ambient');
  const thdArg = getFlagValue(args, '--thd');
  const includePlannedArg = getFlagValue(args, '--include-planned');
  const shouldBalance = args.includes('--balance');
  const strict = args.includes('--strict');
  const format = getFlagValue(args, '--format') ?? 'json';
  const pdfOut = getFlagValue(args, '--export-pdf');
  const csvOut = getFlagValue(args, '--export-csv');
  const auditOut = getFlagValue(args, '--export-audit');
  const ticketRef = getFlagValue(args, '--ticket-ref');

  const options = {
    ...(complianceOverride ? { complianceProfile: complianceOverride } : {}),
    ...(ambientArg !== undefined ? { ambientTempC: Number(ambientArg) } : {}),
    ...(thdArg !== undefined ? { thirdHarmonicOverride: Number(thdArg) / 100 } : {}),
    ...(includePlannedArg !== undefined ? { includePlanned: parseBool(includePlannedArg, true) } : {}),
  };

  let targetTopology = topology;
  let moves: PatchMove[] = [];
  let validation = evaluatePreChangeValidation(topology, options);

  if (shouldBalance) {
    const bal = autoBalanceIntermediateTopology(topology, options);
    targetTopology = bal.balancedTopology;
    moves = bal.moves;
    validation = bal.afterValidation;
  }

  const auditLog = buildJsonAuditLog(topology, validation, moves);
  const csvPlan = buildTechnicianCsvDiffPlan(moves);

  if (csvOut) {
    fs.writeFileSync(path.resolve(process.cwd(), csvOut), `${csvPlan}\n`, 'utf8');
  }
  if (auditOut) {
    fs.writeFileSync(path.resolve(process.cwd(), auditOut), `${JSON.stringify(auditLog, null, 2)}\n`, 'utf8');
  }
  if (pdfOut) {
    const pdfBytes = buildChangeTicketPdfBytes(targetTopology, validation, moves, { ticketRef });
    fs.writeFileSync(path.resolve(process.cwd(), pdfOut), pdfBytes);
  }

  if (format === 'csv') {
    console.log(csvPlan);
  } else if (format === 'audit') {
    console.log(JSON.stringify(auditLog, null, 2));
  } else if (format === 'table') {
    console.log(
      `wyesim v1.0 | ${targetTopology.source.rack_name} | ${validation.steadyState.complianceProfile} | ${validation.overallVerdict} | ${validation.steadyState.totalActiveKw.toFixed(2)} kW / ${validation.steadyState.totalApparentKva.toFixed(2)} kVA`
    );
    console.log('Scenario             | Verdict | Trips | Shutdowns | Throttled');
    console.log('---------------------+---------+-------+-----------+----------');
    for (const [k, ev] of [['STEADY_STATE', validation.steadyState] as const, ...Object.entries(validation.n1Scenarios)]) {
      console.log(
        `${k.padEnd(20)} | ${ev.verdict.padEnd(7)} | ${String(ev.trippedBreakerCount).padEnd(5)} | ${String(ev.hardShutdownCount).padEnd(9)} | ${ev.throttledCount}`
      );
    }
    if (shouldBalance) {
      console.log(`Proposed moves: ${moves.length}`);
    }
  } else {
    console.log(
      JSON.stringify(
        {
          tool: 'wyesim',
          schema_version: '1.0',
          rack: targetTopology.source.rack_name,
          mode: shouldBalance ? 'auto-balanced' : 'audit',
          verdict: validation.overallVerdict,
          headline: validation.headline,
          activeKw: Number(validation.steadyState.totalActiveKw.toFixed(2)),
          apparentKva: Number(validation.steadyState.totalApparentKva.toFixed(2)),
          moves: moves.length,
          input_topology_sha256: auditLog.input_topology_sha256,
        },
        null,
        2
      )
    );
  }

  if (validation.overallVerdict === 'FAIL') return 1;
  if (strict && validation.overallVerdict === 'WARNING') return 1;
  return 0;
}

function handleRollupPayload(rollup: RollupPayload, args: string[]): number {
  const complianceOverride = parseCompliance(getFlagValue(args, '--compliance'));
  const ambientArg = getFlagValue(args, '--ambient');
  const thdArg = getFlagValue(args, '--thd');
  const strict = args.includes('--strict');
  const parsedRacks = rollup.racks.map((r) => IntermediateTopologySchema.parse(r));
  const summary = buildRollupSummary(parsedRacks, {
    ...(complianceOverride ? { complianceProfile: complianceOverride } : {}),
    ...(ambientArg !== undefined ? { ambientTempC: Number(ambientArg) } : {}),
    ...(thdArg !== undefined ? { thirdHarmonicOverride: Number(thdArg) / 100 } : {}),
  });
  console.log(
    JSON.stringify(
      {
        tool: 'wyesim',
        scope: rollup.scope,
        scope_id: rollup.scope_id,
        scope_name: rollup.scope_name,
        ...summary,
      },
      null,
      2
    )
  );
  if (summary.overallVerdict === 'FAIL') return 1;
  if (strict && summary.overallVerdict === 'WARNING') return 1;
  return 0;
}

function handleLegacySnapshot(snapshot: RackSnapshotFile, args: string[]): number {
  const shouldBalance = args.includes('--balance');
  const force3Feed = args.includes('--3-feed');
  const format = getFlagValue(args, '--format') ?? 'json';

  if (force3Feed) {
    snapshot = {
      ...snapshot,
      config: {
        ...snapshot.config,
        topologyMode: '3-feed-N+1',
        pduCModelId: snapshot.config.pduCModelId ?? snapshot.config.pduBModelId,
        feedCOnline: true,
      },
    };
  }

  const devices = shouldBalance
    ? autoBalance(snapshot.devices, snapshot.config).devices
    : snapshot.devices;
  const is3Feed = snapshot.config.topologyMode === '3-feed-N+1';

  const failA = evaluateRack(devices, { ...snapshot.config, feedAOnline: false, feedBOnline: true, feedCOnline: true });
  const failB = evaluateRack(devices, { ...snapshot.config, feedAOnline: true, feedBOnline: false, feedCOnline: true });
  const failC = is3Feed
    ? evaluateRack(devices, { ...snapshot.config, feedAOnline: true, feedBOnline: true, feedCOnline: false })
    : null;

  const output: Record<string, unknown> = {
    tool: 'wyesim',
    mode: shouldBalance ? 'auto-balanced' : 'audit',
    topology: snapshot.config.topologyMode ?? '2N',
    voltageStandard: snapshot.config.voltageStandard,
    deviceCount: devices.length,
    activeKw: Number((failA.totalActiveWatts / 1000).toFixed(2)),
    feedALoss: {
      trippedBranches: failA.trippedBranchCount,
      cascadeWaves: failA.cascadeWaves.length,
      offlineDevices: failA.hardShutdownCount,
      pduBUnbalancePct: Number(failA.pduB.currentUnbalancePct.toFixed(2)),
      pduBNeutralAmps: Number(failA.pduB.totalNeutralAmps.toFixed(2)),
    },
    feedBLoss: {
      trippedBranches: failB.trippedBranchCount,
      cascadeWaves: failB.cascadeWaves.length,
      offlineDevices: failB.hardShutdownCount,
      pduAUnbalancePct: Number(failB.pduA.currentUnbalancePct.toFixed(2)),
      pduANeutralAmps: Number(failB.pduA.totalNeutralAmps.toFixed(2)),
    },
  };

  if (failC) {
    output.feedCLoss = {
      trippedBranches: failC.trippedBranchCount,
      cascadeWaves: failC.cascadeWaves.length,
      offlineDevices: failC.hardShutdownCount,
      pduAUnbalancePct: Number(failC.pduA.currentUnbalancePct.toFixed(2)),
      pduBUnbalancePct: Number(failC.pduB.currentUnbalancePct.toFixed(2)),
    };
  }

  if (format === 'table') {
    console.log(
      `wyesim v1.0 | ${snapshot.config.voltageStandard} | ${snapshot.config.topologyMode ?? '2N'} | ${devices.length} devices | ${output.activeKw} kW`
    );
    console.log('Scenario      | Tripped | Waves | Offline | Max Unbal | Neutral');
    console.log('--------------+---------+-------+---------+-----------+--------');
    console.log(
      `Feed A Loss   | ${String(failA.trippedBranchCount).padEnd(7)} | ${String(failA.cascadeWaves.length).padEnd(5)} | ${String(failA.hardShutdownCount).padEnd(7)} | ${failA.pduB.currentUnbalancePct.toFixed(1).padEnd(8)}% | ${failA.pduB.totalNeutralAmps.toFixed(1)}A`
    );
    console.log(
      `Feed B Loss   | ${String(failB.trippedBranchCount).padEnd(7)} | ${String(failB.cascadeWaves.length).padEnd(5)} | ${String(failB.hardShutdownCount).padEnd(7)} | ${failB.pduA.currentUnbalancePct.toFixed(1).padEnd(8)}% | ${failB.pduA.totalNeutralAmps.toFixed(1)}A`
    );
  } else {
    console.log(JSON.stringify(output, null, 2));
  }

  if (
    failA.trippedBranchCount > 0 ||
    failB.trippedBranchCount > 0 ||
    (failC && failC.trippedBranchCount > 0) ||
    failA.hardShutdownCount > 0 ||
    failB.hardShutdownCount > 0 ||
    (failC && failC.hardShutdownCount > 0)
  ) {
    return 1;
  }
  return 0;
}

async function main() {
  const rawArgs = process.argv.slice(2);
  if (rawArgs.includes('-h') || rawArgs.includes('--help')) {
    printHelp();
    process.exit(0);
  }

  const args = rawArgs[0] === 'check' ? rawArgs.slice(1) : rawArgs;
  const useNetbox = Boolean(getFlagValue(args, '--netbox-url') || process.env.NETBOX_URL);

  if (useNetbox) {
    const data = await fetchFromNetbox(args);
    const code = isRollupPayload(data)
      ? handleRollupPayload(data, args)
      : handleIntermediateTopology(data, args);
    process.exit(code);
  }

  // Find positional file argument (skipping flag values)
  const flagsWithValues = new Set([
    '--netbox-url',
    '--rack-id',
    '--power-panel-id',
    '--site-id',
    '--token',
    '--branch',
    '--export-pdf',
    '--export-csv',
    '--export-audit',
    '--ticket-ref',
    '--format',
    '--compliance',
    '--ambient',
    '--thd',
    '--include-planned',
  ]);
  let fileArg: string | undefined;
  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === '-') {
      fileArg = '-';
      break;
    }
    if (tok.startsWith('-')) {
      if (flagsWithValues.has(tok) && !tok.includes('=')) i++;
      continue;
    }
    fileArg = tok;
    break;
  }

  if (!fileArg) {
    const code = handleLegacySnapshot(
      { config: { ...DEMO_UNBALANCED_PRESET.config, feedAOnline: false, feedBOnline: true }, devices: DEMO_UNBALANCED_PRESET.devices },
      args
    );
    process.exit(code);
  }

  const raw = fileArg === '-' ? readStdin() : fs.readFileSync(path.resolve(process.cwd(), fileArg), 'utf8');
  const ext = fileArg === '-' ? '.json' : path.extname(fileArg).toLowerCase();
  const parsed = ext === '.yaml' || ext === '.yml' ? YAML.parse(raw) : JSON.parse(raw);

  if (isIntermediateSchema(parsed)) {
    process.exit(handleIntermediateTopology(parsed, args));
  }
  if (isRollupPayload(parsed)) {
    process.exit(handleRollupPayload(parsed, args));
  }
  if (
    parsed &&
    typeof parsed === 'object' &&
    (parsed as Record<string, unknown>).config &&
    Array.isArray((parsed as Record<string, unknown>).devices)
  ) {
    process.exit(handleLegacySnapshot(parsed as RackSnapshotFile, args));
  }

  const nb = parseNetboxYaml(raw, DEMO_UNBALANCED_PRESET.config);
  if (nb.devices.length === 0) {
    throw new Error(`Could not parse rack devices from ${fileArg}: ${nb.warnings.join('; ') || 'no matched SKUs'}`);
  }
  process.exit(
    handleLegacySnapshot(
      { config: { ...DEMO_UNBALANCED_PRESET.config, ...nb.configPatch, feedAOnline: true, feedBOnline: true, feedCOnline: true }, devices: nb.devices },
      args
    )
  );
}

main().catch((err) => {
  console.error(`wyesim error: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(2);
});
