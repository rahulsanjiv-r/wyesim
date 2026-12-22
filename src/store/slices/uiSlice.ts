import {
  getInitialWorkspaceSettings,
  isAutostartUrl,
  persistWorkspaceSettings,
  ThemeMode,
} from '../rackHelpers';
import { DEFAULT_WORKSPACE_SETTINGS } from '../../utils/workspaceJson';
import { SliceCreator, StatusBanner, UiSlice } from './types';

export function createUiSlice(initialBanner: StatusBanner | null): SliceCreator<UiSlice> {
  const initialSettings = getInitialWorkspaceSettings();

  return (set, get) => ({
    workspaceView: 'rack',
    moveMode: 'grab',
    settings: initialSettings,
    theme: initialSettings.theme,
    faultRedAccent: initialSettings.faultRedAccent,
    selected: null,
    hoveredDeviceId: null,
    inspectorOpen: false,
    bomModalOpen: false,
    bomModalTab: 'bom',
    addDeviceOpen: false,
    commissioningSheetOpen: false,
    commandPaletteOpen: false,
    hardwareDockOpen: false,
    expandAllCables: false,
    expandedBundleDevices: [],
    ftueDismissed: isAutostartUrl(),
    ftueStep: 1,
    statusBanner: initialBanner,

    setWorkspaceView: (workspaceView) => set({ workspaceView }),

    setMoveMode: (moveMode) =>
      set({
        moveMode,
        statusBanner: {
          tone: 'info',
          text:
            moveMode === 'grab'
              ? 'Grab Mode (G): Dragging a chassis keeps all power cables attached.'
              : 'Move Mode (M): Dragging a chassis detaches power cables before moving (press O to Auto-Patch).',
        },
      }),

    toggleMoveMode: () => {
      const next = get().moveMode === 'grab' ? 'move' : 'grab';
      get().setMoveMode(next);
    },

    updateSettings: (patch) => {
      const next = { ...get().settings, ...patch };
      persistWorkspaceSettings(next);
      set({
        settings: next,
        theme: next.theme,
        faultRedAccent: next.faultRedAccent,
      });
    },

    resetSettings: () => {
      const next = { ...DEFAULT_WORKSPACE_SETTINGS };
      persistWorkspaceSettings(next);
      set({
        settings: next,
        theme: next.theme,
        faultRedAccent: next.faultRedAccent,
        statusBanner: { tone: 'info', text: 'Workspace settings reset to pure monochrome defaults.' },
      });
    },

    setTheme: (theme) => {
      const next = { ...get().settings, theme };
      persistWorkspaceSettings(next);
      set({ theme, settings: next });
    },

    toggleTheme: () => {
      const nextTheme: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
      const next = { ...get().settings, theme: nextTheme };
      persistWorkspaceSettings(next);
      set({ theme: nextTheme, settings: next });
    },

    setFaultRedAccent: (enabled) => {
      const next = { ...get().settings, faultRedAccent: enabled };
      persistWorkspaceSettings(next);
      set({ faultRedAccent: enabled, settings: next });
    },

    toggleFaultRedAccent: () => {
      const enabled = !get().faultRedAccent;
      const next = { ...get().settings, faultRedAccent: enabled };
      persistWorkspaceSettings(next);
      set({ faultRedAccent: enabled, settings: next });
    },

    selectEntity: (entity) => {
      const state = get();
      set({
        selected: entity,
        inspectorOpen: entity !== null,
        ftueStep: entity !== null && state.ftueStep === 1 ? 2 : state.ftueStep,
      });
    },

    closeInspector: () => set({ inspectorOpen: false, selected: null }),
    setHoveredDeviceId: (id) => set({ hoveredDeviceId: id }),
    setBomModalOpen: (open) => set({ bomModalOpen: open }),
    openImportModal: (tab = 'bom') => set({ bomModalOpen: true, bomModalTab: tab }),
    setAddDeviceOpen: (open) => set({ addDeviceOpen: open }),
    setCommissioningSheetOpen: (open) => set({ commissioningSheetOpen: open }),
    setCommandPaletteOpen: (open) => set({ commandPaletteOpen: open }),
    setHardwareDockOpen: (open) => set({ hardwareDockOpen: open }),
    setExpandAllCables: (expand) => set({ expandAllCables: expand }),

    toggleDeviceBundle: (instanceId) =>
      set((s) => {
        const exists = s.expandedBundleDevices.includes(instanceId);
        return {
          expandedBundleDevices: exists
            ? s.expandedBundleDevices.filter((id) => id !== instanceId)
            : [...s.expandedBundleDevices, instanceId],
        };
      }),

    dismissFtue: () => set({ ftueDismissed: true }),
    advanceFtueStep: (step) => set({ ftueStep: step }),
    clearBanner: () => set({ statusBanner: null }),
  });
}
