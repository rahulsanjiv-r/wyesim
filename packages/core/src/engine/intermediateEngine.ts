import {
  ComplianceProfile,
  DeviceStatus,
  isPlugCompatible,
  OutletSocketType,
  Phase,
  PlugType,
} from '../types/power';
import {
  IntermediateDevice,
  IntermediateFeed,
  IntermediateLeg,
  IntermediateNotice,
  IntermediatePdu,
  IntermediatePsu,
  IntermediateTopology,
  IntermediateTopologySchema,
} from '../schema/intermediateSchema';
import {
  computeComplianceTripLimits,
  evaluateNeutralThreshold,
  PE_ENGINEERING_DISCLAIMER,
} from './compliance';
import { canonicalizeJson, nowMs, sha256Hex } from '../utils/hash';
import { evaluateCoolingCdus, evaluateOrv3Busbars } from './orv3AndCooling';

const MAX_CASCADE_WAVES = 12;
const DEFAULT_MAX_PDU_DEPTH = 8;

const KNOWN_SOCKETS = new Set<string>([
  'C13',
  'C13/C15',
  'C13/C15/C19',
  'C19',
  'C19/C21',
  'C13/C15/C19/C21',
]);

export type ValidationVerdict = 'PASS' | 'WARNING' | 'FAIL';

export interface IntermediateEvalOptions {
  complianceProfile?: ComplianceProfile;
  ambientTempC?: number;
  cableDeratingFactor?: number;
  thirdHarmonicOverride?: number | null;
  includePlanned?: boolean;
  maxPduCascadeDepth?: number;
  failedFeedIds?: string[];
  failedFeedGroups?: string[];
  failedPduIds?: string[];
  /** Format: "<pduId>:<breakerId>" */
  failedBreakerKeys?: string[];
}

export interface IntermediateBreakerEval {
  id: string;
  pduId: string;
  leg: Phase;
  ratingAmps: number;
  effectiveLimitAmps: number;
  amps: number;
  utilizationPct: number;
  tripped: boolean;
  manuallyTripped: boolean;
  trippedWave?: number;
}

export interface IntermediatePduEval {
  id: string;
  name: string;
  online: boolean;
  upstreamType: 'feed' | 'pdu' | 'virtual';
  upstreamId: string | null;
  feedId: string | null;
  feedGroup: string | null;
  topology: '3P_WYE' | '3P_DELTA' | '1P_AC' | 'DC';
  depth: number;
  phaseAmps: Record<Phase, number>;
  branchPhaseAmps: Record<Phase, number>;
  neutralAmps: number;
  fundamentalNeutralAmps: number;
  triplenHarmonicNeutralAmps: number;
  neutralPct: number;
  neutralWarning: boolean;
  unbalancePct: number;
  ratedAmps: number;
  effectiveMainLimitAmps: number;
  mainOverloaded: boolean;
  activeWatts: number;
  apparentKva: number;
  breakers: IntermediateBreakerEval[];
  trippedBreakerIds: string[];
}

export interface IntermediateFeedEval {
  id: string;
  name: string;
  feedGroup: string;
  supply: 'AC' | 'DC';
  topology: '3P_WYE' | '3P_DELTA' | '1P_AC' | 'DC';
  voltageV: number;
  lineToNeutralV: number;
  online: boolean;
  ratedAmps: number;
  effectiveLimitAmps: number;
  phaseAmps: Record<Phase, number>;
  branchPhaseAmps: Record<Phase, number>;
  neutralAmps: number;
  unbalancePct: number;
  activeKw: number;
  apparentKva: number;
  overloaded: boolean;
  maxUtilizationPct: number;
}

export interface IntermediateDeviceEval {
  id: string;
  name: string;
  status: DeviceStatus;
  nominalWatts: number;
  activeWatts: number;
  apparentVa: number;
  energizedPsus: number;
  totalPsus: number;
  plugMismatchCount: number;
  outletCollisionCount: number;
  spofReason: string | null;
  reason: string;
}

export interface IntermediateEvaluation {
  verdict: ValidationVerdict;
  complianceProfile: ComplianceProfile;
  ambientTempC: number;
  cableDeratingFactor: number;
  totalNominalKw: number;
  totalActiveKw: number;
  totalApparentKva: number;
  feeds: IntermediateFeedEval[];
  pdus: IntermediatePduEval[];
  devices: IntermediateDeviceEval[];
  cascadeWaves: Array<{ wave: number; trippedBreakers: string[] }>;
  spofDevices: Array<{ id: string; name: string; reason: string }>;
  trippedBreakerCount: number;
  overloadedFeedCount: number;
  hardShutdownCount: number;
  throttledCount: number;
  plugMismatchCount: number;
  outletCollisionCount: number;
  reasons: string[];
  warnings: IntermediateNotice[];
  advisories: IntermediateNotice[];
}

export interface PreChangeValidationResult {
  overallVerdict: ValidationVerdict;
  headline: string;
  steadyState: IntermediateEvaluation;
  n1Scenarios: Record<string, IntermediateEvaluation>;
  worstScenarioKey: string;
  warnings: IntermediateNotice[];
  advisories: IntermediateNotice[];
}

export interface PatchMove {
  device: string;
  psu_port: string;
  current_pdu: string;
  current_outlet: string;
  current_leg: string;
  target_pdu: string;
  target_outlet: string;
  target_leg: string;
  delta_amps: number;
}

export interface IntermediateBalanceResult {
  balancedTopology: IntermediateTopology;
  moves: PatchMove[];
  beforeValidation: PreChangeValidationResult;
  afterValidation: PreChangeValidationResult;
  solveTimeMs: number;
  solved: boolean;
}

export function normalizeLegToPhase(leg: IntermediateLeg | string | null | undefined): Phase {
  const norm = (leg ?? 'L1').toUpperCase();
  if (norm === 'L2' || norm === 'L23' || norm === 'B') return 'L2';
  if (norm === 'L3' || norm === 'L31' || norm === 'C') return 'L3';
  return 'L1';
}

function getEffectiveLegVoltage(feed: IntermediateFeed | undefined): number {
  if (!feed) return 230;
  const v = Math.abs(feed.voltage_v);
  if (v <= 0) return 230;
  if (feed.supply === 'DC' || feed.topology === 'DC') return v;
  if (feed.topology === '1P_AC' || feed.topology === '3P_DELTA') return v;
  if (Math.abs(v - 415) <= 5) return 240;
  if (Math.abs(v - 400) <= 5) return 230;
  return v >= 300 ? v / Math.sqrt(3) : v;
}

