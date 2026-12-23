import {
  LOADED_DEVICE_CATALOG,
  LOADED_PDU_CATALOG,
} from '../data/catalogLoader';
import {
  BranchEvaluation,
  BreakerTech,
  CascadeWave,
  ComplianceProfile,
  CordEvaluation,
  DeviceEvaluation,
  DeviceStatus,
  getLineToNeutralVoltage,
  HardwareDeviceSpec,
  isDeltaVoltage,
  isPlugCompatible,
  isSinglePhaseVoltage,
  LoadSeverity,
  OutletAssignment,
  PduEvaluation,
  PduSide,
  PduSpec,
  Phase,
  RackDeviceInstance,
  RackEvaluation,
  SimulationConfig,
} from '../types/power';
import {
  computeComplianceTripLimits,
  computeThermalDeratingFactorCore,
  evaluateNeutralThreshold,
} from './compliance';

export const DEVICE_CATALOG: HardwareDeviceSpec[] = LOADED_DEVICE_CATALOG;

export const PDU_CATALOG: PduSpec[] = LOADED_PDU_CATALOG;

const customDeviceRegistry = new Map<string, HardwareDeviceSpec>();

export function registerCustomDeviceSpec(spec: HardwareDeviceSpec): void {
  customDeviceRegistry.set(spec.id, { ...spec, isCustom: true });
}

export function clearCustomDeviceSpecs(): void {
  customDeviceRegistry.clear();
}

export function getAllDeviceSpecs(): HardwareDeviceSpec[] {
  return [...DEVICE_CATALOG, ...Array.from(customDeviceRegistry.values())];
}

export function getDeviceSpec(catalogId: string): HardwareDeviceSpec {
  const custom = customDeviceRegistry.get(catalogId);
  if (custom) return custom;
  const found = DEVICE_CATALOG.find((d) => d.id === catalogId);
  if (!found) {
    throw new Error(`Unknown hardware catalog ID: ${catalogId}`);
  }
  return found;
}

export function getPduSpec(pduId: string): PduSpec {
  const found = PDU_CATALOG.find((p) => p.id === pduId);
  if (!found) {
    throw new Error(`Unknown PDU catalog ID: ${pduId}`);
  }
  return found;
}

/**
 * Per-cord RMS apparent current (Amps).
 * Breakers trip on apparent RMS current, never raw watts.
 */
export function computeCordAmps(
  watts: number,
  vLN: number,
  powerFactor: number
): number {
  if (watts <= 0 || vLN <= 0 || powerFactor <= 0) return 0;
  return watts / (vLN * powerFactor);
}

/**
 * Breaker ambient thermal derating factor.
 * - hydraulic-magnetic (UL 489): ambient-immune across -40°C to +85°C (factor = 1.0)
 * - thermal-magnetic (legacy): derates above 40°C; exactly 0.85 at 55°C
 */
export function computeThermalDeratingFactor(
  breakerTech: BreakerTech,
  ambientTempC: number
): number {
  return computeThermalDeratingFactorCore(breakerTech, ambientTempC);
}

/**
 * Single-derating continuous load calculation (default NEC_80 for backward compatibility).
 * Never double-derates NEC 80% with cable derating.
 */
export function computeEffectiveTripAmps(
  ratedAmps: number,
  breakerTech: BreakerTech,
  ambientTempC: number,
  complianceProfile: ComplianceProfile = 'NEC_80',
  cableDeratingFactor = 1.0
): {
  continuousLimitAmps: number;
  twoNCeilingAmps: number;
  deratingFactor: number;
  effectiveTripAmps: number;
} {
  const limits = computeComplianceTripLimits({
    ratedAmps,
    breakerTech,
    ambientTempC,
    complianceProfile,
    cableDeratingFactor,
  });
  return {
    continuousLimitAmps: limits.continuousLimitAmps,
    twoNCeilingAmps: limits.twoNCeilingAmps,
    deratingFactor: limits.deratingFactor,
    effectiveTripAmps: limits.effectiveTripAmps,
  };
}

/**
 * Phase current unbalance (%) across L1, L2, L3.
 * PDU thresholds: <= 15% normal, > 15% warning, > 20% critical.
 * (Distinct from NEMA MG-1 1.0% voltage unbalance!)
 */
export function computePhaseCurrentUnbalance(
  ia: number,
  ib: number,
  ic: number
): { avg: number; unbalancePct: number; severity: LoadSeverity } {
  const avg = (ia + ib + ic) / 3;
  if (avg <= 1e-6) {
    return { avg: 0, unbalancePct: 0, severity: 'normal' };
  }
  const maxDev = Math.max(
    Math.abs(ia - avg),
    Math.abs(ib - avg),
    Math.abs(ic - avg)
  );
  const unbalancePct = (maxDev / avg) * 100;
  let severity: LoadSeverity = 'normal';
  if (unbalancePct > 20) severity = 'critical';
  else if (unbalancePct > 15) severity = 'warning';
  return { avg, unbalancePct, severity };
}

