import YAML from 'yaml';
import {
  OutletAssignment,
  PowerTopologyMode,
  RackDeviceInstance,
  ServerPowerMode,
  SimulationConfig,
  VoltageStandard,
} from '../types/power';
import {
  DEVICE_CATALOG,
  getDeviceSpec,
  getPduSpec,
} from './powerEngine';
import { allocateFreeOutlet } from '../utils/bomParser';

export interface NetboxImportResult {
  rackName: string;
  devices: RackDeviceInstance[];
  configPatch: Partial<SimulationConfig>;
  matchedCount: number;
  skippedDevices: Array<{ name: string; model: string; reason: string }>;
  warnings: string[];
}

export const SAMPLE_NETBOX_RACK_YAML = `# NetBox DCIM Rack Extract — Compatible with wyesim NetBox Bridge
rack:
  name: HALL-B-R04-C12
  site: us-west-dc2
  u_height: 42
  custom_fields:
    voltage_standard: 415V-NA
    topology_mode: 2N
    ambient_temp_c: 32
    pdu_a_model: raritan-px4
    pdu_b_model: raritan-px4

devices:
  - name: gpu-node-01
    device_type:
      manufacturer: NVIDIA
      model: DGX H100
    position: 1
    custom_fields:
      load_mode: max
  - name: gpu-node-02
    device_type:
      manufacturer: Dell
      model: PowerEdge XE9680
    position: 11
    custom_fields:
      load_mode: typical
  - name: gpu-node-03
    device_type:
      manufacturer: Supermicro
      model: AS-8125GS-TNHR
    position: 19
    custom_fields:
      load_mode: typical
  - name: storage-f710-01
    device_type:
      manufacturer: Dell
      model: PowerScale F710
    position: 30
    custom_fields:
      load_mode: typical
  - name: eth-tor-01
    device_type:
      manufacturer: NVIDIA
      model: Spectrum-4 SN5600
    position: 40
    custom_fields:
      load_mode: max
  - name: ib-spine-01
    device_type:
      manufacturer: NVIDIA
      model: Quantum-2 QM9700
    position: 42
    custom_fields:
      load_mode: max
`;

function matchCatalogIdFromNetbox(modelText: string, manufacturer = ''): string | null {
  const haystack = `${manufacturer} ${modelText}`.toLowerCase().trim();
  if (!haystack) return null;

  // Exact ID or exact model substring match first
  for (const spec of DEVICE_CATALOG) {
    if (
      haystack === spec.id ||
      haystack.includes(spec.id) ||
      haystack.includes(spec.model.toLowerCase())
    ) {
      return spec.id;
    }
  }

  // Known DCIM model aliases
  if (/dgx[\s-]?h100|dgx[\s-]?h200/i.test(haystack)) return 'dgx-h100';
  if (/xe9680/i.test(haystack)) return 'dell-xe9680';
  if (/8125gs|as-8125|supermicro.*hgx/i.test(haystack)) return 'sm-8125gs';
  if (/r760xa/i.test(haystack)) return 'dell-r760xa';
  if (/f710|powerscale/i.test(haystack)) return 'dell-f710';
  if (/qm9700|quantum-2/i.test(haystack)) return 'nv-qm9700';
  if (/sn5600|spectrum-4/i.test(haystack)) return 'nv-sn5600';

  return null;
}

function parseVoltageStandard(val: unknown): VoltageStandard | undefined {
  if (typeof val !== 'string') return undefined;
  const norm = val.trim().toUpperCase();
  if (norm === '415V-NA' || norm === '415V') return '415V-NA';
  if (norm === '400V-IEC' || norm === '400V') return '400V-IEC';
  if (norm === '208V-DELTA' || norm === '208V') return '208V-DELTA';
  return undefined;
}

function parseTopologyMode(val: unknown): PowerTopologyMode | undefined {
  if (typeof val !== 'string') return undefined;
  const norm = val.trim().toLowerCase();
  if (norm === '3-feed-n+1' || norm === '3-feed' || norm === 'n+1') return '3-feed-N+1';
  if (norm === '2n') return '2N';
  return undefined;
}

