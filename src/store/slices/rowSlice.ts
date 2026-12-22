import { RackRecord, RackRole } from '../../types/power';
import { getDeviceSpec } from '../../engine/powerEngine';
import {
  autoBalanceRow,
  autoPatchDevice,
  createTemplateRack,
  evaluateRow,
} from '../../engine/rowEngine';
import {
  parseWorkspaceJson,
  serializeWorkspaceJson,
} from '../../utils/workspaceJson';
import {
  cloneConfig,
  cloneDevices,
  findFreeUStart,
  persistWorkspaceSettings,
  pushHistory,
} from '../rackHelpers';
import { RowSlice, SliceCreator } from './types';

export function createRowSlice(initial: {
  racks: RackRecord[];
  activeRackId: string;
}): SliceCreator<RowSlice> {
  const initialRowEval = evaluateRow(initial.racks, {
    buswayAOnline: true,
    buswayBOnline: true,
  });

  return (set, get) => ({
    racks: initial.racks,
    activeRackId: initial.activeRackId,
    buswayAOnline: true,
    buswayBOnline: true,
    rowEvaluation: initialRowEval,

    setActiveRack: (rackId, openRackView = false) => {
      const state = get();
      const target = state.racks.find((r) => r.id === rackId);
      if (!target) return;
      const ev =
        state.rowEvaluation.rackEvaluations[target.id] ??
        evaluateRow(state.racks, {
          buswayAOnline: state.buswayAOnline,
          buswayBOnline: state.buswayBOnline,
        }).rackEvaluations[target.id];

      set({
        activeRackId: target.id,
        devices: target.devices,
        config: target.config,
        evaluation: ev,
        selected: null,
        inspectorOpen: false,
        lastBalanceDiff: null,
        expandedBundleDevices: [],
        workspaceView: openRackView ? 'rack' : state.workspaceView,
      });
    },

    addRack: (options) => {
      const state = get();
      const nextIndex = state.racks.length + 1;
      const newRack = createTemplateRack({
        index: nextIndex,
        name: options?.name,
        role: options?.role,
        location: options?.location,
        presetId: options?.presetId,
        defaultVoltageStandard: state.settings.defaultVoltageStandard,
        defaultAmbientTempC: state.settings.defaultAmbientTempC,
      });
      const nextRacks = [...state.racks, newRack];
      const nextRowEval = evaluateRow(nextRacks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });
      set({
        racks: nextRacks,
        rowEvaluation: nextRowEval,
        statusBanner: {
          tone: 'info',
          text: `Added rack "${newRack.name}" (${newRack.role} · ${newRack.location}). Row now has ${nextRacks.length} racks.`,
        },
      });
    },

    addBulkRacks: (count) => {
      const state = get();
      const safeCount = Math.max(1, Math.min(60, Math.round(count)));
      const roles: RackRole[] = ['AI Compute', 'AI Compute', 'Storage', 'Network'];
      const additions: RackRecord[] = [];
      for (let i = 0; i < safeCount; i++) {
        const idx = state.racks.length + i + 1;
        additions.push(
          createTemplateRack({
            index: idx,
            role: roles[idx % roles.length],
            defaultVoltageStandard: state.settings.defaultVoltageStandard,
            defaultAmbientTempC: state.settings.defaultAmbientTempC,
          })
        );
      }
      const nextRacks = [...state.racks, ...additions];
      const nextRowEval = evaluateRow(nextRacks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });
      set({
        racks: nextRacks,
        rowEvaluation: nextRowEval,
        statusBanner: {
          tone: 'info',
          text: `Provisioned ${safeCount} rack(s) — Row now totals ${nextRacks.length} racks (${(nextRowEval.totalActiveWatts / 1000).toFixed(1)} kW).`,
        },
      });
    },

    duplicateRack: (rackId) => {
      const state = get();
      const src = state.racks.find((r) => r.id === rackId);
      if (!src) return;
      const nextIdx = state.racks.length + 1;
      const newId = `rack-${String(nextIdx).padStart(2, '0')}-${Date.now().toString(36).slice(-4)}`;
      const cloned: RackRecord = {
        id: newId,
        name: `${src.name} (Copy)`,
        role: src.role,
        location: src.location,
        config: cloneConfig(src.config),
        devices: cloneDevices(src.devices).map((d, idx) => ({
          ...d,
          instanceId: `${newId}-dev-${idx + 1}`,
        })),
      };
      const nextRacks = [...state.racks, cloned];
      const nextRowEval = evaluateRow(nextRacks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });
      set({
        racks: nextRacks,
        rowEvaluation: nextRowEval,
        statusBanner: {
          tone: 'info',
          text: `Duplicated "${src.name}" as "${cloned.name}".`,
        },
      });
    },

    deleteRack: (rackId) => {
      const state = get();
      if (state.racks.length <= 1) {
        set({
          statusBanner: {
            tone: 'warning',
            text: 'Cannot delete the last remaining rack in the workspace.',
          },
        });
        return;
      }
      const deleted = state.racks.find((r) => r.id === rackId);
      const nextRacks = state.racks.filter((r) => r.id !== rackId);
      const nextActiveId =
        state.activeRackId === rackId ? nextRacks[0].id : state.activeRackId;
      const nextActive = nextRacks.find((r) => r.id === nextActiveId) ?? nextRacks[0];
      const nextRowEval = evaluateRow(nextRacks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });
      set({
        racks: nextRacks,
        activeRackId: nextActive.id,
        devices: nextActive.devices,
        config: nextActive.config,
        evaluation: nextRowEval.rackEvaluations[nextActive.id],
        rowEvaluation: nextRowEval,
        selected: state.activeRackId === rackId ? null : state.selected,
        inspectorOpen: state.activeRackId === rackId ? false : state.inspectorOpen,
        statusBanner: {
          tone: 'info',
          text: `Deleted rack "${deleted?.name ?? rackId}". ${nextRacks.length} rack(s) remaining.`,
        },
      });
    },

    updateRackMeta: (rackId, patch) => {
      const state = get();
      const nextRacks = state.racks.map((r) =>
        r.id === rackId
          ? {
              ...r,
              name: patch.name !== undefined ? patch.name : r.name,
              role: patch.role !== undefined ? patch.role : r.role,
              location: patch.location !== undefined ? patch.location : r.location,
            }
          : r
      );
      set({ racks: nextRacks });
    },

    moveDeviceToRack: (instanceId, targetRackId) => {
      const state = get();
      if (targetRackId === state.activeRackId) {
        return { ok: false, reason: 'Server is already mounted in this rack.' };
      }
      const srcRack = state.racks.find((r) => r.id === state.activeRackId);
      const dstRack = state.racks.find((r) => r.id === targetRackId);
      if (!srcRack || !dstRack) {
        return { ok: false, reason: 'Source or target rack not found.' };
      }
      const dev = srcRack.devices.find((d) => d.instanceId === instanceId);
      if (!dev) return { ok: false, reason: 'Server not found in active rack.' };

      const spec = getDeviceSpec(dev.catalogId);
      const freeU = findFreeUStart(dstRack.devices, spec.uHeight, dev.uStart);
      if (freeU === null) {
        set({
          statusBanner: {
            tone: 'error',
            text: `No contiguous ${spec.uHeight}U slot available in "${dstRack.name}".`,
          },
        });
        return { ok: false, reason: `No free ${spec.uHeight}U slot in ${dstRack.name}` };
      }

      const nextPast = pushHistory(state.past, state.config, state.devices);
      const nextSrcDevices = srcRack.devices.filter((d) => d.instanceId !== instanceId);
      const movedDev = {
        ...dev,
        uStart: freeU,
        feedA: [],
        feedB: [],
        feedC: undefined,
      };
      const patchedDst = autoPatchDevice(
        [...dstRack.devices, movedDev],
        movedDev.instanceId,
        dstRack.config
      );

      const nextRacks = state.racks.map((r) => {
        if (r.id === srcRack.id) return { ...r, devices: nextSrcDevices };
        if (r.id === dstRack.id) return { ...r, devices: patchedDst.devices };
        return r;
      });
      const nextRowEval = evaluateRow(nextRacks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });

      set({
        racks: nextRacks,
        devices: nextSrcDevices,
        evaluation: nextRowEval.rackEvaluations[srcRack.id],
        rowEvaluation: nextRowEval,
        past: nextPast,
        future: [],
        canUndo: true,
        canRedo: false,
        selected: null,
        inspectorOpen: false,
        statusBanner: {
          tone: 'success',
          text: `Moved ${dev.label} to "${dstRack.name}" (U${freeU}) and auto-patched ${patchedDst.patchedCords} cord(s).`,
        },
      });
      return { ok: true };
    },

    toggleBuswayA: () => {
      const state = get();
      const nextA = !state.buswayAOnline;
      const nextRowEval = evaluateRow(state.racks, {
        buswayAOnline: nextA,
        buswayBOnline: state.buswayBOnline,
      });
      set({
        buswayAOnline: nextA,
        rowEvaluation: nextRowEval,
        evaluation: nextRowEval.rackEvaluations[state.activeRackId],
        statusBanner: {
          tone: nextA
            ? 'info'
            : nextRowEval.totalTrippedBranches > 0 || nextRowEval.totalHardShutdowns > 0
            ? 'error'
            : 'warning',
          text: nextA
            ? 'Upstream Busway A re-energized across entire row.'
            : `Upstream Busway A OFFLINE — ${nextRowEval.affectedRackCount}/${nextRowEval.rackCount} rack(s) impacted, ${nextRowEval.totalTrippedBranches} tripped breaker(s).`,
        },
      });
    },

    toggleBuswayB: () => {
      const state = get();
      const nextB = !state.buswayBOnline;
      const nextRowEval = evaluateRow(state.racks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: nextB,
      });
      set({
        buswayBOnline: nextB,
        rowEvaluation: nextRowEval,
        evaluation: nextRowEval.rackEvaluations[state.activeRackId],
        statusBanner: {
          tone: nextB
            ? 'info'
            : nextRowEval.totalTrippedBranches > 0 || nextRowEval.totalHardShutdowns > 0
            ? 'error'
            : 'warning',
          text: nextB
            ? 'Upstream Busway B re-energized across entire row.'
            : `Upstream Busway B OFFLINE — ${nextRowEval.affectedRackCount}/${nextRowEval.rackCount} rack(s) impacted, ${nextRowEval.totalTrippedBranches} tripped breaker(s).`,
        },
      });
    },

    runRowAutoBalance: () => {
      const state = get();
      const res = autoBalanceRow(state.racks, {
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
      });
      const activeRack =
        res.racks.find((r) => r.id === state.activeRackId) ?? res.racks[0];
      set({
        racks: res.racks,
        devices: activeRack.devices,
        config: activeRack.config,
        evaluation: res.afterRowEval.rackEvaluations[activeRack.id],
        rowEvaluation: res.afterRowEval,
        lastBalanceDiff: null,
        statusBanner: {
          tone: res.afterRowEval.totalTrippedBranches === 0 ? 'success' : 'warning',
          text: res.message,
        },
      });
    },

    exportWorkspaceJson: () => {
      const state = get();
      return serializeWorkspaceJson({
        activeRackId: state.activeRackId,
        buswayAOnline: state.buswayAOnline,
        buswayBOnline: state.buswayBOnline,
        settings: state.settings,
        customSpecs: state.customSpecs,
        racks: state.racks,
      });
    },

    importWorkspaceJson: (rawText) => {
      const parsed = parseWorkspaceJson(rawText);
      if (parsed.ok === false) {
        set({
          statusBanner: { tone: 'error', text: parsed.error },
        });
        return { ok: false, error: parsed.error };
      }

      const ws = parsed.workspace;
      persistWorkspaceSettings(ws.settings);
      const nextRowEval = evaluateRow(ws.racks, {
        buswayAOnline: ws.buswayAOnline,
        buswayBOnline: ws.buswayBOnline,
      });
      const activeRack =
        ws.racks.find((r) => r.id === ws.activeRackId) ?? ws.racks[0];

      set({
        racks: ws.racks,
        activeRackId: activeRack.id,
        buswayAOnline: ws.buswayAOnline,
        buswayBOnline: ws.buswayBOnline,
        devices: activeRack.devices,
        config: activeRack.config,
        customSpecs: ws.customSpecs,
        evaluation: nextRowEval.rackEvaluations[activeRack.id],
        rowEvaluation: nextRowEval,
        settings: ws.settings,
        theme: ws.settings.theme,
        faultRedAccent: ws.settings.faultRedAccent,
        selected: null,
        inspectorOpen: false,
        lastBalanceDiff: null,
        past: [],
        future: [],
        canUndo: false,
        canRedo: false,
        statusBanner: {
          tone: 'success',
          text: `Imported wyesim-workspace.json (${ws.racks.length} rack(s), settings restored).`,
        },
      });
      return { ok: true };
    },
  });
}
