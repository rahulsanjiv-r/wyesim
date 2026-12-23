import {
  IntermediateDevice,
  IntermediateFeed,
  IntermediatePdu,
  IntermediateTopology,
} from '../schema/intermediateSchema';
import {
  evaluatePreChangeValidation,
  IntermediateEvalOptions,
  ValidationVerdict,
} from './intermediateEngine';
import { nowMs } from '../utils/hash';

export interface TurboBulkRecord {
  model: string;
  pk: number | string;
  [key: string]: unknown;
}

export interface TurboBulkAuditResult {
  totalRecords: number;
  rackCount: number;
  deviceCount: number;
  passCount: number;
  warningCount: number;
  failCount: number;
  overallVerdict: ValidationVerdict;
  elapsedMs: number;
  racksPerSec: number;
  worstRacks: Array<{
    rackId: number | string;
    rackName: string;
    verdict: ValidationVerdict;
    headline: string;
    activeKw: number;
  }>;
}

function asStr(v: unknown, fallback = ''): string {
  return typeof v === 'string' && v.trim() !== '' ? v : fallback;
}

function asNum(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : fallback;
}

function inferGroup(name: string, idx: number): string {
  const u = name.toUpperCase();
  if (u.includes('FEED-C') || u.includes('PANEL-C') || u.endsWith('-C')) return 'C';
  if (u.includes('FEED-B') || u.includes('PANEL-B') || u.endsWith('-B')) return 'B';
  if (u.includes('FEED-A') || u.includes('PANEL-A') || u.endsWith('-A')) return 'A';
  return (['A', 'B', 'C'] as const)[idx % 3];
}

function normalizeStatus(raw: unknown): 'active' | 'planned' | 'offline' | 'decommissioning' {
  const s = asStr(raw, 'active').toLowerCase();
  if (s === 'planned' || s === 'offline' || s === 'decommissioning') return s;
  return 'active';
}

function normalizeLeg(raw: unknown, topology: IntermediateFeed['topology']): 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC' {
  if (topology === 'DC') return 'DC';
  const s = asStr(raw, 'A').toUpperCase();
  if (s === 'L1' || s === 'L2' || s === 'L3' || s === 'L12' || s === 'L23' || s === 'L31') return s;
  if (topology === '3P_DELTA') {
    if (s === 'B') return 'L23';
    if (s === 'C') return 'L31';
    return 'L12';
  }
  if (s === 'B') return 'L2';
  if (s === 'C') return 'L3';
  return 'L1';
}

/**
 * Single-pass O(N) assembler converting NetBox TurboBulk PostgreSQL COPY JSONL records
 * into Intermediate Schema v1.0 topologies (supports 10,000+ devices without ORM overhead).
 */
