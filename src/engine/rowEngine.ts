import {
  AutoPatchResult,
  BuswayFeedEvaluation,
  isPlugCompatible,
  LoadSeverity,
  OutletAssignment,
  PduSide,
  PduSpec,
  Phase,
  RackDeviceInstance,
  RackEvaluation,
  RackRecord,
  RackRole,
  RowAutoBalanceResult,
  RowEvaluation,
  SimulationConfig,
  TempUnit,
} from '../types/power';
import {
  computeEffectiveTripAmps,
  computePhaseCurrentUnbalance,
  computeWyeNeutralCurrent,
  evaluateRack,
  getDeviceSpec,
  getPduSpec,
} from './powerEngine';
import { autoBalance } from './autoBalancer';
import { DEMO_PRESETS, DEMO_UNBALANCED_PRESET } from '../data/presets';

export interface RowBuswayState {
  buswayAOnline: boolean;
  buswayBOnline: boolean;
  buswayRatingAmps?: number;
}

const PHASES: Phase[] = ['L1', 'L2', 'L3'];

const PHASE_PERMUTATIONS: Record<Phase, Phase>[] = [
  { L1: 'L1', L2: 'L2', L3: 'L3' },
  { L1: 'L2', L2: 'L3', L3: 'L1' },
  { L1: 'L3', L2: 'L1', L3: 'L2' },
  { L1: 'L1', L2: 'L3', L3: 'L2' },
  { L1: 'L2', L2: 'L1', L3: 'L3' },
  { L1: 'L3', L2: 'L2', L3: 'L1' },
];

export function formatTemperature(tempC: number, unit: TempUnit): string {
  if (unit === 'F') {
    const f = Math.round((tempC * 9) / 5 + 32);
    return `${f}°F`;
  }
  return `${Math.round(tempC)}°C`;
}

export function getEffectiveRackConfig(
  config: SimulationConfig,
  busway: RowBuswayState
): SimulationConfig {
  return {
    ...config,
    feedAOnline: config.feedAOnline && busway.buswayAOnline,
    feedBOnline: (config.feedBOnline ?? true) && busway.buswayBOnline,
    feedCOnline: config.feedCOnline ?? true,
  };
}

function classifyUnbalance(pct: number): LoadSeverity {
  if (pct > 20) return 'critical';
  if (pct > 15) return 'warning';
  return 'normal';
}