/**
 * Wye neutral RMS current combining fundamental vector sum (I_F)
 * and zero-sequence triplen 3rd harmonic arithmetic sum (I_3N).
 */
export function computeWyeNeutralCurrent(
  ia: number,
  ib: number,
  ic: number,
  i3a = 0,
  i3b = 0,
  i3c = 0
): {
  fundamentalNeutralAmps: number;
  triplenHarmonicNeutralAmps: number;
  totalNeutralAmps: number;
} {
  const radicand = Math.max(
    0,
    ia * ia + ib * ib + ic * ic - ia * ib - ib * ic - ic * ia
  );
  const fundamentalNeutralAmps = Math.sqrt(radicand);
  const triplenHarmonicNeutralAmps = i3a + i3b + i3c;
  const totalNeutralAmps = Math.sqrt(
    fundamentalNeutralAmps * fundamentalNeutralAmps +
      triplenHarmonicNeutralAmps * triplenHarmonicNeutralAmps
  );
  return {
    fundamentalNeutralAmps,
    triplenHarmonicNeutralAmps,
    totalNeutralAmps,
  };
}

/**
 * Exact 3-phase Delta line-conductor current magnitudes via phasor subtraction
 * for arbitrary balanced or unbalanced line-to-line branch loads:
 *   I_AB ∠ 0°, I_BC ∠ -120°, I_CA ∠ +120°
 *   I_L1 = I_AB - I_CA  =>  |I_L1| = sqrt(I_AB^2 + I_CA^2 + I_AB * I_CA)
 *   I_L2 = I_BC - I_AB  =>  |I_L2| = sqrt(I_BC^2 + I_AB^2 + I_BC * I_AB)
 *   I_L3 = I_CA - I_BC  =>  |I_L3| = sqrt(I_CA^2 + I_BC^2 + I_CA * I_BC)
 *
 * Satisfies KCL for unbalanced loads (e.g. single leg I_AB=10A => L1=10A, L2=10A, L3=0A)
 * and exact sqrt(3) scaling for balanced loads (I_AB=I_BC=I_CA=I => L1=L2=L3=sqrt(3)*I).
 */
export function computeDeltaLineCurrents(
  iAB: number,
  iBC: number,
  iCA: number
): Record<Phase, number> {
  const ab = Math.max(0, iAB);
  const bc = Math.max(0, iBC);
  const ca = Math.max(0, iCA);
  return {
    L1: Math.sqrt(ab * ab + ca * ca + ab * ca),
    L2: Math.sqrt(bc * bc + ab * ab + bc * ab),
    L3: Math.sqrt(ca * ca + bc * bc + ca * bc),
  };
}

function getDeviceNominalWatts(
  device: RackDeviceInstance,
  spec: HardwareDeviceSpec
): number {
  if (
    device.customWatts !== undefined &&
    Number.isFinite(device.customWatts) &&
    device.customWatts >= 0
  ) {
    return device.customWatts;
  }
  return device.loadMode === 'max' ? spec.maxWatts : spec.typicalWatts;
}

/**
 * Derives physical 2+2+2 wiring assignments for 6-PSU GPU servers under
 * 3-Feed N+1 topology when explicit `device.feedC` assignments are omitted.
 */