export function assembleTopologiesFromTurboBulkRecords(
  records: TurboBulkRecord[],
  options: { includePlanned?: boolean; complianceProfile?: IntermediateTopology['compliance_profile'] } = {}
): IntermediateTopology[] {
  const includePlanned = options.includePlanned ?? true;
  const complianceProfile = options.complianceProfile ?? 'NEC_80';

  const racks = new Map<string, TurboBulkRecord>();
  const panels = new Map<string, TurboBulkRecord>();
  const feedsByRack = new Map<string, TurboBulkRecord[]>();
  const feedsById = new Map<string, TurboBulkRecord>();
  const devicesByRack = new Map<string, TurboBulkRecord[]>();
  const devicesById = new Map<string, TurboBulkRecord>();
  const portsByDevice = new Map<string, TurboBulkRecord[]>();
  const portsById = new Map<string, TurboBulkRecord>();
  const outletsByDevice = new Map<string, TurboBulkRecord[]>();
  const outletsById = new Map<string, TurboBulkRecord>();
  const cablePeer = new Map<string, { model: string; pk: string }>();

  for (const rec of records) {
    const model = asStr(rec.model).toLowerCase();
    const key = String(rec.pk);
    switch (model) {
      case 'dcim.rack':
        racks.set(key, rec);
        break;
      case 'dcim.powerpanel':
        panels.set(key, rec);
        break;
      case 'dcim.powerfeed': {
        feedsById.set(key, rec);
        const rackKey = rec.rack_id !== undefined && rec.rack_id !== null ? String(rec.rack_id) : '';
        if (rackKey) {
          let arr = feedsByRack.get(rackKey);
          if (!arr) feedsByRack.set(rackKey, (arr = []));
          arr.push(rec);
        }
        break;
      }
      case 'dcim.device': {
        devicesById.set(key, rec);
        const rackKey = rec.rack_id !== undefined && rec.rack_id !== null ? String(rec.rack_id) : '';
        if (rackKey) {
          let arr = devicesByRack.get(rackKey);
          if (!arr) devicesByRack.set(rackKey, (arr = []));
          arr.push(rec);
        }
        break;
      }
      case 'dcim.powerport': {
        portsById.set(key, rec);
        const devKey = String(rec.device_id ?? '');
        if (devKey) {
          let arr = portsByDevice.get(devKey);
          if (!arr) portsByDevice.set(devKey, (arr = []));
          arr.push(rec);
        }
        break;
      }
      case 'dcim.poweroutlet': {
        outletsById.set(key, rec);
        const devKey = String(rec.device_id ?? '');
        if (devKey) {
          let arr = outletsByDevice.get(devKey);
          if (!arr) outletsByDevice.set(devKey, (arr = []));
          arr.push(rec);
        }
        break;
      }
      case 'dcim.cable': {
        const aModel = asStr(rec.a_model).toLowerCase();
        const bModel = asStr(rec.b_model).toLowerCase();
        const aPk = String(rec.a_id ?? '');
        const bPk = String(rec.b_id ?? '');
        if (aModel && bModel && aPk && bPk) {
          cablePeer.set(`${aModel}:${aPk}`, { model: bModel, pk: bPk });
          cablePeer.set(`${bModel}:${bPk}`, { model: aModel, pk: aPk });
        }
        break;
      }
      default:
        break;
    }
  }

  const topologies: IntermediateTopology[] = [];

  for (const [rackKey, rackRec] of racks.entries()) {
    const rackFeeds = feedsByRack.get(rackKey) ?? [];
    const rackDevs = devicesByRack.get(rackKey) ?? [];
    const feedTopoMap = new Map<string, IntermediateFeed['topology']>();

    const feedIdSet = new Set<string>();
    const buildFeed = (f: TurboBulkRecord, idx: number): IntermediateFeed => {
      const panel = f.power_panel_id !== undefined ? panels.get(String(f.power_panel_id)) : undefined;
      const supply = asStr(f.supply, 'ac').toUpperCase() === 'DC' ? 'DC' : 'AC';
      const voltageV = Math.abs(asNum(f.voltage, 415));
      const phaseStr = asStr(f.phase, 'three-phase').toLowerCase();
      const topology: IntermediateFeed['topology'] =
        supply === 'DC'
          ? 'DC'
          : phaseStr.includes('single')
          ? '1P_AC'
          : voltageV >= 190 && voltageV <= 250
          ? '3P_DELTA'
          : '3P_WYE';
      const feedId = `feed-${f.pk}`;
      feedTopoMap.set(String(f.pk), topology);
      feedIdSet.add(feedId);
      const panelName = panel ? asStr(panel.name) : '';
      const rawName = asStr(f.name, feedId);
      const fullName = panelName ? `${panelName} / ${rawName}` : rawName;
      return {
        id: feedId,
        name: fullName,
        supply,
        topology,
        topology_source: 'inferred',
        voltage_v: voltageV,
        amperage_a: Math.max(1, asNum(f.amperage, 60)),
        neutral_rating_a: Math.max(0, asNum(f.amperage, 60)),
        max_utilization_pct: Math.min(100, Math.max(1, asNum(f.max_utilization, 80))),
        feed_group: inferGroup(fullName, idx),
        status: normalizeStatus(f.status),
      };
    };

    const feeds: IntermediateFeed[] = rackFeeds.map((f, idx) => buildFeed(f, idx));

    const pduIdSet = new Set<string>();
    const pdus: IntermediatePdu[] = [];
    const devices: IntermediateDevice[] = [];

    for (const dev of rackDevs) {
      const devKey = String(dev.pk);
      const outlets = outletsByDevice.get(devKey) ?? [];
      const role = asStr(dev.role_slug, asStr(dev.role)).toLowerCase();
      const isPdu = outlets.length > 0 || role.includes('pdu');
      if (!isPdu) continue;
      pduIdSet.add(devKey);

      const ports = portsByDevice.get(devKey) ?? [];
      let upstreamType: IntermediatePdu['upstream_type'] = 'feed';
      let upstreamId: string | null = null;
      let feedTopo: IntermediateFeed['topology'] = '3P_WYE';
      let ratedAmps = asNum(dev.rated_amps, 60);

      for (const pp of ports) {
        const peer = cablePeer.get(`dcim.powerport:${pp.pk}`);
        if (!peer) continue;
        if (peer.model === 'dcim.powerfeed' && feedsById.has(peer.pk)) {
          const feedRec = feedsById.get(peer.pk)!;
          upstreamType = 'feed';
          upstreamId = `feed-${peer.pk}`;
          if (!feedIdSet.has(upstreamId)) {
            feeds.push(buildFeed(feedRec, feeds.length));
          }
          feedTopo = feedTopoMap.get(peer.pk) ?? '3P_WYE';
          ratedAmps = Math.max(1, asNum(feedRec.amperage, ratedAmps));
          break;
        }
        if (peer.model === 'dcim.poweroutlet' && outletsById.has(peer.pk)) {
          const upOutlet = outletsById.get(peer.pk)!;
          upstreamType = 'pdu';
          upstreamId = `pdu-${upOutlet.device_id}`;
          break;
        }
      }

      const breakerSet = new Map<string, { id: string; leg: 'L1' | 'L2' | 'L3' | 'L12' | 'L23' | 'L31' | 'DC'; rating_a: number }>();
      const outJson = outlets.map((o, i) => {
        const leg = normalizeLeg(o.feed_leg, feedTopo);
        const brId = asStr(o.breaker_id, `B${(i % 6) + 1}`);
        if (!breakerSet.has(brId)) {
          breakerSet.set(brId, { id: brId, leg, rating_a: Math.max(1, asNum(o.breaker_rating_a, 20)) });
        }
        return {
          name: asStr(o.name, `Outlet ${i + 1}`),
          leg,
          breaker_id: brId,
          socket_type: asStr(o.socket_type, 'C13/C15/C19/C21'),
        };
      });

      pdus.push({
        id: `pdu-${dev.pk}`,
        name: asStr(dev.name, `pdu-${dev.pk}`),
        upstream_type: upstreamType,
        upstream_id: upstreamId,
        upstream_outlet_name: null,
        upstream_breaker_id: null,
        vendor_profile: null,
        breaker_tech: asStr(dev.breaker_tech, 'hydraulic-magnetic') === 'thermal-magnetic' ? 'thermal-magnetic' : 'hydraulic-magnetic',
        neutral_rating_a: ratedAmps,
        rated_amps: Math.max(1, ratedAmps),
        status: normalizeStatus(dev.status),
        breakers: Array.from(breakerSet.values()),
        outlets: outJson,
      });
    }

    for (const dev of rackDevs) {
      const devKey = String(dev.pk);
      if (pduIdSet.has(devKey)) continue;
      const ports = portsByDevice.get(devKey) ?? [];
      const psus = [];

      for (const pp of ports) {
        const peer = cablePeer.get(`dcim.powerport:${pp.pk}`);
        if (!peer || peer.model !== 'dcim.poweroutlet') continue;
        const outlet = outletsById.get(peer.pk);
        if (!outlet) continue;
        const pduDevId = String(outlet.device_id ?? '');
        if (!pduIdSet.has(pduDevId)) continue;
        const matchedPdu = pdus.find((p) => p.id === `pdu-${pduDevId}`);
        const matchedOut = matchedPdu?.outlets.find((o) => o.name === asStr(outlet.name));
        const drawW = asNum(pp.allocated_draw, asNum(pp.maximum_draw, 300));
        psus.push({
          port_id: asStr(pp.name, `pp-${pp.pk}`),
          pdu_id: `pdu-${pduDevId}`,
          outlet_name: asStr(outlet.name),
          leg: matchedOut?.leg ?? 'L1',
          breaker_id: matchedOut?.breaker_id ?? null,
          draw_w: Math.max(0, drawW),
          power_factor: 0.95,
          third_harmonic_ratio: 0.15,
          draw_source: (pp.allocated_draw !== undefined ? 'allocated_draw' : pp.maximum_draw !== undefined ? 'maximum_draw' : 'fallback_assumption') as
            | 'allocated_draw'
            | 'maximum_draw'
            | 'fallback_assumption',
        });
      }

      if (psus.length === 0) continue;
      devices.push({
        id: `dev-${dev.pk}`,
        name: asStr(dev.name, `dev-${dev.pk}`),
        status: normalizeStatus(dev.status),
        u_position: dev.position !== undefined && dev.position !== null ? Math.max(1, Math.min(60, Math.round(asNum(dev.position, 1)))) : null,
        u_height: Math.max(0, Math.min(42, Math.round(asNum(dev.u_height, 1)))),
        failover_behavior: 'seamless',
        min_psus_required: 1,
        failover_load_factor: 1.0,
        plug_type: null,
        psus,
      });
    }

    topologies.push({
      schema_version: '1.0',
      source: {
        platform: 'netbox-turbobulk',
        rack_id: rackRec.pk as number | string,
        rack_name: asStr(rackRec.name, `rack-${rackKey}`),
        include_planned: includePlanned,
      },
      compliance_profile: complianceProfile,
      ambient_temp_c: 35,
      cable_derating_factor: 1.0,
      feeds,
      pdus,
      devices,
      unmodeled_nodes: [],
      warnings: [],
      advisories: [],
      telemetry: [],
      orv3_busbars: [],
      cooling_cdus: [],
    });
  }

  // Keep reference used for lint hygiene
  void devicesById;
  void portsById;

  return topologies;
}