function isRangeFree(
  occupiedSlots: Set<number>,
  uStart: number,
  uHeight: number
): boolean {
  if (uStart < 1 || uStart + uHeight - 1 > 42) return false;
  for (let u = uStart; u < uStart + uHeight; u++) {
    if (occupiedSlots.has(u)) return false;
  }
  return true;
}

function findNextFreeSlot(
  occupiedSlots: Set<number>,
  uHeight: number,
  preferTop: boolean
): number | null {
  if (preferTop) {
    for (let u = 42 - uHeight + 1; u >= 1; u--) {
      if (isRangeFree(occupiedSlots, u, uHeight)) return u;
    }
  } else {
    for (let u = 1; u <= 42 - uHeight + 1; u++) {
      if (isRangeFree(occupiedSlots, u, uHeight)) return u;
    }
  }
  return null;
}

/**
 * Parses a NetBox DCIM rack YAML (or JSON) export into verified wyesim
 * RackDeviceInstance[] and SimulationConfig overrides.
 */
export function parseNetboxYaml(
  raw: string,
  baseConfig: SimulationConfig
): NetboxImportResult {
  const warnings: string[] = [];
  const skippedDevices: Array<{ name: string; model: string; reason: string }> = [];

  if (!raw.trim()) {
    return {
      rackName: 'Unnamed Rack',
      devices: [],
      configPatch: {},
      matchedCount: 0,
      skippedDevices: [],
      warnings: ['NetBox YAML input is empty.'],
    };
  }

  let parsed: unknown;
  try {
    parsed = YAML.parse(raw);
  } catch (err) {
    return {
      rackName: 'Invalid YAML',
      devices: [],
      configPatch: {},
      matchedCount: 0,
      skippedDevices: [],
      warnings: [
        `YAML parse error: ${err instanceof Error ? err.message : String(err)}`,
      ],
    };
  }

  if (!parsed || typeof parsed !== 'object') {
    return {
      rackName: 'Invalid NetBox Extract',
      devices: [],
      configPatch: {},
      matchedCount: 0,
      skippedDevices: [],
      warnings: ['Root NetBox document must be a YAML mapping containing a "devices" list.'],
    };
  }

  const doc = parsed as Record<string, unknown>;
  const rackObj = (doc.rack && typeof doc.rack === 'object' ? doc.rack : {}) as Record<
    string,
    unknown
  >;
  const rackCf = (
    rackObj.custom_fields && typeof rackObj.custom_fields === 'object'
      ? rackObj.custom_fields
      : {}
  ) as Record<string, unknown>;

  const rackName =
    typeof rackObj.name === 'string' && rackObj.name.trim()
      ? rackObj.name.trim()
      : 'NetBox Rack';

  const configPatch: Partial<SimulationConfig> = {};
  const vStd = parseVoltageStandard(rackCf.voltage_standard ?? rackObj.voltage_standard);
  if (vStd) configPatch.voltageStandard = vStd;

  const topo = parseTopologyMode(rackCf.topology_mode ?? rackObj.topology_mode);
  if (topo) configPatch.topologyMode = topo;

  const ambientRaw = Number(rackCf.ambient_temp_c ?? rackObj.ambient_temp_c);
  if (Number.isFinite(ambientRaw) && ambientRaw >= 20 && ambientRaw <= 65) {
    configPatch.ambientTempC = Math.round(ambientRaw);
  }

  const pduAModelId =
    typeof rackCf.pdu_a_model === 'string' ? rackCf.pdu_a_model : baseConfig.pduAModelId;
  const pduBModelId =
    typeof rackCf.pdu_b_model === 'string' ? rackCf.pdu_b_model : baseConfig.pduBModelId;
  const pduCModelId =
    typeof rackCf.pdu_c_model === 'string'
      ? rackCf.pdu_c_model
      : baseConfig.pduCModelId ?? pduBModelId;

  if (typeof rackCf.pdu_a_model === 'string') configPatch.pduAModelId = pduAModelId;
  if (typeof rackCf.pdu_b_model === 'string') configPatch.pduBModelId = pduBModelId;
  if (typeof rackCf.pdu_c_model === 'string') configPatch.pduCModelId = pduCModelId;

  const rawDevices = Array.isArray(doc.devices)
    ? doc.devices
    : Array.isArray(doc.results)
    ? doc.results
    : [];

  if (rawDevices.length === 0) {
    warnings.push('No "devices" entries found in NetBox YAML extract.');
  }

  const pduASpec = getPduSpec(pduAModelId);
  const pduBSpec = getPduSpec(pduBModelId);
  const pduCSpec = getPduSpec(pduCModelId);
  const effectiveTopo = configPatch.topologyMode ?? baseConfig.topologyMode ?? '2N';

  const occupiedSlots = new Set<number>();
  const occupiedOutlets = new Set<string>();
  const devices: RackDeviceInstance[] = [];

  rawDevices.forEach((entry, index) => {
    if (!entry || typeof entry !== 'object') return;
    const item = entry as Record<string, unknown>;
    const name =
      typeof item.name === 'string' && item.name.trim()
        ? item.name.trim()
        : `netbox-dev-${index + 1}`;

    let modelStr = '';
    let manufacturerStr = '';
    if (typeof item.device_type === 'string') {
      modelStr = item.device_type;
    } else if (item.device_type && typeof item.device_type === 'object') {
      const dt = item.device_type as Record<string, unknown>;
      modelStr = String(dt.model ?? dt.slug ?? dt.display ?? '');
      if (typeof dt.manufacturer === 'string') {
        manufacturerStr = dt.manufacturer;
      } else if (dt.manufacturer && typeof dt.manufacturer === 'object') {
        manufacturerStr = String(
          (dt.manufacturer as Record<string, unknown>).name ?? ''
        );
      }
    } else if (typeof item.model === 'string') {
      modelStr = item.model;
    } else if (typeof item.catalogId === 'string') {
      modelStr = item.catalogId;
    }

    const catalogId = matchCatalogIdFromNetbox(modelStr, manufacturerStr);
    if (!catalogId) {
      skippedDevices.push({
        name,
        model: modelStr || '(unspecified)',
        reason: 'No matching verified SKU in wyesim /catalog/servers/.',
      });
      return;
    }

    const spec = getDeviceSpec(catalogId);
    const desiredPos = Number(item.position ?? item.uStart);
    let uStart: number | null = null;

    if (
      Number.isInteger(desiredPos) &&
      isRangeFree(occupiedSlots, desiredPos, spec.uHeight)
    ) {
      uStart = desiredPos;
    } else {
      uStart = findNextFreeSlot(occupiedSlots, spec.uHeight, spec.category === 'network');
      if (Number.isInteger(desiredPos) && uStart !== null) {
        warnings.push(
          `${name} requested U${desiredPos}, shifted to U${uStart} to avoid U-slot overlap.`
        );
      }
    }

    if (uStart === null) {
      skippedDevices.push({
        name,
        model: spec.model,
        reason: `No contiguous ${spec.uHeight}U slot remaining in 42U rack.`,
      });
      return;
    }

    for (let u = uStart; u < uStart + spec.uHeight; u++) {
      occupiedSlots.add(u);
    }

    const cf = (
      item.custom_fields && typeof item.custom_fields === 'object'
        ? item.custom_fields
        : {}
    ) as Record<string, unknown>;

    const loadMode: ServerPowerMode =
      cf.load_mode === 'typical' || item.loadMode === 'typical' ? 'typical' : 'max';
    const customWattsRaw = Number(cf.watts ?? cf.active_watts);
    const customWatts =
      Number.isFinite(customWattsRaw) && customWattsRaw > 0
        ? Math.round(customWattsRaw)
        : undefined;

    const feedA: OutletAssignment[] = [];
    const feedB: OutletAssignment[] = [];
    let feedC: OutletAssignment[] | undefined;

    if (effectiveTopo === '3-feed-N+1' && spec.psuCount >= 6) {
      const perFeed = Math.max(1, Math.floor(spec.psuCount / 3));
      feedC = [];
      for (let c = 0; c < perFeed; c++) {
        feedA.push(allocateFreeOutlet(pduASpec, 'A', spec.plug, occupiedOutlets, index + c));
        feedB.push(allocateFreeOutlet(pduBSpec, 'B', spec.plug, occupiedOutlets, index + c));
        feedC.push(allocateFreeOutlet(pduCSpec, 'C', spec.plug, occupiedOutlets, index + c));
      }
    } else {
      for (let c = 0; c < spec.psusPerFeed; c++) {
        feedA.push(allocateFreeOutlet(pduASpec, 'A', spec.plug, occupiedOutlets, index + c));
        feedB.push(allocateFreeOutlet(pduBSpec, 'B', spec.plug, occupiedOutlets, index + c));
      }
    }

    devices.push({
      instanceId: `nb-${catalogId}-${index + 1}`,
      catalogId,
      label: name,
      uStart,
      loadMode,
      customWatts,
      thirdHarmonicRatio: spec.defaultThirdHarmonicRatio,
      feedA,
      feedB,
      feedC,
    });
  });

  return {
    rackName,
    devices,
    configPatch,
    matchedCount: devices.length,
    skippedDevices,
    warnings,
  };
}