function buildBuswayFeedEvaluation(
  side: 'A' | 'B',
  online: boolean,
  ratedAmps: number,
  phaseAmps: Record<Phase, number>,
  phaseHarmonicAmps: Record<Phase, number>,
  apparentKva: number,
  allDelta: boolean
): BuswayFeedEvaluation {
  const unbal = computePhaseCurrentUnbalance(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
  const neutral = allDelta
    ? { fundamentalNeutralAmps: 0, triplenHarmonicNeutralAmps: 0, totalNeutralAmps: 0 }
    : computeWyeNeutralCurrent(
        phaseAmps.L1,
        phaseAmps.L2,
        phaseAmps.L3,
        phaseHarmonicAmps.L1,
        phaseHarmonicAmps.L2,
        phaseHarmonicAmps.L3
      );
  const maxPhase = Math.max(phaseAmps.L1, phaseAmps.L2, phaseAmps.L3);
  const overloaded = maxPhase > ratedAmps * 0.8 + 0.01;

  return {
    side,
    online,
    ratedAmps,
    phaseAmps,
    phaseHarmonicAmps,
    apparentKva,
    currentUnbalancePct: unbal.unbalancePct,
    unbalanceSeverity: classifyUnbalance(unbal.unbalancePct),
    fundamentalNeutralAmps: neutral.fundamentalNeutralAmps,
    triplenHarmonicNeutralAmps: neutral.triplenHarmonicNeutralAmps,
    totalNeutralAmps: neutral.totalNeutralAmps,
    overloaded,
  };
}

/**
 * Evaluates every rack in the row/pod against the shared upstream Busway A / Busway B state
 * and computes aggregate upstream RPP/Busway 3-phase telemetry.
 */
export function evaluateRow(
  racks: RackRecord[],
  busway: RowBuswayState
): RowEvaluation {
  const buswayRatingAmps = busway.buswayRatingAmps ?? Math.max(250, racks.length * 60);
  const rackEvaluations: Record<string, RackEvaluation> = {};

  const aPhase: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const bPhase: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const aHarm: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const bHarm: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };

  let aKva = 0;
  let bKva = 0;
  let totalNominalWatts = 0;
  let totalActiveWatts = 0;
  let totalTrippedBranches = 0;
  let totalHardShutdowns = 0;
  let totalThrottled = 0;
  let affectedRackCount = 0;
  let allDelta = racks.length > 0;

  for (const rack of racks) {
    const effConfig = getEffectiveRackConfig(rack.config, busway);
    const ev = evaluateRack(rack.devices, effConfig);
    rackEvaluations[rack.id] = ev;

    if (!ev.isDeltaTopology) allDelta = false;
    totalNominalWatts += ev.totalNominalWatts;
    totalActiveWatts += ev.totalActiveWatts;
    totalTrippedBranches += ev.trippedBranchCount;
    totalHardShutdowns += ev.hardShutdownCount;
    totalThrottled += ev.throttledCount;

    if (
      ev.trippedBranchCount > 0 ||
      ev.hardShutdownCount > 0 ||
      ev.plugMismatchCount > 0 ||
      ev.outletCollisionCount > 0
    ) {
      affectedRackCount++;
    }

    aKva += ev.pduA.apparentKva;
    bKva += ev.pduB.apparentKva;

    for (const ph of PHASES) {
      aPhase[ph] += ev.pduA.phaseAmps[ph];
      bPhase[ph] += ev.pduB.phaseAmps[ph];
      aHarm[ph] += ev.pduA.phaseHarmonicAmps[ph];
      bHarm[ph] += ev.pduB.phaseHarmonicAmps[ph];
    }
  }

  const buswayA = buildBuswayFeedEvaluation(
    'A',
    busway.buswayAOnline,
    buswayRatingAmps,
    aPhase,
    aHarm,
    aKva,
    allDelta
  );
  const buswayB = buildBuswayFeedEvaluation(
    'B',
    busway.buswayBOnline,
    buswayRatingAmps,
    bPhase,
    bHarm,
    bKva,
    allDelta
  );

  const combinedPhaseAmps: Record<Phase, number> = {
    L1: aPhase.L1 + bPhase.L1,
    L2: aPhase.L2 + bPhase.L2,
    L3: aPhase.L3 + bPhase.L3,
  };
  const combinedHarm: Record<Phase, number> = {
    L1: aHarm.L1 + bHarm.L1,
    L2: aHarm.L2 + bHarm.L2,
    L3: aHarm.L3 + bHarm.L3,
  };
  const combinedUnbal = computePhaseCurrentUnbalance(
    combinedPhaseAmps.L1,
    combinedPhaseAmps.L2,
    combinedPhaseAmps.L3
  );
  const combinedNeutral = allDelta
    ? { totalNeutralAmps: 0 }
    : computeWyeNeutralCurrent(
        combinedPhaseAmps.L1,
        combinedPhaseAmps.L2,
        combinedPhaseAmps.L3,
        combinedHarm.L1,
        combinedHarm.L2,
        combinedHarm.L3
      );

  return {
    rackCount: racks.length,
    buswayAOnline: busway.buswayAOnline,
    buswayBOnline: busway.buswayBOnline,
    totalNominalWatts,
    totalActiveWatts,
    totalApparentKva: aKva + bKva,
    buswayA,
    buswayB,
    combinedPhaseAmps,
    rowNeutralAmps: combinedNeutral.totalNeutralAmps,
    rowUnbalancePct: combinedUnbal.unbalancePct,
    rowUnbalanceSeverity: classifyUnbalance(combinedUnbal.unbalancePct),
    totalTrippedBranches,
    totalHardShutdowns,
    totalThrottled,
    affectedRackCount,
    rackEvaluations,
  };
}

/**
 * Fast incremental O(1) rack physics + O(R) busway sum update when only one rack changed,
 * keeping 50+ rack pods 60fps smooth while maintaining exact deterministic results.
 */