function computeDeltaLines(ab: number, bc: number, ca: number): Record<Phase, number> {
  const a = Math.max(0, ab);
  const b = Math.max(0, bc);
  const c = Math.max(0, ca);
  return {
    L1: Math.sqrt(a * a + c * c + a * c),
    L2: Math.sqrt(b * b + a * a + b * a),
    L3: Math.sqrt(c * c + b * b + c * b),
  };
}

function computeUnbalance(ia: number, ib: number, ic: number): number {
  const avg = (ia + ib + ic) / 3;
  if (avg <= 1e-6) return 0;
  return (Math.max(Math.abs(ia - avg), Math.abs(ib - avg), Math.abs(ic - avg)) / avg) * 100;
}

function computeWyeNeutral(
  ia: number,
  ib: number,
  ic: number,
  h3a: number,
  h3b: number,
  h3c: number
): { fundamental: number; triplen: number; total: number } {
  const fundamental = Math.sqrt(Math.max(0, ia * ia + ib * ib + ic * ic - ia * ib - ib * ic - ic * ia));
  const triplen = h3a + h3b + h3c;
  return {
    fundamental,
    triplen,
    total: Math.sqrt(fundamental * fundamental + triplen * triplen),
  };
}

function checkSocketCompatibility(plug: PlugType | null | undefined, socketRaw: string | undefined): boolean {
  if (!plug || !socketRaw) return true;
  if (!KNOWN_SOCKETS.has(socketRaw)) return true;
  return isPlugCompatible(plug, socketRaw as OutletSocketType);
}

interface ResolvedPduRoot {
  rootFeedId: string | null;
  chain: string[]; // pdu -> parent -> ... -> top pdu
  depth: number;
  cyclic: boolean;
  exceededMaxDepth: boolean;
}

function resolvePduAncestry(
  pduMap: Map<string, IntermediatePdu>,
  feedMap: Map<string, IntermediateFeed>,
  maxDepth: number
): { roots: Map<string, ResolvedPduRoot>; warnings: IntermediateNotice[] } {
  const roots = new Map<string, ResolvedPduRoot>();
  const warnings: IntermediateNotice[] = [];
  const cycleWarned = new Set<string>();
  const depthWarned = new Set<string>();

  for (const pdu of pduMap.values()) {
    const visited = new Set<string>();
    const chain: string[] = [];
    let current: IntermediatePdu | undefined = pdu;
    let cyclic = false;
    let exceededMaxDepth = false;
    let rootFeedId: string | null = null;

    while (current) {
      if (visited.has(current.id)) {
        cyclic = true;
        if (!cycleWarned.has(current.id)) {
          cycleWarned.add(current.id);
          warnings.push({
            code: 'pdu_cascade_cycle',
            severity: 'error',
            node_id: current.id,
            message: `Cycle detected in cascaded PDU chain at ${current.name} (${current.id}); chain truncated safely.`,
          });
        }
        break;
      }
      if (chain.length >= maxDepth) {
        exceededMaxDepth = true;
        if (!depthWarned.has(pdu.id)) {
          depthWarned.add(pdu.id);
          warnings.push({
            code: 'pdu_cascade_depth_limit',
            severity: 'warning',
            node_id: pdu.id,
            message: `PDU ${pdu.name} exceeded max_pdu_cascade_depth=${maxDepth}; upstream traversal truncated.`,
          });
        }
        break;
      }
      visited.add(current.id);
      chain.push(current.id);

      if (current.upstream_type === 'pdu' && current.upstream_id && pduMap.has(current.upstream_id)) {
        current = pduMap.get(current.upstream_id);
      } else if (current.upstream_type === 'feed' && current.upstream_id && feedMap.has(current.upstream_id)) {
        rootFeedId = current.upstream_id;
        break;
      } else {
        break;
      }
    }

    roots.set(pdu.id, {
      rootFeedId,
      chain,
      depth: Math.max(0, chain.length - 1),
      cyclic,
      exceededMaxDepth,
    });
  }

  return { roots, warnings };
}

function getEffectivePsuBreaker(
  pdu: IntermediatePdu | undefined,
  psu: IntermediatePsu
): { breakerId: string | null; leg: Phase; socketType?: string } {
  if (!pdu) {
    return { breakerId: psu.breaker_id ?? null, leg: normalizeLegToPhase(psu.leg) };
  }
  const outlet = psu.outlet_name
    ? pdu.outlets.find((o) => o.name === psu.outlet_name)
    : undefined;
  const breakerId = psu.breaker_id ?? outlet?.breaker_id ?? null;
  const breaker = breakerId ? pdu.breakers.find((b) => b.id === breakerId) : undefined;
  const leg = normalizeLegToPhase(psu.leg ?? outlet?.leg ?? breaker?.leg ?? 'L1');
  return {
    breakerId: breaker ? breaker.id : breakerId,
    leg,
    socketType: outlet?.socket_type,
  };
}

