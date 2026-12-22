import { OutletAssignment, RackDeviceInstance } from '../../types/power';
import {
  getDeviceSpec,
  getPduSpec,
  registerCustomDeviceSpec,
} from '../../engine/powerEngine';
import { autoPatchDevice } from '../../engine/rowEngine';
import { allocateFreeOutlet } from '../../utils/bomParser';
import { findFreeUStart, pushHistory } from '../rackHelpers';
import { DeviceSlice, SliceCreator, syncActiveRackState } from './types';

export function createDeviceSlice(initial: {
  devices: RackDeviceInstance[];
  customSpecs: DeviceSlice['customSpecs'];
}): SliceCreator<DeviceSlice> {
  return (set, get) => ({
    devices: initial.devices,
    customSpecs: initial.customSpecs,

    setDeviceLoadMode: (instanceId, mode) => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextDevices = state.devices.map((d) =>
        d.instanceId === instanceId ? { ...d, loadMode: mode, customWatts: undefined } : d
      );
      set({
        ...syncActiveRackState(state, nextDevices, state.config),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
      });
    },

    setDeviceThirdHarmonic: (instanceId, ratio) => {
      const state = get();
      const nextDevices = state.devices.map((d) =>
        d.instanceId === instanceId
          ? { ...d, thirdHarmonicRatio: Math.max(0, Math.min(0.6, ratio)) }
          : d
      );
      set(syncActiveRackState(state, nextDevices, state.config));
    },

    reassignCord: (instanceId, feed, cordIndex, assignment) => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextDevices = state.devices.map((d) => {
        if (d.instanceId !== instanceId) return d;
        const list = feed === 'A' ? [...d.feedA] : [...d.feedB];
        list[cordIndex] = assignment;
        return feed === 'A' ? { ...d, feedA: list } : { ...d, feedB: list };
      });
      set({
        ...syncActiveRackState(state, nextDevices, state.config),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
      });
    },

    moveDeviceUStart: (instanceId, targetUStart, detachCables) => {
      const state = get();
      const dev = state.devices.find((d) => d.instanceId === instanceId);
      if (!dev) return { ok: false, reason: 'Device not found' };
      const spec = getDeviceSpec(dev.catalogId);
      const clamped = Math.max(1, Math.min(42 - spec.uHeight + 1, targetUStart));

      for (const other of state.devices) {
        if (other.instanceId === instanceId) continue;
        const otherH = getDeviceSpec(other.catalogId).uHeight;
        const otherEnd = other.uStart + otherH - 1;
        const targetEnd = clamped + spec.uHeight - 1;
        if (clamped <= otherEnd && targetEnd >= other.uStart) {
          return {
            ok: false,
            reason: `U${clamped}–U${targetEnd} overlaps ${other.label} (U${other.uStart}–U${otherEnd})`,
          };
        }
      }

      const shouldDetach = detachCables ?? state.moveMode === 'move';
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextDevices = state.devices.map((d) => {
        if (d.instanceId !== instanceId) return d;
        if (shouldDetach) {
          return {
            ...d,
            uStart: clamped,
            feedA: [],
            feedB: [],
            feedC: undefined,
          };
        }
        return { ...d, uStart: clamped };
      });

      set({
        ...syncActiveRackState(state, nextDevices, state.config),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
        statusBanner: shouldDetach
          ? {
              tone: 'warning',
              text: `Move (M): Moved ${dev.label} to U${clamped} and detached power cords — press O to Auto-Patch.`,
            }
          : {
              tone: 'info',
              text: `Grab (G): Moved ${dev.label} to U${clamped} with cables attached.`,
            },
      });
      return { ok: true };
    },

    autoPatchSelectedDevice: (explicitId) => {
      const state = get();
      const targetId =
        explicitId ?? (state.selected?.kind === 'device' ? state.selected.instanceId : null);
      if (!targetId) {
        set({
          statusBanner: {
            tone: 'info',
            text: 'Select a server chassis first, then press O to Auto-Patch its power cords.',
          },
        });
        return;
      }
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const res = autoPatchDevice(state.devices, targetId, state.config);
      set({
        ...syncActiveRackState(state, res.devices, state.config),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
        statusBanner: {
          tone: 'success',
          text: res.message,
        },
      });
    },

    addDeviceFromCatalog: (catalogId, loadMode = 'typical', preferredUStart) => {
      const state = get();
      const spec = getDeviceSpec(catalogId);
      const freeU = findFreeUStart(state.devices, spec.uHeight, preferredUStart);
      if (freeU === null) {
        set({
          statusBanner: {
            tone: 'error',
            text: `No contiguous ${spec.uHeight}U slot available in this 42U cabinet.`,
          },
        });
        return;
      }

      const nextPast = pushHistory(state.past, state.config, state.devices);
      const pduASpec = getPduSpec(state.config.pduAModelId);
      const pduBSpec = getPduSpec(state.config.pduBModelId);
      const occupied = new Set<string>();
      for (const d of state.devices) {
        for (const c of d.feedA) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
        for (const c of d.feedB) occupied.add(`${c.pduSide}:${c.branchId}:${c.outletIndex}`);
      }

      const idx = state.devices.length + 1;
      const feedA: OutletAssignment[] = [];
      const feedB: OutletAssignment[] = [];
      for (let c = 0; c < spec.psusPerFeed; c++) {
        feedA.push(allocateFreeOutlet(pduASpec, 'A', spec.plug, occupied, idx + c));
        feedB.push(allocateFreeOutlet(pduBSpec, 'B', spec.plug, occupied, idx + c));
      }

      const newDevice: RackDeviceInstance = {
        instanceId: `dev-${catalogId}-${Date.now()}`,
        catalogId,
        label: `${spec.model.replace('PowerEdge ', '').replace('NVIDIA ', '')} #${idx}`,
        uStart: freeU,
        loadMode,
        thirdHarmonicRatio: spec.defaultThirdHarmonicRatio,
        feedA,
        feedB,
      };

      const nextDevices = [...state.devices, newDevice];
      const synced = syncActiveRackState(state, nextDevices, state.config);
      set({
        ...synced,
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
        addDeviceOpen: false,
        commandPaletteOpen: false,
        selected: { kind: 'device', instanceId: newDevice.instanceId },
        inspectorOpen: true,
        statusBanner:
          synced.evaluation.outletCollisionCount > 0 || synced.evaluation.plugMismatchCount > 0
            ? {
                tone: 'warning',
                text: `Mounted ${newDevice.label} at U${freeU} — ${synced.evaluation.plugMismatchCount} plug mismatch(es), ${synced.evaluation.outletCollisionCount} socket collision(s).`,
              }
            : {
                tone: 'info',
                text: `Mounted ${newDevice.label} at U${freeU}–U${freeU + spec.uHeight - 1}.`,
              },
      });
    },

    addCustomHardware: (spec, loadMode = 'typical', preferredUStart) => {
      registerCustomDeviceSpec(spec);
      set((s) => ({
        customSpecs: [
          ...s.customSpecs.filter((c) => c.id !== spec.id),
          { ...spec, isCustom: true },
        ],
      }));
      get().addDeviceFromCatalog(spec.id, loadMode, preferredUStart);
    },

    removeDevice: (instanceId) => {
      const state = get();
      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextDevices = state.devices.filter((d) => d.instanceId !== instanceId);
      set({
        ...syncActiveRackState(state, nextDevices, state.config),
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        lastBalanceDiff: null,
        expandedBundleDevices: state.expandedBundleDevices.filter((id) => id !== instanceId),
        selected:
          state.selected?.kind === 'device' && state.selected.instanceId === instanceId
            ? null
            : state.selected,
        inspectorOpen:
          state.selected?.kind === 'device' && state.selected.instanceId === instanceId
            ? false
            : state.inspectorOpen,
      });
    },
  });
}