export function reevaluateSingleRackInRow(
  racks: RackRecord[],
  prevRowEval: RowEvaluation | null,
  changedRackId: string,
  busway: RowBuswayState
): RowEvaluation {
  if (!prevRowEval) {
    return evaluateRow(racks, busway);
  }
  const buswayRatingAmps = busway.buswayRatingAmps ?? Math.max(250, racks.length * 60);
  const rackEvaluations: Record<string, RackEvaluation> = {};

  const aPhase: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const bPhase: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const aHarm: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const bHarm: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };

  let aKva = 0;
  let bKva = 0;
  let totalNominalWatts = 0;
  let totalActiveWatts = 0;
  let totalTrippedBranches = 0;
  let totalHardShutdowns = 0;
  let totalThrottled = 0;
  let affectedRackCount = 0;
  let allDelta = racks.length > 0;

  for (const rack of racks) {
    const cached = rack.id !== changedRackId ? prevRowEval.rackEvaluations[rack.id] : undefined;
    const ev =
      cached ?? evaluateRack(rack.devices, getEffectiveRackConfig(rack.config, busway));
    rackEvaluations[rack.id] = ev;

    if (!ev.isDeltaTopology) allDelta = false;
    totalNominalWatts += ev.totalNominalWatts;
    totalActiveWatts += ev.totalActiveWatts;
    totalTrippedBranches += ev.trippedBranchCount;
    totalHardShutdowns += ev.hardShutdownCount;
    totalThrottled += ev.throttledCount;

    if (
      ev.trippedBranchCount > 0 ||
      ev.hardShutdownCount > 0 ||
      ev.plugMismatchCount > 0 ||
      ev.outletCollisionCount > 0
    ) {
      affectedRackCount++;
    }

    aKva += ev.pduA.apparentKva;
    bKva += ev.pduB.apparentKva;

    for (const ph of PHASES) {
      aPhase[ph] += ev.pduA.phaseAmps[ph];
      bPhase[ph] += ev.pduB.phaseAmps[ph];
      aHarm[ph] += ev.pduA.phaseHarmonicAmps[ph];
      bHarm[ph] += ev.pduB.phaseHarmonicAmps[ph];
    }
  }

  const buswayA = buildBuswayFeedEvaluation(
    'A',
    busway.buswayAOnline,
    buswayRatingAmps,
    aPhase,
    aHarm,
    aKva,
    allDelta
  );
  const buswayB = buildBuswayFeedEvaluation(
    'B',
    busway.buswayBOnline,
    buswayRatingAmps,
    bPhase,
    bHarm,
    bKva,
    allDelta
  );

  const combinedPhaseAmps: Record<Phase, number> = {
    L1: aPhase.L1 + bPhase.L1,
    L2: aPhase.L2 + bPhase.L2,
    L3: aPhase.L3 + bPhase.L3,
  };
  const combinedHarm: Record<Phase, number> = {
    L1: aHarm.L1 + bHarm.L1,
    L2: aHarm.L2 + bHarm.L2,
    L3: aHarm.L3 + bHarm.L3,
  };
  const combinedUnbal = computePhaseCurrentUnbalance(
    combinedPhaseAmps.L1,
    combinedPhaseAmps.L2,
    combinedPhaseAmps.L3
  );
  const combinedNeutral = allDelta
    ? { totalNeutralAmps: 0 }
    : computeWyeNeutralCurrent(
        combinedPhaseAmps.L1,
        combinedPhaseAmps.L2,
        combinedPhaseAmps.L3,
        combinedHarm.L1,
        combinedHarm.L2,
        combinedHarm.L3
      );

  return {
    rackCount: racks.length,
    buswayAOnline: busway.buswayAOnline,
    buswayBOnline: busway.buswayBOnline,
    totalNominalWatts,
    totalActiveWatts,
    totalApparentKva: aKva + bKva,
    buswayA,
    buswayB,
    combinedPhaseAmps,
    rowNeutralAmps: combinedNeutral.totalNeutralAmps,
    rowUnbalancePct: combinedUnbal.unbalancePct,
    rowUnbalanceSeverity: classifyUnbalance(combinedUnbal.unbalancePct),
    totalTrippedBranches,
    totalHardShutdowns,
    totalThrottled,
    affectedRackCount,
    rackEvaluations,
  };
}

/**
 * Attempts to remap all cords on one PDU side of a rack according to a phase permutation
 * (e.g. L1->L2, L2->L3, L3->L1) while preserving outlet compatibility and zero collisions.
 */