export function evaluateIntermediateTopology(
  rawTopology: IntermediateTopology,
  options: IntermediateEvalOptions = {}
): IntermediateEvaluation {
  const topology = IntermediateTopologySchema.parse(rawTopology);
  const complianceProfile: ComplianceProfile =
    options.complianceProfile ?? topology.compliance_profile ?? 'NEC_80';
  const ambientTempC = options.ambientTempC ?? topology.ambient_temp_c ?? 35;
  const cableDeratingFactor = options.cableDeratingFactor ?? topology.cable_derating_factor ?? 1.0;
  const includePlanned = options.includePlanned ?? topology.source.include_planned ?? true;
  const maxDepth = options.maxPduCascadeDepth ?? DEFAULT_MAX_PDU_DEPTH;

  const warnings: IntermediateNotice[] = [...topology.warnings];
  const advisories: IntermediateNotice[] = [...topology.advisories];

  const activeStatuses = includePlanned ? new Set(['active', 'planned']) : new Set(['active']);
  const feeds = topology.feeds.filter((f) => activeStatuses.has(f.status));
  const pdus = topology.pdus.filter((p) => activeStatuses.has(p.status));
  const devices = topology.devices.filter((d) => activeStatuses.has(d.status));

  const feedMap = new Map(feeds.map((f) => [f.id, f]));
  const pduMap = new Map(pdus.map((p) => [p.id, p]));
  const { roots, warnings: cascadeWarnings } = resolvePduAncestry(pduMap, feedMap, maxDepth);
  warnings.push(...cascadeWarnings);

  const failedFeedIds = new Set(options.failedFeedIds ?? []);
  const failedFeedGroups = new Set(
    (options.failedFeedGroups ?? []).map((g) => g.toUpperCase())
  );
  const failedPduIds = new Set(options.failedPduIds ?? []);
  const manualBreakerSet = new Set(options.failedBreakerKeys ?? []);

  const trippedBreakerSet = new Set<string>(manualBreakerSet);
  const overloadPeakMap = new Map<string, number>();
  const overloadWaveMap = new Map<string, number>();
  const cascadeWaves: Array<{ wave: number; trippedBreakers: string[] }> = [];

  const isFeedOnline = (feed: IntermediateFeed | undefined): boolean => {
    if (!feed) return true; // virtual/unlinked feed defaults energized unless PDU fails
    return !failedFeedIds.has(feed.id) && !failedFeedGroups.has(feed.feed_group.toUpperCase());
  };

  const isPduPathOnline = (pduId: string | null | undefined): boolean => {
    if (!pduId) return false;
    const pdu = pduMap.get(pduId);
    if (!pdu) return false;
    const root = roots.get(pdu.id);
    if (!root) return false;
    for (const id of root.chain) {
      if (failedPduIds.has(id)) return false;
      const ancestor = pduMap.get(id);
      if (!ancestor) continue;
      if (ancestor.upstream_type === 'pdu' && ancestor.upstream_breaker_id && ancestor.upstream_id) {
        if (trippedBreakerSet.has(`${ancestor.upstream_id}:${ancestor.upstream_breaker_id}`)) {
          return false;
        }
      }
    }
    if (root.rootFeedId) {
      return isFeedOnline(feedMap.get(root.rootFeedId));
    }
    return true;
  };

  const isPsuEnergized = (psu: IntermediatePsu): boolean => {
    if (!psu.pdu_id || !pduMap.has(psu.pdu_id)) return false;
    if (!isPduPathOnline(psu.pdu_id)) return false;
    const pdu = pduMap.get(psu.pdu_id)!;
    const info = getEffectivePsuBreaker(pdu, psu);
    if (info.breakerId && trippedBreakerSet.has(`${pdu.id}:${info.breakerId}`)) {
      return false;
    }
    return true;
  };

  const buildBreakerLimit = (pdu: IntermediatePdu, ratingAmps: number): number =>
    computeComplianceTripLimits({
      ratedAmps: ratingAmps,
      breakerTech: pdu.breaker_tech,
      ambientTempC,
      complianceProfile,
      cableDeratingFactor,
    }).effectiveTripAmps;

  // Outlet occupancy (for collision checks)
  const outletCounts = new Map<string, number>();
  for (const dev of devices) {
    for (const psu of dev.psus) {
      if (psu.pdu_id && psu.outlet_name) {
        const key = `${psu.pdu_id}::${psu.outlet_name}`;
        outletCounts.set(key, (outletCounts.get(key) ?? 0) + 1);
      }
    }
  }

  let pduBranchAmps = new Map<string, Record<Phase, number>>();
  let pduBranchH3 = new Map<string, Record<Phase, number>>();
  let pduBreakerAmps = new Map<string, number>();
  let pduWatts = new Map<string, number>();
  let pduVa = new Map<string, number>();
  let feedBranchAmps = new Map<string, Record<Phase, number>>();
  let feedBranchH3 = new Map<string, Record<Phase, number>>();
  let feedWatts = new Map<string, number>();
  let feedVa = new Map<string, number>();
  let deviceEvals: IntermediateDeviceEval[] = [];
  let totalNominalWatts = 0;
  let totalActiveWatts = 0;
  let totalApparentVa = 0;
  let hardShutdownCount = 0;
  let throttledCount = 0;
  let plugMismatchCount = 0;
  let outletCollisionCount = 0;

  for (let wave = 1; wave <= MAX_CASCADE_WAVES; wave++) {
    pduBranchAmps = new Map();
    pduBranchH3 = new Map();
    pduBreakerAmps = new Map();
    pduWatts = new Map();
    pduVa = new Map();
    feedBranchAmps = new Map();
    feedBranchH3 = new Map();
    feedWatts = new Map();
    feedVa = new Map();
    deviceEvals = [];
    totalNominalWatts = 0;
    totalActiveWatts = 0;
    totalApparentVa = 0;
    hardShutdownCount = 0;
    throttledCount = 0;
    plugMismatchCount = 0;
    outletCollisionCount = 0;

    for (const p of pdus) {
      pduBranchAmps.set(p.id, { L1: 0, L2: 0, L3: 0 });
      pduBranchH3.set(p.id, { L1: 0, L2: 0, L3: 0 });
      pduWatts.set(p.id, 0);
      pduVa.set(p.id, 0);
    }
    for (const f of feeds) {
      feedBranchAmps.set(f.id, { L1: 0, L2: 0, L3: 0 });
      feedBranchH3.set(f.id, { L1: 0, L2: 0, L3: 0 });
      feedWatts.set(f.id, 0);
      feedVa.set(f.id, 0);
    }

    for (const dev of devices) {
      const nominalWatts = dev.psus.reduce((s, p) => s + Math.max(0, p.draw_w), 0);
      totalNominalWatts += nominalWatts;

      const livePsus = dev.psus.filter(isPsuEnergized);
      const energizedPsus = livePsus.length;
      const allLive = energizedPsus === dev.psus.length && dev.psus.length > 0;

      // Check plug compatibility & collisions
      let devPlugMismatches = 0;
      let devCollisions = 0;
      const groupSet = new Set<string>();
      const pduSet = new Set<string>();
      for (const psu of dev.psus) {
        const pdu = psu.pdu_id ? pduMap.get(psu.pdu_id) : undefined;
        const info = getEffectivePsuBreaker(pdu, psu);
        if (!checkSocketCompatibility(dev.plug_type, info.socketType)) {
          devPlugMismatches++;
        }
        if (psu.pdu_id && psu.outlet_name) {
          if ((outletCounts.get(`${psu.pdu_id}::${psu.outlet_name}`) ?? 0) > 1) {
            devCollisions++;
          }
        }
        if (psu.pdu_id) {
          pduSet.add(psu.pdu_id);
          const rootId = roots.get(psu.pdu_id)?.rootFeedId;
          if (rootId && feedMap.has(rootId)) {
            groupSet.add(feedMap.get(rootId)!.feed_group.toUpperCase());
          }
        }
      }
      plugMismatchCount += devPlugMismatches;
      outletCollisionCount += devCollisions;

      let spofReason: string | null = null;
      if (dev.psus.length === 1) {
        spofReason = 'Single-corded device (no redundant power path).';
      } else if (dev.psus.length > 1 && pduSet.size === 1) {
        spofReason = 'All PSUs terminate on the same PDU (single point of failure).';
      } else if (dev.psus.length > 1 && pduSet.size > 1 && groupSet.size === 1) {
        spofReason = `All PSUs share feed group ${Array.from(groupSet)[0]} (no A/B feed diversity).`;
      }

      let status: DeviceStatus = 'ONLINE';
      let activeWatts = nominalWatts;
      let reason = 'Active load sharing across healthy feeds.';

      const psuShares = new Map<string, number>();
      if (dev.psus.length === 0) {
        status = 'ONLINE';
        activeWatts = 0;
        reason = 'No modeled power ports.';
      } else if (energizedPsus === 0 || energizedPsus < dev.min_psus_required) {
        status = 'HARD_SHUTDOWN';
        activeWatts = 0;
        hardShutdownCount++;
        reason = `Shut down: ${energizedPsus}/${dev.min_psus_required} required PSUs energized.`;
      } else if (allLive && dev.failover_behavior === 'cold-redundancy' && dev.psus.length >= 2) {
        status = 'STANDBY';
        const activeCount = Math.max(1, Math.ceil(dev.psus.length / 2));
        for (let i = 0; i < dev.psus.length; i++) {
          psuShares.set(dev.psus[i].port_id, i < activeCount ? nominalWatts / activeCount : 0);
        }
        reason = 'Cold redundancy: standby PSU bank sleeping at 0A.';
      } else if (
        !allLive &&
        dev.failover_behavior === 'gpu-power-brake' &&
        energizedPsus <= Math.floor(dev.psus.length / 2)
      ) {
        status = 'THROTTLED';
        activeWatts = nominalWatts * dev.failover_load_factor;
        throttledCount++;
        for (const p of livePsus) {
          psuShares.set(p.port_id, activeWatts / energizedPsus);
        }
        reason = `GPU Power Brake active: capped to ${Math.round(dev.failover_load_factor * 100)}% load.`;
      } else {
        for (const p of livePsus) {
          psuShares.set(p.port_id, nominalWatts / energizedPsus);
        }
        if (!allLive) {
          reason = `Failover active: ${energizedPsus}/${dev.psus.length} PSUs carrying full load.`;
        }
      }

      let devVa = 0;
      for (const psu of livePsus) {
        const w = psuShares.get(psu.port_id) ?? 0;
        if (w <= 0) continue;
        const pdu = psu.pdu_id ? pduMap.get(psu.pdu_id) : undefined;
        const root = pdu ? roots.get(pdu.id) : undefined;
        const rootFeed = root?.rootFeedId ? feedMap.get(root.rootFeedId) : undefined;
        const isDc = rootFeed?.supply === 'DC' || rootFeed?.topology === 'DC';
        const pf = isDc ? 1.0 : Math.max(0.5, Math.min(1.0, psu.power_factor));
        const vLeg = getEffectiveLegVoltage(rootFeed);
        const amps = w / (vLeg * pf);
        const va = w / pf;
        devVa += va;
        const h3Ratio = isDc
          ? 0
          : options.thirdHarmonicOverride !== null && options.thirdHarmonicOverride !== undefined
          ? options.thirdHarmonicOverride
          : psu.third_harmonic_ratio;
        const h3Amps = amps * h3Ratio;

        // Propagate bottom-up across the entire cascaded PDU chain
        if (pdu && root) {
          const leafInfo = getEffectivePsuBreaker(pdu, psu);
          if (leafInfo.breakerId) {
            const bk = `${pdu.id}:${leafInfo.breakerId}`;
            pduBreakerAmps.set(bk, (pduBreakerAmps.get(bk) ?? 0) + amps);
          }

          let prevPdu: IntermediatePdu | undefined;
          let topPhase: Phase = rootFeed?.topology === '1P_AC' || isDc ? 'L1' : leafInfo.leg;
          for (const chainId of root.chain) {
            const ancestor = pduMap.get(chainId);
            if (!ancestor) continue;
            const parentOutlet = prevPdu?.upstream_outlet_name
              ? ancestor.outlets.find((o) => o.name === prevPdu!.upstream_outlet_name)
              : undefined;
            const parentBreakerId = prevPdu
              ? prevPdu.upstream_breaker_id ?? parentOutlet?.breaker_id ?? null
              : null;
            const targetLeg: Phase = prevPdu
              ? normalizeLegToPhase(
                  ancestor.breakers.find((b) => b.id === parentBreakerId)?.leg ??
                    parentOutlet?.leg ??
                    leafInfo.leg
                )
              : leafInfo.leg;
            const targetPhase = rootFeed?.topology === '1P_AC' || isDc ? 'L1' : targetLeg;
            topPhase = targetPhase;

            const pa = pduBranchAmps.get(ancestor.id)!;
            const ph = pduBranchH3.get(ancestor.id)!;
            pa[targetPhase] += amps;
            ph[targetPhase] += h3Amps;
            pduWatts.set(ancestor.id, (pduWatts.get(ancestor.id) ?? 0) + w);
            pduVa.set(ancestor.id, (pduVa.get(ancestor.id) ?? 0) + va);

            if (prevPdu && parentBreakerId) {
              const parentBk = `${ancestor.id}:${parentBreakerId}`;
              pduBreakerAmps.set(parentBk, (pduBreakerAmps.get(parentBk) ?? 0) + amps);
            }
            prevPdu = ancestor;
          }

          if (rootFeed) {
            const fb = feedBranchAmps.get(rootFeed.id)!;
            const fh = feedBranchH3.get(rootFeed.id)!;
            fb[topPhase] += amps;
            fh[topPhase] += h3Amps;
            feedWatts.set(rootFeed.id, (feedWatts.get(rootFeed.id) ?? 0) + w);
            feedVa.set(rootFeed.id, (feedVa.get(rootFeed.id) ?? 0) + va);
          }
        }
      }

      totalActiveWatts += activeWatts;
      totalApparentVa += devVa;

      deviceEvals.push({
        id: dev.id,
        name: dev.name,
        status,
        nominalWatts,
        activeWatts,
        apparentVa: devVa,
        energizedPsus,
        totalPsus: dev.psus.length,
        plugMismatchCount: devPlugMismatches,
        outletCollisionCount: devCollisions,
        spofReason,
        reason,
      });
    }

    // Detect newly overloaded breakers in this wave
    const newlyTripped: string[] = [];
    for (const pdu of pdus) {
      if (!isPduPathOnline(pdu.id)) continue;
      for (const b of pdu.breakers) {
        const key = `${pdu.id}:${b.id}`;
        if (trippedBreakerSet.has(key)) continue;
        const amps = pduBreakerAmps.get(key) ?? 0;
        const limit = buildBreakerLimit(pdu, b.rating_a);
        if (amps > limit + 1e-4) {
          trippedBreakerSet.add(key);
          overloadPeakMap.set(key, amps);
          overloadWaveMap.set(key, wave);
          newlyTripped.push(key);
        }
      }
    }

    if (newlyTripped.length === 0) break;
    cascadeWaves.push({ wave, trippedBreakers: newlyTripped });
  }

  const maxThdRatio =
    options.thirdHarmonicOverride !== null && options.thirdHarmonicOverride !== undefined
      ? options.thirdHarmonicOverride
      : devices.reduce(
          (mx, d) =>
            d.psus.reduce((pm, p) => Math.max(pm, p.third_harmonic_ratio), mx),
          0
        );

  const pduEvals: IntermediatePduEval[] = pdus.map((pdu) => {
    const root = roots.get(pdu.id);
    const rootFeed = root?.rootFeedId ? feedMap.get(root.rootFeedId) : undefined;
    const topologyType = rootFeed?.topology ?? '3P_WYE';
    const isDelta = topologyType === '3P_DELTA';
    const isDc = topologyType === 'DC';
    const isSinglePhase = topologyType === '1P_AC';
    const branchAmps = pduBranchAmps.get(pdu.id) ?? { L1: 0, L2: 0, L3: 0 };
    const branchH3 = pduBranchH3.get(pdu.id) ?? { L1: 0, L2: 0, L3: 0 };
    const phaseAmps = isDelta
      ? computeDeltaLines(branchAmps.L1, branchAmps.L2, branchAmps.L3)
      : isSinglePhase || isDc
      ? { L1: branchAmps.L1 + branchAmps.L2 + branchAmps.L3, L2: 0, L3: 0 }
      : { ...branchAmps };

    const neutral =
      isDelta || isDc
        ? { fundamental: 0, triplen: 0, total: 0 }
        : isSinglePhase
        ? { fundamental: phaseAmps.L1, triplen: 0, total: phaseAmps.L1 }
        : computeWyeNeutral(
            phaseAmps.L1,
            phaseAmps.L2,
            phaseAmps.L3,
            branchH3.L1,
            branchH3.L2,
            branchH3.L3
          );

    const neutralCheck = evaluateNeutralThreshold({
      totalNeutralAmps: neutral.total,
      neutralRatedAmps: pdu.neutral_rating_a ?? pdu.rated_amps,
      phaseRatedAmps: pdu.rated_amps,
      maxThdRatio,
      complianceProfile,
      isDeltaOrDc: isDelta || isDc,
    });
    neutralCheck.advisoryCodes.forEach((code, idx) => {
      if (!advisories.some((a) => a.code === code && a.node_id === pdu.id)) {
        advisories.push({
          code,
          severity: 'warning',
          node_id: pdu.id,
          message: neutralCheck.advisoryMessages[idx],
        });
      }
    });

    const mainLimit = buildBreakerLimit(pdu, pdu.rated_amps);
    const maxPhase = Math.max(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
    const online = isPduPathOnline(pdu.id);

    const breakerEvals: IntermediateBreakerEval[] = pdu.breakers.map((b) => {
      const key = `${pdu.id}:${b.id}`;
      const limit = buildBreakerLimit(pdu, b.rating_a);
      const peakAmps = overloadPeakMap.get(key) ?? pduBreakerAmps.get(key) ?? 0;
      const tripped = trippedBreakerSet.has(key);
      return {
        id: b.id,
        pduId: pdu.id,
        leg: normalizeLegToPhase(b.leg),
        ratingAmps: b.rating_a,
        effectiveLimitAmps: limit,
        amps: peakAmps,
        utilizationPct: b.rating_a > 0 ? (peakAmps / b.rating_a) * 100 : 0,
        tripped,
        manuallyTripped: manualBreakerSet.has(key),
        trippedWave: overloadWaveMap.get(key),
      };
    });

    return {
      id: pdu.id,
      name: pdu.name,
      online,
      upstreamType: pdu.upstream_type,
      upstreamId: pdu.upstream_id ?? null,
      feedId: root?.rootFeedId ?? null,
      feedGroup: rootFeed?.feed_group ?? null,
      topology: topologyType,
      depth: root?.depth ?? 0,
      phaseAmps,
      branchPhaseAmps: branchAmps,
      neutralAmps: neutral.total,
      fundamentalNeutralAmps: neutral.fundamental,
      triplenHarmonicNeutralAmps: neutral.triplen,
      neutralPct: neutralCheck.neutralPct,
      neutralWarning: online && neutralCheck.neutralWarning,
      unbalancePct: isSinglePhase || isDc ? 0 : computeUnbalance(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3),
      ratedAmps: pdu.rated_amps,
      effectiveMainLimitAmps: mainLimit,
      mainOverloaded: online && maxPhase > mainLimit + 1e-4,
      activeWatts: pduWatts.get(pdu.id) ?? 0,
      apparentKva: (pduVa.get(pdu.id) ?? 0) / 1000,
      breakers: breakerEvals,
      trippedBreakerIds: breakerEvals.filter((b) => b.tripped).map((b) => b.id),
    };
  });

  const feedEvals: IntermediateFeedEval[] = feeds.map((feed) => {
    const isDelta = feed.topology === '3P_DELTA';
    const isDc = feed.supply === 'DC' || feed.topology === 'DC';
    const isSinglePhase = feed.topology === '1P_AC';
    const branchAmps = feedBranchAmps.get(feed.id) ?? { L1: 0, L2: 0, L3: 0 };
    const branchH3 = feedBranchH3.get(feed.id) ?? { L1: 0, L2: 0, L3: 0 };
    const phaseAmps = isDelta
      ? computeDeltaLines(branchAmps.L1, branchAmps.L2, branchAmps.L3)
      : isSinglePhase || isDc
      ? { L1: branchAmps.L1 + branchAmps.L2 + branchAmps.L3, L2: 0, L3: 0 }
      : { ...branchAmps };
    const neutral =
      isDelta || isDc
        ? 0
        : isSinglePhase
        ? phaseAmps.L1
        : computeWyeNeutral(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3, branchH3.L1, branchH3.L2, branchH3.L3).total;

    const effectiveLimitAmps = computeComplianceTripLimits({
      ratedAmps: feed.amperage_a,
      breakerTech: 'hydraulic-magnetic',
      ambientTempC,
      complianceProfile,
      cableDeratingFactor,
    }).effectiveTripAmps;
    const online = isFeedOnline(feed);
    const maxPhase = Math.max(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
    return {
      id: feed.id,
      name: feed.name,
      feedGroup: feed.feed_group,
      supply: feed.supply,
      topology: feed.topology,
      voltageV: Math.abs(feed.voltage_v),
      lineToNeutralV: getEffectiveLegVoltage(feed),
      online,
      ratedAmps: feed.amperage_a,
      effectiveLimitAmps,
      phaseAmps,
      branchPhaseAmps: branchAmps,
      neutralAmps: neutral,
      unbalancePct: isSinglePhase || isDc ? 0 : computeUnbalance(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3),
      activeKw: (feedWatts.get(feed.id) ?? 0) / 1000,
      apparentKva: (feedVa.get(feed.id) ?? 0) / 1000,
      overloaded: online && maxPhase > effectiveLimitAmps + 1e-4,
      maxUtilizationPct: feed.amperage_a > 0 ? (maxPhase / feed.amperage_a) * 100 : 0,
    };
  });

  // Out-of-scope physical advisories
  const spofDevices = deviceEvals
    .filter((d) => d.spofReason !== null)
    .map((d) => ({ id: d.id, name: d.name, reason: d.spofReason! }));

  if (feeds.some((f) => f.transfer_switch_type === 'ATS') && spofDevices.some((s) => s.reason.includes('Single-corded'))) {
    advisories.push({
      code: 'ATS_TRANSFER_TIME_RISK',
      severity: 'warning',
      message: 'Single-corded devices detected behind electromechanical ATS (>50 ms transfer risk vs. STS 4-20 ms).',
    });
  }
  if (complianceProfile === 'BS7671') {
    advisories.push({
      code: 'BS7671_I2_FACTOR',
      severity: 'info',
      message: 'BS 7671: verify protective device tripping current satisfies I2 <= 1.45 * Iz for site cable installations.',
    });
  }
  if (!advisories.some((a) => a.code === 'INRUSH_TRIP_CURVE_SCOPE')) {
    advisories.push({
      code: 'INRUSH_TRIP_CURVE_SCOPE',
      severity: 'info',
      message: 'Steady-state simulation does not model 300%-500% simultaneous reboot capacitive inrush or thermal-magnetic time-current trip curves.',
    });
  }

  const trippedBreakerCount = pduEvals.reduce((s, p) => s + p.trippedBreakerIds.length, 0);
  const overloadedFeedCount = feedEvals.filter((f) => f.overloaded).length;
  const reasons: string[] = [];

  if (trippedBreakerCount > 0) {
    reasons.push(`${trippedBreakerCount} PDU branch breaker(s) tripped.`);
  }
  if (overloadedFeedCount > 0) {
    reasons.push(`${overloadedFeedCount} upstream feed(s) exceeded ${complianceProfile} continuous limit.`);
  }
  if (hardShutdownCount > 0) {
    reasons.push(`${hardShutdownCount} device(s) experienced HARD_SHUTDOWN.`);
  }
  if (plugMismatchCount > 0) {
    reasons.push(`${plugMismatchCount} physical plug-to-socket mismatch(es).`);
  }
  if (outletCollisionCount > 0) {
    reasons.push(`${outletCollisionCount} double-plugged outlet collision(s).`);
  }

  const orv3Results = evaluateOrv3Busbars(topology, failedFeedGroups, complianceProfile);
  const orv3LoadKw = orv3Results.reduce((sum, b) => sum + b.totalItLoadKw, 0);
  const cduResults = evaluateCoolingCdus(
    topology,
    totalActiveWatts / 1000 + orv3LoadKw,
    failedFeedGroups
  );
  for (const bar of orv3Results) {
    for (const n of bar.notices) {
      if (n.severity === 'error') warnings.push(n);
      else advisories.push(n);
    }
  }
  for (const cdu of cduResults) {
    for (const n of cdu.notices) {
      if (n.severity === 'error') warnings.push(n);
      else advisories.push(n);
    }
  }
  const orv3Failed = orv3Results.some((b) => b.overloaded || b.shelfOverloaded);
  const cduFailed = cduResults.some((c) => c.capacityExceeded);
  const cduWarn = cduResults.some((c) => c.rideThroughRisk);
  const orv3Warn = orv3Results.some(
    (b) => b.redundancyStatus === 'DEGRADED' || (b.bbuCapacityKw > 0 && !b.bbuCoversLoad)
  );

  if (orv3Failed) reasons.push('OCP ORv3 48V DC busbar or power shelf capacity exceeded.');
  if (cduFailed) reasons.push('Liquid-cooling CDU rated cooling capacity exceeded.');

  let verdict: ValidationVerdict = 'PASS';
  if (
    trippedBreakerCount > 0 ||
    overloadedFeedCount > 0 ||
    hardShutdownCount > 0 ||
    plugMismatchCount > 0 ||
    outletCollisionCount > 0 ||
    pduEvals.some((p) => p.mainOverloaded) ||
    orv3Failed ||
    cduFailed
  ) {
    verdict = 'FAIL';
  } else if (
    throttledCount > 0 ||
    spofDevices.length > 0 ||
    pduEvals.some((p) => p.neutralWarning || p.unbalancePct > 15) ||
    orv3Warn ||
    cduWarn
  ) {
    verdict = 'WARNING';
    if (throttledCount > 0) reasons.push(`${throttledCount} device(s) throttled via GPU Power Brake.`);
    if (spofDevices.length > 0) reasons.push(`${spofDevices.length} single-point-of-failure device(s) detected.`);
    if (pduEvals.some((p) => p.neutralWarning)) reasons.push('Neutral conductor thermal warning.');
    if (pduEvals.some((p) => p.unbalancePct > 15)) reasons.push('Phase unbalance exceeds 15%.');
    if (orv3Warn) reasons.push('OCP ORv3 redundancy degraded or BBU reserve undersized.');
    if (cduWarn) reasons.push('Liquid-cooling CDU thermal ride-through risk on feed loss.');
  }

  return {
    verdict,
    complianceProfile,
    ambientTempC,
    cableDeratingFactor,
    totalNominalKw: totalNominalWatts / 1000,
    totalActiveKw: totalActiveWatts / 1000,
    totalApparentKva: totalApparentVa / 1000,
    feeds: feedEvals,
    pdus: pduEvals,
    devices: deviceEvals,
    cascadeWaves,
    spofDevices,
    trippedBreakerCount,
    overloadedFeedCount,
    hardShutdownCount,
    throttledCount,
    plugMismatchCount,
    outletCollisionCount,
    reasons,
    warnings,
    advisories,
  };
}

export function evaluatePreChangeValidation(
  topology: IntermediateTopology,
  options: Omit<IntermediateEvalOptions, 'failedFeedGroups' | 'failedFeedIds'> = {}
): PreChangeValidationResult {
  const steadyState = evaluateIntermediateTopology(topology, options);
  const groupSet = new Set<string>();
  for (const f of topology.feeds) groupSet.add(f.feed_group.toUpperCase());
  for (const bar of topology.orv3_busbars ?? []) {
    for (const shelf of bar.power_shelves) groupSet.add(shelf.feed_group.toUpperCase());
  }
  for (const cdu of topology.cooling_cdus ?? []) {
    for (const g of cdu.feed_groups) groupSet.add(g.toUpperCase());
  }
  const feedGroups = Array.from(groupSet).sort();

  const n1Scenarios: Record<string, IntermediateEvaluation> = {};
  for (const grp of feedGroups) {
    n1Scenarios[`LOSS_FEED_${grp}`] = evaluateIntermediateTopology(topology, {
      ...options,
      failedFeedGroups: [grp],
    });
  }

  const rank: Record<ValidationVerdict, number> = { PASS: 0, WARNING: 1, FAIL: 2 };
  let overallVerdict: ValidationVerdict = steadyState.verdict;
  let worstScenarioKey = 'STEADY_STATE';
  let worstEval = steadyState;

  for (const [key, ev] of Object.entries(n1Scenarios)) {
    if (rank[ev.verdict] > rank[overallVerdict]) {
      overallVerdict = ev.verdict;
      worstScenarioKey = key;
      worstEval = ev;
    } else if (
      rank[ev.verdict] === rank[overallVerdict] &&
      ev.trippedBreakerCount + ev.hardShutdownCount >
        worstEval.trippedBreakerCount + worstEval.hardShutdownCount
    ) {
      worstScenarioKey = key;
      worstEval = ev;
    }
  }

  const headline =
    overallVerdict === 'PASS'
      ? `PASS — Rack clears steady-state and N-1 checks (${steadyState.totalActiveKw.toFixed(2)} kW / ${steadyState.totalApparentKva.toFixed(2)} kVA).`
      : `${overallVerdict} (${worstScenarioKey}) — ${worstEval.reasons[0] ?? 'Check phase balance and SPOF warnings.'}`;

  return {
    overallVerdict,
    headline,
    steadyState,
    n1Scenarios,
    worstScenarioKey,
    warnings: worstEval.warnings,
    advisories: worstEval.advisories,
  };
}

function getWorstBreakerOverloadScore(validation: PreChangeValidationResult): number {
  let totalPenalty = 0;
  const allEvals = [validation.steadyState, ...Object.values(validation.n1Scenarios)];
  for (const ev of allEvals) {
    let score =
      ev.trippedBreakerCount * 10000 +
      ev.overloadedFeedCount * 10000 +
      ev.hardShutdownCount * 50000 +
      ev.plugMismatchCount * 20000 +
      ev.outletCollisionCount * 5000;
    let maxUnbal = 0;
    for (const p of ev.pdus) {
      if (p.unbalancePct > maxUnbal) maxUnbal = p.unbalancePct;
      for (const b of p.breakers) {
        score += Math.max(0, b.amps - b.effectiveLimitAmps) * 100;
      }
    }
    score += maxUnbal * 10;
    totalPenalty += score;
  }
  return totalPenalty;
}

export function autoBalanceIntermediateTopology(
  rawTopology: IntermediateTopology,
  options: Omit<IntermediateEvalOptions, 'failedFeedGroups' | 'failedFeedIds'> = {}
): IntermediateBalanceResult {
  const start = nowMs();
  const baseTopology = IntermediateTopologySchema.parse(rawTopology);
  const beforeValidation = evaluatePreChangeValidation(baseTopology, options);
  const working: IntermediateTopology = JSON.parse(JSON.stringify(baseTopology));

  const pduMap = new Map(working.pdus.map((p) => [p.id, p]));
  const occupiedOutlets = new Set<string>();
  for (const dev of working.devices) {
    for (const psu of dev.psus) {
      if (psu.pdu_id && psu.outlet_name) {
        occupiedOutlets.add(`${psu.pdu_id}::${psu.outlet_name}`);
      }
    }
  }

  let currentScore = getWorstBreakerOverloadScore(beforeValidation);
  const originalLocations = new Map<string, { pdu: string; outlet: string; leg: string; amps: number }>();

  const feedMap = new Map(working.feeds.map((f) => [f.id, f]));
  for (const dev of working.devices) {
    for (const psu of dev.psus) {
      const pdu = psu.pdu_id ? pduMap.get(psu.pdu_id) : undefined;
      const feed = pdu?.upstream_type === 'feed' && pdu.upstream_id ? feedMap.get(pdu.upstream_id) : undefined;
      const vLeg = getEffectiveLegVoltage(feed);
      originalLocations.set(`${dev.id}::${psu.port_id}`, {
        pdu: psu.pdu_id ?? '',
        outlet: psu.outlet_name ?? '',
        leg: psu.leg ?? 'L1',
        amps: psu.draw_w / (vLeg * Math.max(0.5, psu.power_factor)),
      });
    }
  }

  // Deterministic greedy 1-move rebalance across outlets on each PSU's assigned PDU (preserves A/B feed diversity)
  for (let pass = 0; pass < 4; pass++) {
    let improved = false;
    for (const dev of working.devices) {
      for (const psu of dev.psus) {
        if (!psu.pdu_id) continue;
        const pdu = pduMap.get(psu.pdu_id);
        if (!pdu || pdu.outlets.length === 0) continue;

        const origOutlet = psu.outlet_name ?? null;
        const origLeg = psu.leg ?? null;
        const origBreaker = psu.breaker_id ?? null;
        if (origOutlet) occupiedOutlets.delete(`${pdu.id}::${origOutlet}`);

        let bestOutlet = pdu.outlets.find((o) => o.name === origOutlet) ?? null;
        let bestScore = currentScore;

        // Evaluate one representative free compatible outlet per breaker to stay sub-50ms
        const seenBreakers = new Set<string>();
        for (const candidate of pdu.outlets) {
          const bkKey = candidate.breaker_id ?? candidate.leg;
          if (seenBreakers.has(bkKey)) continue;
          if (occupiedOutlets.has(`${pdu.id}::${candidate.name}`)) continue;
          if (!checkSocketCompatibility(dev.plug_type, candidate.socket_type)) continue;
          seenBreakers.add(bkKey);

          psu.outlet_name = candidate.name;
          psu.leg = candidate.leg;
          psu.breaker_id = candidate.breaker_id ?? null;

          const trialVal = evaluatePreChangeValidation(working, options);
          const trialScore = getWorstBreakerOverloadScore(trialVal);
          if (trialScore + 1e-3 < bestScore) {
            bestScore = trialScore;
            bestOutlet = candidate;
          }
        }

        if (bestOutlet) {
          psu.outlet_name = bestOutlet.name;
          psu.leg = bestOutlet.leg;
          psu.breaker_id = bestOutlet.breaker_id ?? null;
          occupiedOutlets.add(`${pdu.id}::${bestOutlet.name}`);
          if (bestOutlet.name !== origOutlet) {
            currentScore = bestScore;
            improved = true;
          }
        } else {
          psu.outlet_name = origOutlet;
          psu.leg = origLeg;
          psu.breaker_id = origBreaker;
          if (origOutlet) occupiedOutlets.add(`${pdu.id}::${origOutlet}`);
        }
      }
    }
    if (!improved) break;
  }

  const afterValidation = evaluatePreChangeValidation(working, options);
  const moves: PatchMove[] = [];
  for (const dev of working.devices) {
    for (const psu of dev.psus) {
      const orig = originalLocations.get(`${dev.id}::${psu.port_id}`);
      if (!orig) continue;
      if (
        (psu.pdu_id ?? '') !== orig.pdu ||
        (psu.outlet_name ?? '') !== orig.outlet ||
        (psu.leg ?? '') !== orig.leg
      ) {
        moves.push({
          device: dev.name,
          psu_port: psu.port_id,
          current_pdu: orig.pdu,
          current_outlet: orig.outlet,
          current_leg: orig.leg,
          target_pdu: psu.pdu_id ?? '',
          target_outlet: psu.outlet_name ?? '',
          target_leg: psu.leg ?? '',
          delta_amps: Number(orig.amps.toFixed(2)),
        });
      }
    }
  }

  return {
    balancedTopology: working,
    moves,
    beforeValidation,
    afterValidation,
    solveTimeMs: Math.max(0.05, nowMs() - start),
    solved: afterValidation.overallVerdict !== 'FAIL',
  };
}

function csvEscape(value: string | number): string {
  const s = String(value);
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildTechnicianCsvDiffPlan(moves: PatchMove[]): string {
  const header =
    'device,psu_port,current_pdu,current_outlet,current_leg,target_pdu,target_outlet,target_leg,delta_amps';
  const rows = moves.map((m) =>
    [
      m.device,
      m.psu_port,
      m.current_pdu,
      m.current_outlet,
      m.current_leg,
      m.target_pdu,
      m.target_outlet,
      m.target_leg,
      m.delta_amps.toFixed(2),
    ]
      .map(csvEscape)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

export interface JsonAuditLog {
  schema_version: '1.0';
  tool: 'wyesim';
  input_topology_sha256: string;
  generated_at: string;
  compliance_profile: ComplianceProfile;
  verdict: ValidationVerdict;
  headline: string;
  steady_state: IntermediateEvaluation;
  n1_scenarios: Record<string, IntermediateEvaluation>;
  warnings: IntermediateNotice[];
  unmodeled_nodes: IntermediateTopology['unmodeled_nodes'];
  advisories: IntermediateNotice[];
  proposed_moves: PatchMove[];
  disclaimer: string;
}

export function buildJsonAuditLog(
  topology: IntermediateTopology,
  validation: PreChangeValidationResult,
  moves: PatchMove[] = [],
  generatedAt = new Date().toISOString()
): JsonAuditLog {
  return {
    schema_version: '1.0',
    tool: 'wyesim',
    input_topology_sha256: sha256Hex(canonicalizeJson(topology)),
    generated_at: generatedAt,
    compliance_profile: validation.steadyState.complianceProfile,
    verdict: validation.overallVerdict,
    headline: validation.headline,
    steady_state: validation.steadyState,
    n1_scenarios: validation.n1Scenarios,
    warnings: validation.warnings,
    unmodeled_nodes: topology.unmodeled_nodes,
    advisories: validation.advisories,
    proposed_moves: moves,
    disclaimer: PE_ENGINEERING_DISCLAIMER,
  };
}
