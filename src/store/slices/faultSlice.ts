import { RackDeviceInstance, SimulationConfig } from '../../types/power';
import { pushHistory } from '../rackHelpers';
import {
  FaultSlice,
  FtueStep,
  recomputeRack,
  SliceCreator,
  StatusBanner,
  syncActiveRackState,
} from './types';

export function createFaultSlice(initial: {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}): SliceCreator<FaultSlice> {
  return (set, get) => ({
    config: initial.config,
    evaluation: recomputeRack(initial.devices, initial.config),

    setFaultScenario: (scenario) => {
      const state = get();
      const feedAOnline = scenario !== 'feed-a-loss';
      const feedBOnline = scenario !== 'feed-b-loss';
      const feedCOnline = scenario !== 'feed-c-loss';
      const nextConfig: SimulationConfig = {
        ...state.config,
        feedAOnline,
        feedBOnline,
        feedCOnline,
      };
      const synced = syncActiveRackState(state, state.devices, nextConfig);
      const nextEval = synced.evaluation;
      const nextFtue: FtueStep =
        scenario !== 'normal' && (state.ftueStep === 1 || state.ftueStep === 2)
          ? 3
          : state.ftueStep;

      let banner: StatusBanner;
      if (scenario === 'normal') {
        banner = {
          tone: 'info',
          text:
            (nextConfig.topologyMode ?? '2N') === '3-feed-N+1'
              ? 'All utility feeds energized — 3-Feed N+1 (A+B+C) active.'
              : 'All utility feeds energized — 2N (A+B) active.',
        };
      } else {
        const lostLabel =
          scenario === 'feed-a-loss'
            ? 'Feed A'
            : scenario === 'feed-b-loss'
            ? 'Feed B'
            : 'Feed C';
        banner =
          nextEval.trippedBranchCount > 0 || nextEval.hardShutdownCount > 0
            ? {
                tone: 'error',
                text: `${lostLabel} de-energized — ${nextEval.trippedBranchCount} branch breaker(s) tripped, ${nextEval.hardShutdownCount} chassis offline.`,
              }
            : {
                tone: 'warning',
                text: `${lostLabel} de-energized — surviving feed(s) sustaining rack with 0 tripped branches.`,
              };
      }

      set({
        ...synced,
        ftueStep: nextFtue,
        statusBanner: banner,
      });
    },

    toggleFeedA: () => {
      const state = get();
      get().setFaultScenario(state.config.feedAOnline ? 'feed-a-loss' : 'normal');
    },

    toggleFeedB: () => {
      const state = get();
      const feedBOnline = state.config.feedBOnline ?? true;
      get().setFaultScenario(feedBOnline ? 'feed-b-loss' : 'normal');
    },

    setFeedAOnline: (online) => {
      get().setFaultScenario(online ? 'normal' : 'feed-a-loss');
    },

    toggleManualBranchTrip: (side, branchId) => {
      const state = get();
      const key = `${side}:${branchId}`;
      const existing = new Set(state.config.trippedBranchOverrides ?? []);
      if (existing.has(key)) existing.delete(key);
      else existing.add(key);
      const nextOverrides = Array.from(existing);
      const nextConfig: SimulationConfig = {
        ...state.config,
        trippedBranchOverrides: nextOverrides,
      };
      const synced = syncActiveRackState(state, state.devices, nextConfig);
      set({
        ...synced,
        ftueStep:
          nextOverrides.length > 0 && (state.ftueStep === 1 || state.ftueStep === 2)
            ? 3
            : state.ftueStep,
        statusBanner:
          nextOverrides.length > 0
            ? {
                tone: 'error',
                text: `Branch breaker open: ${nextOverrides.join(', ')}.`,
              }
            : {
                tone: 'info',
                text: 'All manual branch breaker overrides closed.',
              },
      });
    },

    clearManualBranchTrips: () => {
      const state = get();
      const nextConfig: SimulationConfig = {
        ...state.config,
        trippedBranchOverrides: [],
      };
      set({
        ...syncActiveRackState(state, state.devices, nextConfig),
        statusBanner: { tone: 'info', text: 'Closed all manual branch breaker overrides.' },
      });
    },

    setTopologyMode: (topologyMode) => {
      const state = get();
      const nextConfig: SimulationConfig = {
        ...state.config,
        topologyMode,
        feedCOnline: topologyMode === '3-feed-N+1' ? (state.config.feedCOnline ?? true) : true,
      };
      const synced = syncActiveRackState(state, state.devices, nextConfig);
      set({
        ...synced,
        selected:
          topologyMode === '2N' && state.selected?.kind === 'pdu' && state.selected.side === 'C'
            ? null
            : state.selected,
        ftueStep:
          topologyMode === '3-feed-N+1' &&
          state.ftueStep === 3 &&
          synced.evaluation.trippedBranchCount === 0 &&
          synced.evaluation.hardShutdownCount === 0
            ? 'done'
            : state.ftueStep,
        statusBanner: {
          tone: 'info',
          text:
            topologyMode === '3-feed-N+1'
              ? '3-Feed N+1 (PDU C active) — 6-PSU servers wired 2+2+2 retain 4 of 6 energized PSUs on single-feed loss.'
              : 'Standard 2N (A+B) topology active — 6-PSU servers lose 3 of 6 PSUs on feed loss.',
        },
      });
    },

    setVoltageStandard: (voltageStandard) => {
      const state = get();
      if (state.config.voltageStandard === voltageStandard) return;
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextConfig = { ...state.config, voltageStandard };
      set({
        ...syncActiveRackState(state, state.devices, nextConfig),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        statusBanner:
          voltageStandard === '208V-DELTA'
            ? {
                tone: 'info',
                text: '208V 3-Phase Delta active — line-to-line phasor sums enabled, no neutral conductor.',
              }
            : {
                tone: 'info',
                text:
                  voltageStandard === '415V-NA'
                    ? '415V 3-Phase Wye (240V L-N) active.'
                    : '400V IEC 3-Phase Wye (230V L-N) active.',
              },
      });
    },

    setAmbientTempC: (ambientTempC) => {
      const clamped = Math.max(20, Math.min(65, ambientTempC));
      const state = get();
      const nextConfig = { ...state.config, ambientTempC: clamped };
      set(syncActiveRackState(state, state.devices, nextConfig));
    },

    setThirdHarmonicOverride: (thirdHarmonicOverride) => {
      const state = get();
      const nextConfig = { ...state.config, thirdHarmonicOverride };
      set(syncActiveRackState(state, state.devices, nextConfig));
    },

    setNemaVoltageUnbalancePct: (nemaVoltageUnbalancePct) => {
      const clamped = Math.max(0, Math.min(5, nemaVoltageUnbalancePct));
      const state = get();
      const nextConfig = { ...state.config, nemaVoltageUnbalancePct: clamped };
      set(syncActiveRackState(state, state.devices, nextConfig));
    },
  });
}