function permuteRackPduPhases(
  devices: RackDeviceInstance[],
  pduSpec: PduSpec,
  side: 'A' | 'B',
  perm: Record<Phase, Phase>
): RackDeviceInstance[] | null {
  // Group branches by phase (preserve ordinal index 0, 1 within each phase)
  const branchesByPhase: Record<Phase, typeof pduSpec.branches> = {
    L1: [],
    L2: [],
    L3: [],
  };
  for (const br of pduSpec.branches) {
    branchesByPhase[br.phase].push(br);
  }

  const branchRemap = new Map<string, string>();
  for (const ph of PHASES) {
    const srcList = branchesByPhase[ph];
    const dstList = branchesByPhase[perm[ph]];
    if (srcList.length !== dstList.length) return null;
    for (let i = 0; i < srcList.length; i++) {
      branchRemap.set(srcList[i].id, dstList[i].id);
    }
  }

  const branchById = new Map(pduSpec.branches.map((b) => [b.id, b]));
  const usedByBranch = new Map<string, Set<number>>();

  const cloned = devices.map((d) => ({
    ...d,
    feedA: d.feedA.map((c) => ({ ...c })),
    feedB: d.feedB.map((c) => ({ ...c })),
    feedC: d.feedC ? d.feedC.map((c) => ({ ...c })) : undefined,
  }));

  for (const dev of cloned) {
    const spec = getDeviceSpec(dev.catalogId);
    const list = side === 'A' ? dev.feedA : dev.feedB;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.pduSide !== side) continue;
      const targetBranchId = branchRemap.get(c.branchId);
      if (!targetBranchId) return null;
      const targetBranch = branchById.get(targetBranchId);
      if (!targetBranch) return null;

      let used = usedByBranch.get(targetBranchId);
      if (!used) {
        used = new Set<number>();
        usedByBranch.set(targetBranchId, used);
      }

      // Try same outlet index first if compatible and free; otherwise pick nearest compatible free socket
      let chosenOutlet = -1;
      if (
        c.outletIndex < targetBranch.outletTypes.length &&
        !used.has(c.outletIndex) &&
        isPlugCompatible(spec.plug, targetBranch.outletTypes[c.outletIndex])
      ) {
        chosenOutlet = c.outletIndex;
      } else {
        for (let oi = 0; oi < targetBranch.outletTypes.length; oi++) {
          if (!used.has(oi) && isPlugCompatible(spec.plug, targetBranch.outletTypes[oi])) {
            chosenOutlet = oi;
            break;
          }
        }
      }
      if (chosenOutlet < 0) return null;
      used.add(chosenOutlet);
      list[i] = {
        pduSide: side,
        branchId: targetBranchId,
        outletIndex: chosenOutlet,
      };
    }
  }

  return cloned;
}

/**
 * Row-Wide CSP Auto-Balance:
 * 1. Balances every rack locally with the deterministic symmetric CSP solver.
 * 2. Rotates/permutes per-rack L1/L2/L3 phase mappings across the shared upstream Busway A & B
 *    to minimize aggregate row-level phase unbalance across the entire upstream RPP.
 */