export function auditTurboBulkStream(
  jsonlText: string,
  options: Omit<IntermediateEvalOptions, 'failedFeedGroups' | 'failedFeedIds'> = {}
): TurboBulkAuditResult {
  const start = nowMs();
  const records: TurboBulkRecord[] = [];
  for (const rawLine of jsonlText.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    records.push(JSON.parse(line) as TurboBulkRecord);
  }

  const topologies = assembleTopologiesFromTurboBulkRecords(records, {
    includePlanned: options.includePlanned,
    complianceProfile: options.complianceProfile,
  });

  let passCount = 0;
  let warningCount = 0;
  let failCount = 0;
  let deviceCount = 0;
  const worstRacks: TurboBulkAuditResult['worstRacks'] = [];

  for (const topo of topologies) {
    deviceCount += topo.devices.length;
    const val = evaluatePreChangeValidation(topo, options);
    if (val.overallVerdict === 'PASS') passCount++;
    else if (val.overallVerdict === 'WARNING') warningCount++;
    else failCount++;

    if (val.overallVerdict !== 'PASS') {
      worstRacks.push({
        rackId: topo.source.rack_id ?? topo.source.rack_name,
        rackName: topo.source.rack_name,
        verdict: val.overallVerdict,
        headline: val.headline,
        activeKw: Number(val.steadyState.totalActiveKw.toFixed(2)),
      });
    }
  }

  const elapsedMs = Math.max(0.01, nowMs() - start);
  const overallVerdict: ValidationVerdict =
    failCount > 0 ? 'FAIL' : warningCount > 0 ? 'WARNING' : 'PASS';

  return {
    totalRecords: records.length,
    rackCount: topologies.length,
    deviceCount,
    passCount,
    warningCount,
    failCount,
    overallVerdict,
    elapsedMs: Number(elapsedMs.toFixed(2)),
    racksPerSec: Math.round((topologies.length / elapsedMs) * 1000),
    worstRacks: worstRacks.slice(0, 25),
  };
}
