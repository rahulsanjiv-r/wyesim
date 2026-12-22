import { OutletAssignment, SimulationConfig } from '../../types/power';
import { DEMO_PRESETS, DEMO_UNBALANCED_PRESET } from '../../data/presets';
import { getPduSpec } from '../../engine/powerEngine';
import { autoBalance } from '../../engine/autoBalancer';
import { cloneDevices, pushHistory } from '../rackHelpers';
import { PduSlice, SliceCreator, syncActiveRackState } from './types';

export function createPduSlice(): SliceCreator<PduSlice> {
  return (set, get) => ({
    lastBalanceResult: null,
    lastBalanceDiff: null,

    clearBalanceDiff: () => set({ lastBalanceDiff: null }),

    setPduModel: (side, modelId) => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextConfig =
        side === 'A'
          ? { ...state.config, pduAModelId: modelId }
          : side === 'B'
          ? { ...state.config, pduBModelId: modelId }
          : { ...state.config, pduCModelId: modelId };
      const pduSpec = getPduSpec(modelId);

      const nextDevices = state.devices.map((d) => {
        const clampFeed = (feed: OutletAssignment[]) =>
          feed.map((c) => {
            if (c.pduSide !== side) return c;
            const branch = pduSpec.branches.find((b) => b.id === c.branchId) ?? pduSpec.branches[0];
            return {
              ...c,
              branchId: branch.id,
              outletIndex: Math.min(c.outletIndex, branch.outletCount - 1),
            };
          });
        return {
          ...d,
          feedA: clampFeed(d.feedA),
          feedB: clampFeed(d.feedB),
          feedC: d.feedC ? clampFeed(d.feedC) : undefined,
        };
      });

      set({
        ...syncActiveRackState(state, nextDevices, nextConfig),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
        statusBanner: {
          tone: 'info',
          text: `PDU ${side} switched to ${pduSpec.model} (${pduSpec.phaseLayout}, ${pduSpec.breakerTech}).`,
        },
      });
    },

    loadPreset: (presetId) => {
      const state = get();
      const preset = DEMO_PRESETS.find((p) => p.id === presetId) ?? DEMO_UNBALANCED_PRESET;
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextConfig: SimulationConfig = {
        ...preset.config,
        feedBOnline: true,
        feedCOnline: true,
        topologyMode: '2N',
        trippedBranchOverrides: [],
      };
      const nextDevices = cloneDevices(preset.devices);
      set({
        ...syncActiveRackState(state, nextDevices, nextConfig),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceResult: null,
        lastBalanceDiff: null,
        expandedBundleDevices: [],
        selected: null,
        inspectorOpen: false,
        statusBanner: {
          tone: 'info',
          text: `Loaded preset: ${preset.name}`,
        },
      });
    },

    runAutoBalance: () => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const beforeUnbalancePct = Math.max(
        state.evaluation.pduA.currentUnbalancePct,
        state.evaluation.pduB.currentUnbalancePct,
        state.evaluation.pduC?.currentUnbalancePct ?? 0
      );
      const cleanConfig: SimulationConfig = {
        ...state.config,
        trippedBranchOverrides: [],
      };
      const res = autoBalance(state.devices, cleanConfig);
      const synced = syncActiveRackState(state, res.devices, cleanConfig);
      const nextEval = synced.evaluation;
      const afterUnbalancePct = Math.max(
        nextEval.pduA.currentUnbalancePct,
        nextEval.pduB.currentUnbalancePct,
        nextEval.pduC?.currentUnbalancePct ?? 0
      );

      const movedCordKeys: string[] = [];
      const prevById = new Map(state.devices.map((d) => [d.instanceId, d]));
      for (const dev of res.devices) {
        const prev = prevById.get(dev.instanceId);
        if (!prev) continue;
        dev.feedA.forEach((c, idx) => {
          const old = prev.feedA[idx];
          if (!old || old.branchId !== c.branchId || old.outletIndex !== c.outletIndex) {
            movedCordKeys.push(`${dev.instanceId}:A:${idx}`);
          }
        });
        dev.feedB.forEach((c, idx) => {
          const old = prev.feedB[idx];
          if (!old || old.branchId !== c.branchId || old.outletIndex !== c.outletIndex) {
            movedCordKeys.push(`${dev.instanceId}:B:${idx}`);
          }
        });
      }

      set({
        ...synced,
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceResult: res,
        lastBalanceDiff:
          movedCordKeys.length > 0
            ? {
                movedCordKeys,
                beforeUnbalancePct,
                afterUnbalancePct,
                cordsMoved: movedCordKeys.length,
              }
            : null,
        ftueStep: res.solved ? 'done' : state.ftueStep,
        statusBanner: {
          tone: res.solved ? 'success' : 'warning',
          text: res.message,
        },
      });
    },
  });
}