export function autoBalanceRow(
  racks: RackRecord[],
  busway: RowBuswayState
): RowAutoBalanceResult {
  const t0 = performance.now();
  const beforeRowEval = evaluateRow(racks, busway);

  let totalCordsMoved = 0;
  let racksBalanced = 0;

  // Step 1: Locally auto-balance every rack
  const locallyBalanced: RackRecord[] = racks.map((rack) => {
    const cleanConfig: SimulationConfig = {
      ...rack.config,
      trippedBranchOverrides: [],
    };
    const res = autoBalance(rack.devices, cleanConfig);
    totalCordsMoved += res.cordsMoved;
    if (res.solved) racksBalanced++;
    return {
      ...rack,
      config: cleanConfig,
      devices: res.devices,
    };
  });

  // Step 2: Cross-rack upstream RPP/Busway phase permutation optimization
  // Accumulate running Busway A & B phase sums across racks; for each rack pick the
  // valid phase permutation that minimizes aggregate Busway A & B unbalance.
  const runningA: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
  const runningB: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };

  const optimizedRacks: RackRecord[] = locallyBalanced.map((rack) => {
    const effConfig = getEffectiveRackConfig(rack.config, busway);
    const baseEval = evaluateRack(rack.devices, effConfig);
    const pduASpec = getPduSpec(rack.config.pduAModelId);
    const pduBSpec = getPduSpec(rack.config.pduBModelId);

    const pickBestSide = (
      currentDevices: RackDeviceInstance[],
      side: 'A' | 'B',
      pduSpec: PduSpec,
      running: Record<Phase, number>,
      basePhaseAmps: Record<Phase, number>
    ): { devices: RackDeviceInstance[]; bestAmps: Record<Phase, number> } => {
      let bestDevices = currentDevices;
      let bestAmps = basePhaseAmps;
      let bestScore = Infinity;

      for (const perm of PHASE_PERMUTATIONS) {
        const candidate = permuteRackPduPhases(currentDevices, pduSpec, side, perm);
        if (!candidate) continue;

        // Compute resulting phase amps under this permutation
        const permAmps: Record<Phase, number> = { L1: 0, L2: 0, L3: 0 };
        for (const ph of PHASES) {
          permAmps[perm[ph]] += basePhaseAmps[ph];
        }

        const totalAmps: Record<Phase, number> = {
          L1: running.L1 + permAmps.L1,
          L2: running.L2 + permAmps.L2,
          L3: running.L3 + permAmps.L3,
        };
        const unbal = computePhaseCurrentUnbalance(
          totalAmps.L1,
          totalAmps.L2,
          totalAmps.L3
        ).unbalancePct;
        const spread =
          Math.max(totalAmps.L1, totalAmps.L2, totalAmps.L3) -
          Math.min(totalAmps.L1, totalAmps.L2, totalAmps.L3);
        const score = unbal * 10 + spread;

        if (score < bestScore - 1e-6) {
          bestScore = score;
          bestDevices = candidate;
          bestAmps = permAmps;
        }
      }

      return { devices: bestDevices, bestAmps };
    };

    const resA = pickBestSide(
      rack.devices,
      'A',
      pduASpec,
      runningA,
      baseEval.pduA.phaseAmps
    );
    const resB = pickBestSide(
      resA.devices,
      'B',
      pduBSpec,
      runningB,
      baseEval.pduB.phaseAmps
    );

    for (const ph of PHASES) {
      runningA[ph] += resA.bestAmps[ph];
      runningB[ph] += resB.bestAmps[ph];
    }

    return {
      ...rack,
      devices: resB.devices,
    };
  });

  const afterRowEval = evaluateRow(optimizedRacks, busway);
  const solveTimeMs = Math.max(0.1, performance.now() - t0);

  return {
    racks: optimizedRacks,
    beforeRowEval,
    afterRowEval,
    racksBalanced,
    cordsMoved: totalCordsMoved,
    solveTimeMs,
    message: `Row Auto-Balance solved ${optimizedRacks.length} rack(s) in ${solveTimeMs.toFixed(1)} ms — Busway unbalance ${beforeRowEval.rowUnbalancePct.toFixed(1)}% → ${afterRowEval.rowUnbalancePct.toFixed(1)}% (${afterRowEval.totalTrippedBranches} tripped).`,
  };
}

/**
 * One-Key Auto-Patch (Hotkey `O`):
 * Routes a single selected chassis's PSU cords to the nearest compatible, phase-balanced,
 * unoccupied sockets on PDU A and PDU B (and PDU C if 3-Feed N+1), respecting physical
 * U-height proximity and NEC 80% / 2N 40% ceilings.
 */