export function resolveEffectiveFeeds(
  dev: RackDeviceInstance,
  spec: HardwareDeviceSpec,
  topologyMode: '2N' | '3-feed-N+1',
  pduCSpec: PduSpec,
  pduCOccupied: Set<string>
): {
  feedA: OutletAssignment[];
  feedB: OutletAssignment[];
  feedC: OutletAssignment[];
} {
  if (topologyMode !== '3-feed-N+1') {
    return { feedA: dev.feedA, feedB: dev.feedB, feedC: [] };
  }

  if (dev.feedC && dev.feedC.length > 0) {
    if (spec.psuCount >= 6 && dev.feedA.length >= 3 && dev.feedB.length >= 3) {
      return {
        feedA: dev.feedA.slice(0, 2),
        feedB: dev.feedB.slice(0, 2),
        feedC: dev.feedC,
      };
    }
    return { feedA: dev.feedA, feedB: dev.feedB, feedC: dev.feedC };
  }

  // 6-PSU high-density AI chassis physically re-wire 3+3 -> 2+2+2 across PDUs A, B, and C
  if (spec.psuCount >= 6 && dev.feedA.length >= 3 && dev.feedB.length >= 3) {
    const feedA = dev.feedA.slice(0, 2);
    const feedB = dev.feedB.slice(0, 2);

    const allocateCOutlet = (preferredBranchId: string, fallbackBranchIdx: number): OutletAssignment => {
      const branches = pduCSpec.branches;
      const startIdx = Math.max(
        0,
        branches.findIndex((b) => b.id === preferredBranchId)
      );
      const ordered = [
        ...branches.slice(startIdx),
        ...branches.slice(0, startIdx),
      ];
      // First pass: compatible and unoccupied outlet on PDU C
      for (const br of ordered) {
        for (let oi = 0; oi < br.outletTypes.length; oi++) {
          const key = `C:${br.id}:${oi}`;
          if (isPlugCompatible(spec.plug, br.outletTypes[oi]) && !pduCOccupied.has(key)) {
            pduCOccupied.add(key);
            return { pduSide: 'C', branchId: br.id, outletIndex: oi };
          }
        }
      }
      // Second pass: compatible outlet even if crowded
      const fb = branches[fallbackBranchIdx % branches.length];
      const compatIdx = Math.max(
        0,
        fb.outletTypes.findIndex((ot) => isPlugCompatible(spec.plug, ot))
      );
      pduCOccupied.add(`C:${fb.id}:${compatIdx}`);
      return { pduSide: 'C', branchId: fb.id, outletIndex: compatIdx };
    };

    const cordC1 = allocateCOutlet(dev.feedA[2].branchId, 2);
    const cordC2 = allocateCOutlet(
      dev.feedB[2].branchId === cordC1.branchId ? 'B6' : dev.feedB[2].branchId,
      5
    );
    return { feedA, feedB, feedC: [cordC1, cordC2] };
  }

  return { feedA: dev.feedA, feedB: dev.feedB, feedC: [] };
}

const MAX_CASCADE_WAVES = 12;

/**
 * Evaluate full rack 3-phase power state with:
 * - Iterative while(true) cascading breaker trip convergence loop (wave trace)
 * - Exact 208V 3-phase Delta phasor line-current math (and 415V/400V Wye neutral harmonics)
 * - Real physical 3-Feed N+1 (PDU C, 2+2+2) modeling
 * - Server-specific N-1 failover state machine
 */