/**
 * Exports the current wyesim rack layout and PDU wiring into a clean,
 * NetBox-compatible YAML document ready for GitOps / DCIM commits.
 */
export function exportToNetboxYaml(
  devices: RackDeviceInstance[],
  config: SimulationConfig,
  rackName = 'WYESIM-42U-BAY-01'
): string {
  const pduA = getPduSpec(config.pduAModelId);
  const pduB = getPduSpec(config.pduBModelId);
  const pduC = getPduSpec(config.pduCModelId ?? config.pduBModelId);
  const is3Feed = (config.topologyMode ?? '2N') === '3-feed-N+1';

  const sorted = [...devices].sort((a, b) => b.uStart - a.uStart);

  const payload = {
    rack: {
      name: rackName,
      u_height: 42,
      custom_fields: {
        voltage_standard: config.voltageStandard,
        topology_mode: config.topologyMode ?? '2N',
        ambient_temp_c: config.ambientTempC,
        pdu_a_model: pduA.id,
        pdu_b_model: pduB.id,
        ...(is3Feed ? { pdu_c_model: pduC.id } : {}),
      },
    },
    devices: sorted.map((dev) => {
      const spec = getDeviceSpec(dev.catalogId);
      const powerPorts = [
        ...dev.feedA.map((c, idx) => ({
          name: `PSU-A${idx + 1}`,
          type: `iec-60320-${spec.plug.toLowerCase()}`,
          connected_pdu: `PDU-A (${pduA.model})`,
          branch: c.branchId,
          outlet: c.outletIndex + 1,
        })),
        ...dev.feedB.map((c, idx) => ({
          name: `PSU-B${idx + 1}`,
          type: `iec-60320-${spec.plug.toLowerCase()}`,
          connected_pdu: `PDU-B (${pduB.model})`,
          branch: c.branchId,
          outlet: c.outletIndex + 1,
        })),
        ...(is3Feed && dev.feedC
          ? dev.feedC.map((c, idx) => ({
              name: `PSU-C${idx + 1}`,
              type: `iec-60320-${spec.plug.toLowerCase()}`,
              connected_pdu: `PDU-C (${pduC.model})`,
              branch: c.branchId,
              outlet: c.outletIndex + 1,
            }))
          : []),
      ];

      return {
        name: dev.label,
        device_type: {
          manufacturer: spec.vendor,
          model: spec.model,
          slug: spec.id,
          u_height: spec.uHeight,
        },
        position: dev.uStart,
        face: 'front',
        custom_fields: {
          load_mode: dev.loadMode,
          ...(dev.customWatts !== undefined ? { active_watts: dev.customWatts } : {}),
          third_harmonic_ratio: Number(
            (dev.thirdHarmonicRatio ?? spec.defaultThirdHarmonicRatio).toFixed(2)
          ),
        },
        power_ports: powerPorts,
      };
    }),
  };

  return `# Exported by wyesim v1.0 — NetBox DCIM Rack YAML\n${YAML.stringify(payload)}`;
}