export function autoPatchDevice(
  devices: RackDeviceInstance[],
  instanceId: string,
  config: SimulationConfig
): AutoPatchResult {
  const target = devices.find((d) => d.instanceId === instanceId);
  if (!target) {
    return { devices, patchedCords: 0, message: 'No server selected to auto-patch.' };
  }

  const spec = getDeviceSpec(target.catalogId);
  const otherDevices = devices.filter((d) => d.instanceId !== instanceId);
  const otherEval = evaluateRack(otherDevices, {
    ...config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });

  const occupied = new Set<string>();
  for (const d of otherDevices) {
    for (const c of d.feedA) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
    for (const c of d.feedB) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
    if (d.feedC) {
      for (const c of d.feedC) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
    }
  }

  // Normalized vertical position of chassis (0 = top U42, 1 = bottom U1) for nearest-socket scoring
  const centerU = target.uStart + (spec.uHeight - 1) / 2;
  const targetNormY = Math.max(0, Math.min(1, (42 - centerU) / 41));

  const patchFeedSide = (side: PduSide, count: number): OutletAssignment[] => {
    const pduId =
      side === 'A'
        ? config.pduAModelId
        : side === 'C'
        ? config.pduCModelId ?? config.pduBModelId
        : config.pduBModelId;
    const pduSpec = getPduSpec(pduId);
    const pduEval =
      side === 'A'
        ? otherEval.pduA
        : side === 'C' && otherEval.pduC
        ? otherEval.pduC
        : otherEval.pduB;

    const phaseLoad: Record<Phase, number> = {
      L1: pduEval.phaseAmps.L1,
      L2: pduEval.phaseAmps.L2,
      L3: pduEval.phaseAmps.L3,
    };
    const branchLoad = new Map<string, number>(
      pduEval.branches.map((b) => [b.branchId, b.totalAmps])
    );

    const nominalW =
      target.customWatts ??
      (target.loadMode === 'max' ? spec.maxWatts : spec.typicalWatts);
    const estCordAmps = nominalW / Math.max(1, spec.psuCount) / (230 * spec.powerFactor);
    const usedBranchesThisDevice = new Set<string>();
    const assignments: OutletAssignment[] = [];

    for (let cordIdx = 0; cordIdx < count; cordIdx++) {
      let bestChoice: { branchId: string; outletIndex: number; phase: Phase; score: number } | null =
        null;

      const totalBranches = Math.max(1, pduSpec.branches.length);
      pduSpec.branches.forEach((br, brIdx) => {
        const { effectiveTripAmps, twoNCeilingAmps } = computeEffectiveTripAmps(
          br.ratedAmps,
          pduSpec.breakerTech,
          config.ambientTempC
        );
        const curBranchAmps = branchLoad.get(br.id) ?? 0;
        const projBranchAmps = curBranchAmps + estCordAmps;
        const branchNormY = totalBranches > 1 ? brIdx / (totalBranches - 1) : 0.5;
        const verticalDist = Math.abs(branchNormY - targetNormY);

        for (let oi = 0; oi < br.outletTypes.length; oi++) {
          const key = `${side}:${br.id}:${oi}`;
          if (occupied.has(key)) continue;
          const socketType = br.outletTypes[oi];
          if (!isPlugCompatible(spec.plug, socketType)) continue;

          // Score lower is better:
          // 1. Strongly avoid exceeding 2N 40% ceiling and 80% effective trip limit
          // 2. Balance phase load across L1/L2/L3
          // 3. Spread multiple cords of same device across distinct branches
          // 4. Prefer physically closest branch to server U-slot
          // 5. Prefer exact socket match (preserve hybrid H+ sockets for C21)
          const tripPenalty = projBranchAmps > effectiveTripAmps ? 1000 : 0;
          const ceilingPenalty = projBranchAmps > twoNCeilingAmps ? 120 : 0;
          const sameBranchPenalty = usedBranchesThisDevice.has(br.id) ? 45 : 0;
          const phaseScore = phaseLoad[br.phase] * 3.5 + curBranchAmps * 2.0;
          const proximityScore = verticalDist * 8.0;
          const exactSocketBonus =
            spec.plug === 'C13' && socketType === 'C13'
              ? -2
              : spec.plug === 'C19' && socketType === 'C19'
              ? -2
              : 0;

          const score =
            tripPenalty +
            ceilingPenalty +
            sameBranchPenalty +
            phaseScore +
            proximityScore +
            exactSocketBonus;

          if (!bestChoice || score < bestChoice.score) {
            bestChoice = {
              branchId: br.id,
              outletIndex: oi,
              phase: br.phase,
              score,
            };
          }
        }
      });

      if (bestChoice) {
        const picked = bestChoice as {
          branchId: string;
          outletIndex: number;
          phase: Phase;
          score: number;
        };
        occupied.add(`${side}:${picked.branchId}:${picked.outletIndex}`);
        phaseLoad[picked.phase] += estCordAmps;
        branchLoad.set(picked.branchId, (branchLoad.get(picked.branchId) ?? 0) + estCordAmps);
        usedBranchesThisDevice.add(picked.branchId);
        assignments.push({
          pduSide: side,
          branchId: picked.branchId,
          outletIndex: picked.outletIndex,
        });
      } else {
        // Fallback to first compatible outlet if cabinet is completely full
        const fbBranch = pduSpec.branches[cordIdx % pduSpec.branches.length];
        assignments.push({
          pduSide: side,
          branchId: fbBranch.id,
          outletIndex: 0,
        });
      }
    }

    return assignments;
  };

  const uses3Feed = config.topologyMode === '3-feed-N+1' && spec.psuCount >= 6;
  const cordsPerFeed = uses3Feed ? 2 : spec.psusPerFeed;
  const nextFeedA = patchFeedSide('A', cordsPerFeed);
  const nextFeedB = patchFeedSide('B', cordsPerFeed);
  const nextFeedC = uses3Feed ? patchFeedSide('C', cordsPerFeed) : undefined;

  const nextDevices = devices.map((d) =>
    d.instanceId === instanceId
      ? {
          ...d,
          feedA: nextFeedA,
          feedB: nextFeedB,
          feedC: nextFeedC,
        }
      : d
  );

  const patchedCords = nextFeedA.length + nextFeedB.length + (nextFeedC?.length ?? 0);
  return {
    devices: nextDevices,
    patchedCords,
    message: `Auto-patched ${target.label}: routed ${patchedCords} ${spec.plug} cord(s) to nearest phase-balanced sockets.`,
  };
}

