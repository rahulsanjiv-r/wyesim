import { RackEvaluation } from '../types/power';

export interface RootCauseAction {
  id: 'auto-balance' | 'switch-3feed' | 'restore-normal' | 'cool-aisle';
  label: string;
}

export interface RootCauseReport {
  severity: 'critical' | 'warning';
  headline: string;
  explanation: string;
  evidence: string[];
  recommendedAction?: RootCauseAction;
}

/**
 * Translates deterministic powerEngine.ts telemetry into plain English
 * readable by a non-engineer in under 5 seconds.
 */
export function buildRootCauseReport(
  evaluation: RackEvaluation
): RootCauseReport | null {
  const trippedA = evaluation.pduA.branches.filter((b) => b.tripped);
  const trippedB = evaluation.pduB.branches.filter((b) => b.tripped);
  const trippedC = evaluation.pduC?.branches.filter((b) => b.tripped) ?? [];
  const allTripped = [...trippedA, ...trippedB, ...trippedC];

  const hardShutdownDevs = evaluation.devices.filter(
    (d) => d.status === 'HARD_SHUTDOWN'
  );
  const throttledDevs = evaluation.devices.filter((d) => d.status === 'THROTTLED');
  const mismatchedDevs = evaluation.devices.filter((d) => d.hasPlugMismatch);
  const collidedDevs = evaluation.devices.filter((d) => d.hasOutletCollision);

  const offlineFeeds = [
    !evaluation.feedAOnline ? 'Feed A' : null,
    !evaluation.feedBOnline ? 'Feed B' : null,
    evaluation.topologyMode === '3-feed-N+1' && !evaluation.feedCOnline ? 'Feed C' : null,
  ].filter(Boolean) as string[];

  const feedOutageText =
    offlineFeeds.length >= 2
      ? `${offlineFeeds.join(' and ')} are offline`
      : offlineFeeds.length === 1
      ? `${offlineFeeds[0]} loss`
      : evaluation.manualTrippedBranches.length > 0
      ? `Manual trip on ${evaluation.manualTrippedBranches.join(', ')}`
      : null;

  // Case 1: Branch breaker trips (cascading overload or thermal derating)
  if (allTripped.length > 0) {
    const worst = [...allTripped].sort(
      (a, b) => b.totalAmps - b.effectiveTripAmps - (a.totalAmps - a.effectiveTripAmps)
    )[0];
    const survivingSide = worst.pduSide;
    const culpritDevices = Array.from(
      new Set(worst.cords.map((c) => c.deviceLabel))
    ).slice(0, 3);
    const thermalNote =
      worst.deratingFactor < 0.999
        ? ` At ${evaluation.ambientTempC}°C, thermal-magnetic derating shrunk this breaker's limit from ${worst.continuousLimitAmps.toFixed(1)}A down to ${worst.effectiveTripAmps.toFixed(1)}A.`
        : '';

    const shutdownNote =
      hardShutdownDevs.length > 0
        ? ` Meanwhile, ${hardShutdownDevs.map((d) => d.label).join(', ')} dropped below minimum PSU redundancy and went offline.`
        : '';

    const cascadeNote =
      evaluation.cascadeWaves.length > 1
        ? ` Cascade propagated across ${evaluation.cascadeWaves.length} waves (${evaluation.cascadeWaves
            .map((w) => `W${w.wave}: ${w.trippedBranches.join(', ')}`)
            .join(' → ')}).`
        : '';

    const explanation = worst.manuallyTripped
      ? `Branch ${worst.branchId} on PDU ${survivingSide} was manually opened, removing power from ${culpritDevices.join(', ') || 'its connected cords'} and shifting load onto surviving feeds.${cascadeNote}${shutdownNote}`
      : `${feedOutageText ? `${feedOutageText} shifted` : 'Current patching concentrated'} ${culpritDevices.join(' and ')} onto PDU ${survivingSide} ${worst.branchId} (${worst.phase}), spiking it to ${worst.totalAmps.toFixed(1)}A—above its ${worst.effectiveTripAmps.toFixed(1)}A safe continuous limit.${thermalNote} The breaker tripped to prevent overheating.${cascadeNote}${shutdownNote}`;

    const evidence: string[] = [
      `PDU ${survivingSide} ${worst.branchId}: ${worst.totalAmps.toFixed(1)}A / ${worst.effectiveTripAmps.toFixed(1)}A limit`,
    ];
    if (evaluation.cascadeWaves.length > 1) {
      evidence.push(`${evaluation.cascadeWaves.length}-wave cascade`);
    }
    if (hardShutdownDevs.length > 0) {
      evidence.push(`${hardShutdownDevs.length} offline`);
    }
    if (throttledDevs.length > 0) {
      evidence.push(`${throttledDevs.length} GPU throttled`);
    }
    if (
      evaluation.pduB.neutralWarning ||
      evaluation.pduA.neutralWarning ||
      evaluation.pduC?.neutralWarning
    ) {
      const peakN = Math.max(
        evaluation.pduA.totalNeutralAmps,
        evaluation.pduB.totalNeutralAmps,
        evaluation.pduC?.totalNeutralAmps ?? 0
      );
      evidence.push(`Neutral I_N ${peakN.toFixed(1)}A`);
    }

    return {
      severity: 'critical',
      headline: worst.manuallyTripped
        ? `Breaker ${worst.branchId} Opened on PDU ${survivingSide}`
        : evaluation.cascadeWaves.length > 1
        ? `${evaluation.cascadeWaves.length}-Wave Cascading Trip (${evaluation.cascadeWaves
            .map((w) => w.trippedBranches.join(', '))
            .join(' → ')})`
        : `Cascading Trip on PDU ${survivingSide} ${worst.branchId} (${worst.phase})`,
      explanation,
      evidence,
      recommendedAction: worst.manuallyTripped
        ? { id: 'restore-normal', label: 'Close Breaker & Restore A+B' }
        : { id: 'auto-balance', label: 'Run CSP Auto-Balance' },
    };
  }

  // Case 2: Hard shutdown without branch trip (e.g. DGX H100 3+3 on N-1)
  if (hardShutdownDevs.length > 0) {
    const names = hardShutdownDevs.map((d) => d.label).join(', ');
    const minPsus = hardShutdownDevs[0].spec.minPsusRequired;
    const energized = hardShutdownDevs[0].energizedPsus;
    const isFeedOutage = offlineFeeds.length > 0;

    return {
      severity: 'critical',
      headline: `${names} shut down. ${energized} of ${minPsus} required PSUs energized.`,
      explanation: `${feedOutageText ?? 'Feed outage'} left ${names} below its ${minPsus}-PSU minimum requirement. Standard 2N (3+3) wiring cannot sustain this chassis through a full feed failure—switch to 3-Feed N+1 (2+2+2) so 4 PSUs stay live across surviving PDUs.`,
      evidence: [
        `${energized}/${minPsus} min PSUs energized`,
        `Topology: ${evaluation.topologyMode}`,
        `${evaluation.trippedBranchCount} tripped branches`,
      ],
      recommendedAction:
        isFeedOutage && evaluation.topologyMode === '2N'
          ? { id: 'switch-3feed', label: 'Switch to 3-Feed N+1 (2+2+2)' }
          : { id: 'restore-normal', label: 'Restore Normal Feeds' },
    };
  }

  // Case 3: Physical plug mismatch or double-plugged socket collision
  if (mismatchedDevs.length > 0 || collidedDevs.length > 0) {
    const parts: string[] = [];
    if (mismatchedDevs.length > 0) {
      parts.push(
        `${mismatchedDevs.map((d) => `${d.label} (${d.spec.plug})`).join(', ')} is patched into an incompatible PDU receptacle.`
      );
    }
    if (collidedDevs.length > 0) {
      parts.push(
        `${evaluation.outletCollisionCount} physical socket(s) have multiple cords assigned to the same outlet.`
      );
    }
    return {
      severity: 'critical',
      headline:
        mismatchedDevs.length > 0
          ? 'Physical Plug-to-Socket Mismatch Detected'
          : 'Double-Plugged Outlet Collision Detected',
      explanation: `${parts.join(' ')} Drag the red cord to a compatible open receptacle or run Auto-Balance to resolve automatically.`,
      evidence: [
        ...(evaluation.plugMismatchCount > 0
          ? [`${evaluation.plugMismatchCount} plug mismatch(es)`]
          : []),
        ...(evaluation.outletCollisionCount > 0
          ? [`${evaluation.outletCollisionCount} outlet collision(s)`]
          : []),
      ],
      recommendedAction: { id: 'auto-balance', label: 'Run CSP Auto-Balance' },
    };
  }

  // Case 4: Wye neutral thermal warning or GPU throttling or critical phase unbalance
  if (evaluation.pduA.neutralWarning || evaluation.pduB.neutralWarning) {
    const pdu = evaluation.pduB.neutralWarning ? evaluation.pduB : evaluation.pduA;
    return {
      severity: 'warning',
      headline: `Wye Neutral Thermal Risk on PDU ${pdu.side}`,
      explanation: `Neutral return current on PDU ${pdu.side} reached ${pdu.totalNeutralAmps.toFixed(1)}A (${pdu.neutralPct.toFixed(0)}% of ${pdu.spec.neutralRatedAmps}A rating), driven by ${pdu.fundamentalNeutralAmps.toFixed(1)}A phase unbalance plus ${pdu.triplenHarmonicNeutralAmps.toFixed(1)}A additive 3rd harmonics.`,
      evidence: [
        `I_N ${pdu.totalNeutralAmps.toFixed(1)}A`,
        `I_F ${pdu.fundamentalNeutralAmps.toFixed(1)}A`,
        `I_3N ${pdu.triplenHarmonicNeutralAmps.toFixed(1)}A`,
      ],
      recommendedAction: { id: 'auto-balance', label: 'Run CSP Auto-Balance' },
    };
  }

  if (throttledDevs.length > 0) {
    return {
      severity: 'warning',
      headline: `GPU Power Brake Engaged (${throttledDevs.map((d) => d.label).join(', ')})`,
      explanation: `${feedOutageText ?? 'Feed loss'} triggered the hardware GPU Power Brake on ${throttledDevs.map((d) => d.label).join(', ')}, capping power to 35% (~20% compute speed) to keep the server online without blowing the surviving branch breakers.`,
      evidence: [
        `Active load ${(evaluation.totalActiveWatts / 1000).toFixed(1)} kW`,
        `${evaluation.trippedBranchCount} tripped branches`,
      ],
      recommendedAction: { id: 'restore-normal', label: 'Restore Normal A+B' },
    };
  }

  const maxUnbalance = Math.max(
    evaluation.pduA.currentUnbalancePct,
    evaluation.pduB.currentUnbalancePct
  );
  if (maxUnbalance > 20) {
    const pdu =
      evaluation.pduB.currentUnbalancePct >= evaluation.pduA.currentUnbalancePct
        ? evaluation.pduB
        : evaluation.pduA;
    return {
      severity: 'warning',
      headline: `Severe Phase Unbalance on PDU ${pdu.side} (${pdu.currentUnbalancePct.toFixed(1)}%)`,
      explanation: `Cords on PDU ${pdu.side} are heavily skewed toward ${pdu.phaseAmps.L1 >= pdu.phaseAmps.L2 && pdu.phaseAmps.L1 >= pdu.phaseAmps.L3 ? 'L1' : pdu.phaseAmps.L2 >= pdu.phaseAmps.L3 ? 'L2' : 'L3'}. Even though total kVA looks moderate, a single feed failure will overload the hottest branch breaker.`,
      evidence: [
        `L1 ${pdu.phaseAmps.L1.toFixed(1)}A · L2 ${pdu.phaseAmps.L2.toFixed(1)}A · L3 ${pdu.phaseAmps.L3.toFixed(1)}A`,
        `Limit >20% critical`,
      ],
      recommendedAction: { id: 'auto-balance', label: 'Run CSP Auto-Balance' },
    };
  }

  return null;
}
