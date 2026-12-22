import { SimulationConfig } from '../../types/power';
import { getDeviceSpec } from '../../engine/powerEngine';
import { autoBalance } from '../../engine/autoBalancer';
import {
  LiveTelemetryStreamHandle,
  liveWebSocketTelemetryAdapter,
} from '../../engine/telemetryAdapter';
import { instantiateBomDevices } from '../../utils/bomParser';
import {
  decodeRackStateFromSearch,
  encodeRackStateCompressedSync,
  hasCompressedStateInSearch,
} from '../../utils/urlState';
import { normalizeLoadedPayload, pushHistory } from '../rackHelpers';
import { InteroperabilitySlice, SliceCreator, syncActiveRackState } from './types';

let activeStreamHandle: LiveTelemetryStreamHandle | null = null;

export function createInteroperabilitySlice(): SliceCreator<InteroperabilitySlice> {
  return (set, get) => ({
    liveStreamStatus: 'disconnected',
    liveStreamUrl: '',
    liveStreamDetail: null,
    liveStreamLastFrameAt: null,

    hydrateFromUrlAsync: async () => {
      if (typeof window === 'undefined') return;
      if (!hasCompressedStateInSearch(window.location.search)) return;
      const decoded = decodeRackStateFromSearch(window.location.search);
      if (!decoded) return;
      const normalized = normalizeLoadedPayload(decoded);
      const state = get();
      set({
        ...syncActiveRackState(state, normalized.devices, normalized.config),
        customSpecs: normalized.customSpecs,
        ftueDismissed: true,
        statusBanner: {
          tone: 'info',
          text: `Loaded fflate-compressed rack from URL (${normalized.devices.length} devices).`,
        },
      });
    },

    shareCurrentRackUrl: async () => {
      const state = get();
      const encoded = encodeRackStateCompressedSync({
        v: 1,
        config: state.config,
        devices: state.devices,
        customSpecs: state.customSpecs.length > 0 ? state.customSpecs : undefined,
      });

      const url = new URL(window.location.href);
      url.searchParams.set('state', encoded);
      const nextUrl = url.toString();

      try {
        window.history.replaceState(null, '', nextUrl);
      } catch {
        // ignore history errors inside restricted iframes
      }

      let copied = false;
      try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          await navigator.clipboard.writeText(nextUrl);
          copied = true;
        }
      } catch {
        copied = false;
      }

      set({
        statusBanner: {
          tone: 'success',
          text: copied
            ? `Share link copied (${encoded.length} chars, fflate-compressed) and synced to address bar.`
            : `Share link encoded into address bar (${encoded.length} chars, fflate-compressed).`,
        },
      });
      return nextUrl;
    },

    importBomItems: (items, replaceExisting) => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const existing = replaceExisting ? [] : state.devices;
      const newDevices = instantiateBomDevices(
        items,
        replaceExisting ? 1 : state.devices.length + 1,
        state.config.pduAModelId,
        state.config.pduBModelId,
        existing
      );
      const combined = replaceExisting ? newDevices : [...state.devices, ...newDevices];
      const balanced = autoBalance(combined, state.config);
      const finalDevices = balanced.solved ? balanced.devices : combined;
      const synced = syncActiveRackState(state, finalDevices, state.config);
      set({
        ...synced,
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceResult: balanced,
        lastBalanceDiff: null,
        bomModalOpen: false,
        selected: null,
        inspectorOpen: false,
        statusBanner: {
          tone: balanced.solved ? 'success' : 'warning',
          text: balanced.solved
            ? `Imported ${newDevices.length} device(s) and auto-balanced in ${balanced.solveTimeMs.toFixed(1)} ms (0 tripped, 0 collisions).`
            : `Imported ${newDevices.length} device(s) — ${synced.evaluation.outletCollisionCount} collision(s), ${synced.evaluation.plugMismatchCount} plug mismatch(es).`,
        },
      });
    },

    importNetboxRack: (parsed, replaceExisting) => {
      const state = get();
      if (parsed.devices.length === 0) {
        set({
          statusBanner: {
            tone: 'warning',
            text: parsed.warnings[0] ?? 'No matching NetBox rack devices found.',
          },
        });
        return;
      }

      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextConfig: SimulationConfig = {
        ...state.config,
        ...parsed.configPatch,
        trippedBranchOverrides: [],
      };
      const combined = replaceExisting
        ? parsed.devices
        : [...state.devices, ...parsed.devices];
      const balanced = autoBalance(combined, nextConfig);
      const finalDevices = balanced.solved ? balanced.devices : combined;
      const synced = syncActiveRackState(state, finalDevices, nextConfig);

      set({
        ...synced,
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceResult: balanced,
        lastBalanceDiff: null,
        bomModalOpen: false,
        selected: null,
        inspectorOpen: false,
        statusBanner: {
          tone: balanced.solved ? 'success' : 'warning',
          text: `Imported NetBox rack "${parsed.rackName}" (${parsed.matchedCount} device(s)${
            parsed.skippedDevices.length > 0
              ? `, ${parsed.skippedDevices.length} unmapped skipped`
              : ''
          }).`,
        },
      });
    },

    applyTelemetrySnapshot: (snapshot, keepModalOpen = false) => {
      const state = get();
      const nextPast = keepModalOpen
        ? state.past
        : pushHistory(state.past, state.config, state.devices);
      const nextConfig: SimulationConfig = {
        ...state.config,
        ambientTempC: snapshot.ambientTempC ?? state.config.ambientTempC,
        voltageStandard: snapshot.voltageStandard ?? state.config.voltageStandard,
        nemaVoltageUnbalancePct:
          snapshot.nemaVoltageUnbalancePct ?? state.config.nemaVoltageUnbalancePct,
        thirdHarmonicOverride:
          snapshot.thirdHarmonicOverride !== undefined
            ? snapshot.thirdHarmonicOverride
            : state.config.thirdHarmonicOverride,
      };

      let matchedCount = 0;
      const nextDevices = state.devices.map((dev) => {
        const spec = getDeviceSpec(dev.catalogId);
        const devHaystack = `${dev.label} ${spec.model} ${dev.catalogId}`.toLowerCase();
        const hit = snapshot.deviceReadings.find((r) =>
          devHaystack.includes(r.matchQuery.toLowerCase())
        );
        if (!hit) return dev;
        matchedCount++;
        return {
          ...dev,
          customWatts: hit.watts,
          thirdHarmonicRatio:
            hit.thirdHarmonicRatio !== undefined
              ? hit.thirdHarmonicRatio
              : dev.thirdHarmonicRatio,
        };
      });

      const synced = syncActiveRackState(state, nextDevices, nextConfig);
      set({
        ...synced,
        past: nextPast,
        future: keepModalOpen ? state.future : [],
        canUndo: nextPast.length > 0,
        canRedo: keepModalOpen ? state.canRedo : false,
        lastBalanceDiff: null,
        bomModalOpen: keepModalOpen ? state.bomModalOpen : false,
        liveStreamLastFrameAt: snapshot.capturedAt ?? state.liveStreamLastFrameAt,
        statusBanner: {
          tone:
            synced.evaluation.trippedBranchCount > 0 || synced.evaluation.hardShutdownCount > 0
              ? 'error'
              : 'success',
          text: `Applied ${snapshot.sourceLabel}: ${matchedCount} device(s) updated${
            snapshot.ambientTempC !== undefined ? ` · Hot aisle ${snapshot.ambientTempC}°C` : ''
          }.`,
        },
      });
    },

    connectTelemetryStream: (wsUrl) => {
      if (activeStreamHandle) {
        activeStreamHandle.disconnect();
        activeStreamHandle = null;
      }
      set({ liveStreamUrl: wsUrl });
      activeStreamHandle = liveWebSocketTelemetryAdapter.connect(wsUrl, {
        onStatus: (status, detail) => {
          set({
            liveStreamStatus: status,
            liveStreamDetail: detail ?? null,
          });
        },
        onSnapshot: (snapshot) => {
          get().applyTelemetrySnapshot(snapshot, true);
        },
      });
    },

    disconnectTelemetryStream: () => {
      if (activeStreamHandle) {
        activeStreamHandle.disconnect();
        activeStreamHandle = null;
      }
      set({
        liveStreamStatus: 'disconnected',
        liveStreamDetail: 'Telemetry stream disconnected.',
      });
    },
  });
}