/**
 * Helper to create a clean multi-rack seed row (4 distinct racks across 2 pods)
 * while keeping Rack 1 identical to the primary 42U AI Rack Demo preset.
 */
export function createInitialRowRacks(firstRack?: {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}): RackRecord[] {
  const baseConfig: SimulationConfig = firstRack?.config ?? {
    ...DEMO_UNBALANCED_PRESET.config,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };
  const baseDevices: RackDeviceInstance[] = firstRack?.devices ?? DEMO_UNBALANCED_PRESET.devices;

  const rack1: RackRecord = {
    id: 'rack-01',
    name: 'R01 · AI Compute',
    role: 'AI Compute',
    location: 'Row A · Pod 1',
    config: {
      ...baseConfig,
      trippedBranchOverrides: [...(baseConfig.trippedBranchOverrides ?? [])],
    },
    devices: baseDevices.map((d) => ({
      ...d,
      feedA: d.feedA.map((c) => ({ ...c })),
      feedB: d.feedB.map((c) => ({ ...c })),
      feedC: d.feedC ? d.feedC.map((c) => ({ ...c })) : undefined,
    })),
  };

  // Rack 2: Balanced AI Compute sibling in Row A · Pod 1
  const balancedAiConfig: SimulationConfig = {
    ...DEMO_UNBALANCED_PRESET.config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };
  const balancedAiRes = autoBalance(
    DEMO_UNBALANCED_PRESET.devices.map((d) => ({
      ...d,
      instanceId: `r2-${d.instanceId}`,
      feedA: d.feedA.map((c) => ({ ...c })),
      feedB: d.feedB.map((c) => ({ ...c })),
    })),
    balancedAiConfig
  );
  const rack2: RackRecord = {
    id: 'rack-02',
    name: 'R02 · AI Compute',
    role: 'AI Compute',
    location: 'Row A · Pod 1',
    config: balancedAiConfig,
    devices: balancedAiRes.devices,
  };

  // Rack 3: Storage Pod (PowerScale F710 array + ToR switch)
  const storageRawDevices: RackDeviceInstance[] = [
    {
      instanceId: 'r3-sw-01',
      catalogId: 'nv-sn5600',
      label: 'SN5600 Storage ToR',
      uStart: 40,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.14,
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
    ...[1, 2, 3, 4, 5, 6].map((idx) => ({
      instanceId: `r3-f710-0${idx}`,
      catalogId: 'dell-f710',
      label: `PowerScale F710 #${idx}`,
      uStart: 2 + (idx - 1) * 2,
      loadMode: 'max' as const,
      thirdHarmonicRatio: 0.18,
      feedA: [{ pduSide: 'A' as const, branchId: `B${((idx - 1) % 6) + 1}`, outletIndex: 1 }],
      feedB: [{ pduSide: 'B' as const, branchId: `B${((idx - 1) % 6) + 1}`, outletIndex: 1 }],
    })),
  ];
  const storageConfig: SimulationConfig = {
    ...DEMO_UNBALANCED_PRESET.config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };
  const storageBalanced = autoBalance(storageRawDevices, storageConfig);
  const rack3: RackRecord = {
    id: 'rack-03',
    name: 'R03 · Storage Array',
    role: 'Storage',
    location: 'Row A · Pod 2',
    config: storageConfig,
    devices: storageBalanced.devices,
  };

  // Rack 4: Network Spine/Leaf Fabric
  const netRawDevices: RackDeviceInstance[] = [
    {
      instanceId: 'r4-ib-01',
      catalogId: 'nv-qm9700',
      label: 'QM9700 IB Spine #1',
      uStart: 38,
      loadMode: 'max',
      thirdHarmonicRatio: 0.15,
      feedA: [{ pduSide: 'A', branchId: 'B1', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
    {
      instanceId: 'r4-ib-02',
      catalogId: 'nv-qm9700',
      label: 'QM9700 IB Spine #2',
      uStart: 35,
      loadMode: 'max',
      thirdHarmonicRatio: 0.15,
      feedA: [{ pduSide: 'A', branchId: 'B2', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 0 }],
    },
    {
      instanceId: 'r4-eth-01',
      catalogId: 'nv-sn5600',
      label: 'SN5600 Eth Spine #1',
      uStart: 30,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.14,
      feedA: [{ pduSide: 'A', branchId: 'B3', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B3', outletIndex: 0 }],
    },
    {
      instanceId: 'r4-eth-02',
      catalogId: 'nv-sn5600',
      label: 'SN5600 Eth Spine #2',
      uStart: 27,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.14,
      feedA: [{ pduSide: 'A', branchId: 'B4', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B4', outletIndex: 0 }],
    },
  ];
  const netConfig: SimulationConfig = {
    ...DEMO_UNBALANCED_PRESET.config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };
  const netBalanced = autoBalance(netRawDevices, netConfig);
  const rack4: RackRecord = {
    id: 'rack-04',
    name: 'R04 · Fabric Core',
    role: 'Network',
    location: 'Row A · Pod 2',
    config: netConfig,
    devices: netBalanced.devices,
  };

  return [rack1, rack2, rack3, rack4];
}

export function createTemplateRack(options: {
  index: number;
  name?: string;
  role?: RackRole;
  location?: string;
  presetId?: string;
  defaultVoltageStandard?: SimulationConfig['voltageStandard'];
  defaultAmbientTempC?: number;
}): RackRecord {
  const role: RackRole = options.role ?? 'AI Compute';
  const podNum = Math.floor((options.index - 1) / 4) + 1;
  const rowChar = String.fromCharCode(65 + Math.floor((options.index - 1) / 12));
  const padded = String(options.index).padStart(2, '0');
  const id = `rack-${padded}-${Date.now().toString(36).slice(-4)}`;
  const preset =
    DEMO_PRESETS.find((p) => p.id === options.presetId) ?? DEMO_UNBALANCED_PRESET;

  const cfg: SimulationConfig = {
    ...preset.config,
    voltageStandard: options.defaultVoltageStandard ?? preset.config.voltageStandard,
    ambientTempC: options.defaultAmbientTempC ?? preset.config.ambientTempC,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };

  let rawDevices: RackDeviceInstance[];
  if (role === 'Storage') {
    rawDevices = [1, 2, 3, 4].map((i) => ({
      instanceId: `${id}-f710-${i}`,
      catalogId: 'dell-f710',
      label: `PowerScale F710 #${i}`,
      uStart: 2 + (i - 1) * 2,
      loadMode: 'max' as const,
      thirdHarmonicRatio: 0.18,
      feedA: [{ pduSide: 'A' as const, branchId: `B${i}`, outletIndex: 0 }],
      feedB: [{ pduSide: 'B' as const, branchId: `B${i}`, outletIndex: 0 }],
    }));
  } else if (role === 'Network') {
    rawDevices = [1, 2].map((i) => ({
      instanceId: `${id}-qm-${i}`,
      catalogId: 'nv-qm9700',
      label: `QM9700 Switch #${i}`,
      uStart: 36 + (i - 1) * 2,
      loadMode: 'typical' as const,
      thirdHarmonicRatio: 0.14,
      feedA: [{ pduSide: 'A' as const, branchId: `B${i}`, outletIndex: 0 }],
      feedB: [{ pduSide: 'B' as const, branchId: `B${i}`, outletIndex: 0 }],
    }));
  } else {
    rawDevices = preset.devices.map((d) => ({
      ...d,
      instanceId: `${id}-${d.instanceId}`,
      feedA: d.feedA.map((c) => ({ ...c })),
      feedB: d.feedB.map((c) => ({ ...c })),
      feedC: d.feedC ? d.feedC.map((c) => ({ ...c })) : undefined,
    }));
  }

  const balanced = autoBalance(rawDevices, cfg);
  return {
    id,
    name: options.name?.trim() || `R${padded} · ${role}`,
    role,
    location: options.location?.trim() || `Row ${rowChar} · Pod ${podNum}`,
    config: cfg,
    devices: balanced.solved ? balanced.devices : rawDevices,
  };
}