export function evaluateRack(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): RackEvaluation {
  const vLN = getLineToNeutralVoltage(config.voltageStandard);
  const isDeltaTopology = isDeltaVoltage(config.voltageStandard);
  const isSinglePhase = isSinglePhaseVoltage(config.voltageStandard);
  const complianceProfile: ComplianceProfile = config.complianceProfile ?? 'NEC_80';
  const cableDeratingFactor = config.cableDeratingFactor ?? 1.0;
  const topologyMode = config.topologyMode ?? '2N';
  const isThreeFeed = topologyMode === '3-feed-N+1';
  const activeSides: PduSide[] = isThreeFeed ? ['A', 'B', 'C'] : ['A', 'B'];

  const pduASpec = getPduSpec(config.pduAModelId);
  const pduBSpec = getPduSpec(config.pduBModelId);
  const pduCSpec = getPduSpec(config.pduCModelId ?? config.pduBModelId);

  const feedAOnline = config.feedAOnline;
  const feedBOnline = config.feedBOnline ?? true;
  const feedCOnline = isThreeFeed ? (config.feedCOnline ?? true) : false;

  const feedOnlineMap: Record<PduSide, boolean> = {
    A: feedAOnline,
    B: feedBOnline,
    C: feedCOnline,
  };
  const pduSpecs: Record<PduSide, PduSpec> = {
    A: pduASpec,
    B: pduBSpec,
    C: pduCSpec,
  };

  const manualTrippedBranches = config.trippedBranchOverrides ?? [];
  const manualTripSet = new Set(manualTrippedBranches);

  // Pre-resolve effective per-device feeds once (handles real 2+2+2 PDU C allocation deterministically)
  const pduCOccupied = new Set<string>();
  const resolvedDevices = devices.map((dev) => {
    const spec = getDeviceSpec(dev.catalogId);
    const feeds = resolveEffectiveFeeds(dev, spec, topologyMode, pduCSpec, pduCOccupied);
    return { dev, spec, feeds };
  });

  // Dynamic cascading trip state across convergence waves
  const trippedBranchSet = new Set<string>(manualTripSet);
  const overloadTripPeakAmps = new Map<string, number>();
  const overloadTripWave = new Map<string, number>();
  const cascadeWaves: CascadeWave[] = [];

  // Reusable wave outputs populated on every convergence pass
  let branchMaps: Record<PduSide, Map<string, BranchEvaluation>> = {
    A: new Map(),
    B: new Map(),
    C: new Map(),
  };
  let deviceEvals: DeviceEvaluation[] = [];
  let totalNominalWatts = 0;
  let totalActiveWatts = 0;
  let plugMismatchCount = 0;
  let samePduViolationCount = 0;
  let hardShutdownCount = 0;
  let throttledCount = 0;

  let wave = 1;
  while (true) {
    branchMaps = { A: new Map(), B: new Map(), C: new Map() };

    for (const side of activeSides) {
      const spec = pduSpecs[side];
      for (const branch of spec.branches) {
        const limits = computeEffectiveTripAmps(
          branch.ratedAmps,
          spec.breakerTech,
          config.ambientTempC,
          complianceProfile,
          cableDeratingFactor
        );
        const key = `${side}:${branch.id}`;
        const manuallyTripped = manualTripSet.has(key);
        const alreadyTripped = trippedBranchSet.has(key);
        branchMaps[side].set(branch.id, {
          pduSide: side,
          branchId: branch.id,
          label: branch.label,
          phase: branch.phase,
          ratedAmps: branch.ratedAmps,
          continuousLimitAmps: limits.continuousLimitAmps,
          twoNCeilingAmps: limits.twoNCeilingAmps,
          deratingFactor: limits.deratingFactor,
          effectiveTripAmps: limits.effectiveTripAmps,
          totalAmps: 0,
          postTripAmps: 0,
          trippedWave: overloadTripWave.get(key),
          utilizationPct: 0,
          continuousPct: 0,
          tripped: alreadyTripped,
          manuallyTripped,
          exceeds2NCeiling: false,
          severity: alreadyTripped ? 'critical' : 'normal',
          cords: [],
          outletOccupancy: {},
          outletCollisionCount: 0,
        });
      }
    }

    totalNominalWatts = 0;
    totalActiveWatts = 0;
    plugMismatchCount = 0;
    samePduViolationCount = 0;
    hardShutdownCount = 0;
    throttledCount = 0;
    deviceEvals = [];

    for (const { dev, spec, feeds } of resolvedDevices) {
      const nominalWatts = getDeviceNominalWatts(dev, spec);
      totalNominalWatts += nominalWatts;

      const h3Ratio =
        config.thirdHarmonicOverride !== null
          ? config.thirdHarmonicOverride
          : dev.thirdHarmonicRatio ?? spec.defaultThirdHarmonicRatio;

      const cordLiveA = feeds.feedA.map(
        (c) => feedOnlineMap[c.pduSide] && !trippedBranchSet.has(`${c.pduSide}:${c.branchId}`)
      );
      const cordLiveB = feeds.feedB.map(
        (c) => feedOnlineMap[c.pduSide] && !trippedBranchSet.has(`${c.pduSide}:${c.branchId}`)
      );
      const cordLiveC = feeds.feedC.map(
        (c) => feedOnlineMap[c.pduSide] && !trippedBranchSet.has(`${c.pduSide}:${c.branchId}`)
      );

      const liveCountA = cordLiveA.filter(Boolean).length;
      const liveCountB = cordLiveB.filter(Boolean).length;
      const liveCountC = cordLiveC.filter(Boolean).length;
      const energizedPsus = liveCountA + liveCountB + liveCountC;

      const usesFeedC = feeds.feedC.length > 0;
      const allFeedsHealthy =
        feedAOnline &&
        feedBOnline &&
        (!usesFeedC || feedCOnline) &&
        liveCountA === feeds.feedA.length &&
        liveCountB === feeds.feedB.length &&
        liveCountC === feeds.feedC.length;

      // Server-specific N-1 failover state machine (purely derived from physical energized PSUs)
      let status: DeviceStatus = 'ONLINE';
      let statusReason = usesFeedC
        ? 'Active-active A+B+C balanced 3-feed supply'
        : 'Active-active A+B balanced feed';
      let activeWatts = nominalWatts;
      let feedAWatts = 0;
      let feedBWatts = 0;
      let feedCWatts = 0;

      if (allFeedsHealthy) {
        if (spec.failoverBehavior === 'cold-redundancy') {
          status = 'STANDBY';
          if (usesFeedC) {
            statusReason =
              'Cold Redundancy (3-Feed N+1): Feed A + B carry active load; Feed C standby (<100 µs wake)';
            feedAWatts = nominalWatts / 2;
            feedBWatts = nominalWatts / 2;
            feedCWatts = 0;
          } else {
            statusReason =
              'Cold Redundancy: Feed A carries 100%; Feed B sleeps at 0A (<100 µs wake)';
            feedAWatts = nominalWatts;
            feedBWatts = 0;
          }
        } else if (spec.failoverBehavior === 'hard-shutdown') {
          status = 'ONLINE';
          statusReason = usesFeedC
            ? '6/6 PSUs active (3-Feed N+1 2+2+2 across PDUs A, B & C — survives any single feed loss)'
            : '6/6 PSUs active (Warning: 3+3 A/B wiring hard-shutdowns on feed loss)';
          if (usesFeedC) {
            feedAWatts = nominalWatts / 3;
            feedBWatts = nominalWatts / 3;
            feedCWatts = nominalWatts / 3;
          } else {
            feedAWatts = nominalWatts / 2;
            feedBWatts = nominalWatts / 2;
          }
        } else if (spec.failoverBehavior === 'gpu-power-brake') {
          status = 'ONLINE';
          statusReason = usesFeedC
            ? '6/6 PSUs active (3-Feed N+1 2+2+2 retains 4/6 PSUs — full clocks on single-feed loss)'
            : '6/6 PSUs active (3+3 FTR engages 25% GPU Power Brake on feed loss)';
          if (usesFeedC) {
            feedAWatts = nominalWatts / 3;
            feedBWatts = nominalWatts / 3;
            feedCWatts = nominalWatts / 3;
          } else {
            feedAWatts = nominalWatts / 2;
            feedBWatts = nominalWatts / 2;
          }
        } else {
          status = 'ONLINE';
          statusReason = 'Active-active redundant load sharing';
          if (usesFeedC) {
            feedAWatts = nominalWatts / 3;
            feedBWatts = nominalWatts / 3;
            feedCWatts = nominalWatts / 3;
          } else {
            feedAWatts = nominalWatts / 2;
            feedBWatts = nominalWatts / 2;
          }
        }
      } else if (energizedPsus === 0 || energizedPsus < spec.minPsusRequired) {
        status = 'HARD_SHUTDOWN';
        statusReason = `${dev.label} shut down. ${energizedPsus} of ${spec.minPsusRequired} required PSUs energized.`;
        activeWatts = 0;
        feedAWatts = 0;
        feedBWatts = 0;
        feedCWatts = 0;
        hardShutdownCount++;
      } else if (
        spec.failoverBehavior === 'gpu-power-brake' &&
        energizedPsus <= 3
      ) {
        status = 'THROTTLED';
        activeWatts = nominalWatts * spec.failoverLoadFactor;
        statusReason = `GPU Power Brake active (${energizedPsus}/${spec.psuCount} PSUs live). Power capped to ${Math.round(
          spec.failoverLoadFactor * 100
        )}% (~20% clocks) to protect surviving branches.`;
        feedAWatts = activeWatts * (liveCountA / energizedPsus);
        feedBWatts = activeWatts * (liveCountB / energizedPsus);
        feedCWatts = activeWatts * (liveCountC / energizedPsus);
        throttledCount++;
      } else if (usesFeedC) {
        status = 'ONLINE';
        const survivingFeeds = [
          liveCountA > 0 ? 'A' : null,
          liveCountB > 0 ? 'B' : null,
          liveCountC > 0 ? 'C' : null,
        ].filter(Boolean);
        statusReason = `3-Feed N+1 (2+2+2) failover: ${energizedPsus}/${spec.psuCount} PSUs live across PDU ${survivingFeeds.join(' + ')} — zero shutdown`;
        feedAWatts = nominalWatts * (liveCountA / energizedPsus);
        feedBWatts = nominalWatts * (liveCountB / energizedPsus);
        feedCWatts = nominalWatts * (liveCountC / energizedPsus);
      } else if (spec.failoverBehavior === 'cold-redundancy') {
        status = 'ONLINE';
        if (liveCountA === 0) {
          statusReason =
            'Failover complete: Cold Redundancy Feed B woke in <100 µs (100% load)';
          feedAWatts = 0;
          feedBWatts = nominalWatts;
        } else if (liveCountB === 0) {
          statusReason =
            'Feed B offline: Feed A sustains 100% load (no standby redundancy remaining)';
          feedAWatts = nominalWatts;
          feedBWatts = 0;
        } else {
          statusReason =
            'Branch fault failover: surviving PSUs carrying 100% of chassis load';
          feedAWatts = nominalWatts * (liveCountA / energizedPsus);
          feedBWatts = nominalWatts * (liveCountB / energizedPsus);
        }
      } else {
        status = 'ONLINE';
        if (!feedAOnline) {
          statusReason = 'Failover active: Feed B carrying 100% of server load';
        } else if (!feedBOnline) {
          statusReason = 'Failover active: Feed A carrying 100% of server load';
        } else {
          statusReason =
            'Branch fault failover: surviving cords carrying 100% of server load';
        }
        feedAWatts = nominalWatts * (liveCountA / energizedPsus);
        feedBWatts = nominalWatts * (liveCountB / energizedPsus);
      }

      totalActiveWatts += activeWatts;

      const samePduViolation =
        feeds.feedA.some((c) => c.pduSide !== 'A') ||
        feeds.feedB.some((c) => c.pduSide !== 'B') ||
        feeds.feedC.some((c) => c.pduSide !== 'C') ||
        (feeds.feedA.length > 0 &&
          feeds.feedB.length > 0 &&
          feeds.feedA[0].pduSide === feeds.feedB[0].pduSide);

      if (samePduViolation) {
        samePduViolationCount++;
      }

      const deviceCords: CordEvaluation[] = [];
      let devFeedAAmps = 0;
      let devFeedBAmps = 0;
      let devFeedCAmps = 0;
      let hasPlugMismatch = false;

      const processFeed = (
        feed: PduSide,
        assignments: OutletAssignment[],
        liveFlags: boolean[],
        totalFeedWatts: number
      ) => {
        const liveCount = liveFlags.filter(Boolean).length;
        const perLiveCordWatts = liveCount > 0 ? totalFeedWatts / liveCount : 0;

        assignments.forEach((assign, cordIndex) => {
          const pduSpec = pduSpecs[assign.pduSide];
          const branchEval = branchMaps[assign.pduSide].get(assign.branchId);
          const branchSpec = pduSpec.branches.find((b) => b.id === assign.branchId);
          const outletSocket =
            branchSpec?.outletTypes[assign.outletIndex] ?? 'C13';
          const plugCompatible = isPlugCompatible(spec.plug, outletSocket);

          if (!plugCompatible) {
            hasPlugMismatch = true;
            plugMismatchCount++;
          }

          const isCordLive = liveFlags[cordIndex];
          const cordWatts = isCordLive ? perLiveCordWatts : 0;
          const perCordAmps = computeCordAmps(cordWatts, vLN, spec.powerFactor);

          const isColdStandby =
            allFeedsHealthy &&
            spec.failoverBehavior === 'cold-redundancy' &&
            ((!usesFeedC && feed === 'B') || (usesFeedC && feed === 'C'));

          const thirdHarmonicAmps = perCordAmps * h3Ratio;

          const cordEval: CordEvaluation = {
            deviceId: dev.instanceId,
            deviceLabel: dev.label,
            catalogId: dev.catalogId,
            feed,
            cordIndex,
            plug: spec.plug,
            branchId: assign.branchId,
            outletIndex: assign.outletIndex,
            outletSocket,
            phase: branchSpec?.phase ?? 'L1',
            watts: cordWatts,
            amps: perCordAmps,
            thirdHarmonicAmps,
            plugCompatible,
            samePduViolation,
            outletCollision: false,
            standbyColdRedundancy: isColdStandby,
          };

          deviceCords.push(cordEval);
          if (feed === 'A') devFeedAAmps += perCordAmps;
          else if (feed === 'B') devFeedBAmps += perCordAmps;
          else devFeedCAmps += perCordAmps;

          if (branchEval) {
            branchEval.cords.push(cordEval);
            branchEval.totalAmps += perCordAmps;
            if (branchEval.outletOccupancy[assign.outletIndex]) {
              cordEval.outletCollision = true;
              for (const existing of branchEval.cords) {
                if (existing.outletIndex === assign.outletIndex) {
                  existing.outletCollision = true;
                }
              }
            } else {
              branchEval.outletOccupancy[assign.outletIndex] = {
                deviceId: dev.instanceId,
                cordLabel: `${dev.label} (${feed}${cordIndex + 1})`,
              };
            }
          }
        });
      };

      processFeed('A', feeds.feedA, cordLiveA, feedAWatts);
      processFeed('B', feeds.feedB, cordLiveB, feedBWatts);
      if (feeds.feedC.length > 0) {
        processFeed('C', feeds.feedC, cordLiveC, feedCWatts);
      }

      deviceEvals.push({
        instanceId: dev.instanceId,
        label: dev.label,
        catalogId: dev.catalogId,
        spec,
        uStart: dev.uStart,
        uHeight: spec.uHeight,
        nominalWatts,
        activeWatts,
        status,
        statusReason,
        energizedPsus,
        feedAAmps: devFeedAAmps,
        feedBAmps: devFeedBAmps,
        feedCAmps: devFeedCAmps,
        cords: deviceCords,
        hasPlugMismatch,
        hasSamePduViolation: samePduViolation,
        hasOutletCollision: false,
        affectedByTrippedBranch: false,
        trippedBranchIds: [],
      });
    }

    // Check for newly tripped branches in this wave
    const newlyTripped: string[] = [];
    const affectedDeviceSet = new Set<string>();

    for (const side of activeSides) {
      if (!feedOnlineMap[side]) continue;
      for (const b of branchMaps[side].values()) {
        const key = `${side}:${b.branchId}`;
        if (!trippedBranchSet.has(key) && b.totalAmps > b.effectiveTripAmps + 1e-4) {
          trippedBranchSet.add(key);
          overloadTripPeakAmps.set(key, b.totalAmps);
          overloadTripWave.set(key, wave);
          newlyTripped.push(key);
          for (const c of b.cords) {
            affectedDeviceSet.add(c.deviceLabel);
          }
        }
      }
    }

    if (newlyTripped.length === 0 || wave >= MAX_CASCADE_WAVES) {
      break;
    }

    cascadeWaves.push({
      wave,
      trippedBranches: newlyTripped,
      affectedDevices: Array.from(affectedDeviceSet),
    });
    wave++;
  }

  // Finalize PDU evaluations
  const buildPduEval = (side: PduSide): PduEvaluation => {
    const spec = pduSpecs[side];
    const online = feedOnlineMap[side];
    const branchPhaseAmps: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
    const phaseHarmonicAmps: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
    const branches: BranchEvaluation[] = [];
    const trippedBranches: string[] = [];

    for (const branchSpec of spec.branches) {
      const b = branchMaps[side].get(branchSpec.id)!;
      const key = `${side}:${b.branchId}`;
      const peakTripAmps = overloadTripPeakAmps.get(key);

      // Post-convergence steady-state current on this branch
      b.postTripAmps = b.tripped ? 0 : b.totalAmps;

      // Preserve tripping fault peak current on overload-tripped breakers so operators see why it blew
      if (peakTripAmps !== undefined) {
        b.totalAmps = peakTripAmps;
        b.trippedWave = overloadTripWave.get(key);
      }

      b.utilizationPct = b.ratedAmps > 0 ? (b.totalAmps / b.ratedAmps) * 100 : 0;
      b.continuousPct =
        b.effectiveTripAmps > 0 ? (b.totalAmps / b.effectiveTripAmps) * 100 : 0;

      b.tripped =
        b.manuallyTripped ||
        peakTripAmps !== undefined ||
        (online && b.totalAmps > b.effectiveTripAmps + 1e-4);
      b.exceeds2NCeiling =
        feedAOnline &&
        feedBOnline &&
        (!isThreeFeed || feedCOnline) &&
        b.totalAmps > b.twoNCeilingAmps + 1e-4;

      if (b.tripped) {
        b.severity = 'critical';
        trippedBranches.push(b.branchId);
      } else if (b.totalAmps > b.effectiveTripAmps * 0.85 || b.exceeds2NCeiling) {
        b.severity = 'warning';
      } else {
        b.severity = 'normal';
      }

      const seenOutlets = new Map<number, number>();
      for (const c of b.cords) {
        seenOutlets.set(c.outletIndex, (seenOutlets.get(c.outletIndex) ?? 0) + 1);
      }
      b.outletCollisionCount = Array.from(seenOutlets.values()).filter(
        (count) => count > 1
      ).length;

      branchPhaseAmps[b.phase] += b.totalAmps;
      for (const c of b.cords) {
        phaseHarmonicAmps[b.phase] += c.thirdHarmonicAmps;
      }
      branches.push(b);
    }

    // Exact 208V Delta line-conductor phasors vs Wye phase currents
    const phaseAmps: Record<Phase, number> = isDeltaTopology
      ? computeDeltaLineCurrents(
          branchPhaseAmps.L1,
          branchPhaseAmps.L2,
          branchPhaseAmps.L3
        )
      : isSinglePhase
      ? {
          L1: branchPhaseAmps.L1 + branchPhaseAmps.L2 + branchPhaseAmps.L3,
          L2: 0,
          L3: 0,
        }
      : { ...branchPhaseAmps };

    const branchAmpsSum = branchPhaseAmps.L1 + branchPhaseAmps.L2 + branchPhaseAmps.L3;
    const totalAmpsSum = phaseAmps.L1 + phaseAmps.L2 + phaseAmps.L3;
    const apparentKva = (branchAmpsSum * vLN) / 1000;
    const { avg, unbalancePct, severity: unbalanceSeverity } = isSinglePhase
      ? { avg: totalAmpsSum, unbalancePct: 0, severity: 'normal' as LoadSeverity }
      : computePhaseCurrentUnbalance(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
    const neutral = isDeltaTopology
      ? {
          fundamentalNeutralAmps: 0,
          triplenHarmonicNeutralAmps: 0,
          totalNeutralAmps: 0,
        }
      : isSinglePhase
      ? {
          fundamentalNeutralAmps: totalAmpsSum,
          triplenHarmonicNeutralAmps: 0,
          totalNeutralAmps: totalAmpsSum,
        }
      : computeWyeNeutralCurrent(
          phaseAmps.L1,
          phaseAmps.L2,
          phaseAmps.L3,
          phaseHarmonicAmps.L1,
          phaseHarmonicAmps.L2,
          phaseHarmonicAmps.L3
        );

    const mainLimits = computeEffectiveTripAmps(
      spec.ratedAmps,
      spec.breakerTech,
      config.ambientTempC,
      complianceProfile,
      cableDeratingFactor
    );
    const maxPhaseAmps = Math.max(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
    const mainOverloaded =
      online && maxPhaseAmps > mainLimits.effectiveTripAmps + 1e-4;
    const maxThdRatio =
      config.thirdHarmonicOverride !== null
        ? config.thirdHarmonicOverride
        : devices.reduce((mx, d) => {
            const devSpec = getDeviceSpec(d.catalogId);
            return Math.max(mx, d.thirdHarmonicRatio ?? devSpec.defaultThirdHarmonicRatio);
          }, 0);
    const neutralCheck = evaluateNeutralThreshold({
      totalNeutralAmps: neutral.totalNeutralAmps,
      neutralRatedAmps: spec.neutralRatedAmps,
      phaseRatedAmps: spec.ratedAmps,
      maxThdRatio,
      complianceProfile,
      isDeltaOrDc: isDeltaTopology,
    });
    const neutralWarning = online && neutralCheck.neutralWarning;
    const neutralPct = neutralCheck.neutralPct;

    return {
      side,
      spec,
      online,
      isDeltaTopology,
      deratingFactor: mainLimits.deratingFactor,
      thermalDerated: mainLimits.deratingFactor < 0.999,
      phaseAmps,
      branchPhaseAmps,
      phaseHarmonicAmps,
      totalAmpsSum,
      apparentKva,
      avgPhaseAmps: avg,
      currentUnbalancePct: unbalancePct,
      unbalanceSeverity,
      fundamentalNeutralAmps: neutral.fundamentalNeutralAmps,
      triplenHarmonicNeutralAmps: neutral.triplenHarmonicNeutralAmps,
      totalNeutralAmps: neutral.totalNeutralAmps,
      neutralWarning,
      neutralPct,
      branches,
      trippedBranches,
      mainOverloaded,
      mainEffectiveLimitAmps: mainLimits.effectiveTripAmps,
    };
  };

  const pduA = buildPduEval('A');
  const pduB = buildPduEval('B');
  const pduC = isThreeFeed ? buildPduEval('C') : undefined;

  const allPdus = pduC ? [pduA, pduB, pduC] : [pduA, pduB];

  // Annotate devices affected by tripped branches or outlet collisions
  const trippedBySide: Record<PduSide, Set<string>> = {
    A: new Set(pduA.trippedBranches),
    B: new Set(pduB.trippedBranches),
    C: new Set(pduC?.trippedBranches ?? []),
  };
  for (const devEval of deviceEvals) {
    const hits = new Set<string>();
    let hasCollision = false;
    for (const c of devEval.cords) {
      const side = c.feed;
      if (trippedBySide[side].has(c.branchId)) {
        hits.add(`${side}:${c.branchId}`);
      }
      if (c.outletCollision) {
        hasCollision = true;
      }
    }
    devEval.trippedBranchIds = Array.from(hits);
    devEval.affectedByTrippedBranch = hits.size > 0;
    devEval.hasOutletCollision = hasCollision;
  }

  const trippedBranchCount = allPdus.reduce(
    (sum, p) => sum + p.trippedBranches.length,
    0
  );
  const outletCollisionCount = allPdus.reduce(
    (sum, p) => sum + p.branches.reduce((bSum, b) => bSum + b.outletCollisionCount, 0),
    0
  );
  const nemaVoltageWarning = config.nemaVoltageUnbalancePct > 1.0 + 1e-6;

  let overallStatus: LoadSeverity = 'normal';
  if (
    trippedBranchCount > 0 ||
    hardShutdownCount > 0 ||
    allPdus.some((p) => p.mainOverloaded) ||
    plugMismatchCount > 0 ||
    samePduViolationCount > 0 ||
    outletCollisionCount > 0 ||
    allPdus.some((p) => p.unbalanceSeverity === 'critical')
  ) {
    overallStatus = 'critical';
  } else if (
    throttledCount > 0 ||
    allPdus.some((p) => p.neutralWarning) ||
    nemaVoltageWarning ||
    allPdus.some((p) => p.unbalanceSeverity === 'warning')
  ) {
    overallStatus = 'warning';
  }

  return {
    voltageStandard: config.voltageStandard,
    vLN,
    isDeltaTopology,
    feedAOnline,
    feedBOnline,
    feedCOnline,
    topologyMode,
    manualTrippedBranches,
    ambientTempC: config.ambientTempC,
    nemaVoltageUnbalancePct: config.nemaVoltageUnbalancePct,
    nemaVoltageWarning,
    totalNominalWatts,
    totalActiveWatts,
    pduA,
    pduB,
    pduC,
    devices: deviceEvals,
    cascadeWaves,
    trippedBranchCount,
    plugMismatchCount,
    samePduViolationCount,
    outletCollisionCount,
    hardShutdownCount,
    throttledCount,
    overallStatus,
  };
}
