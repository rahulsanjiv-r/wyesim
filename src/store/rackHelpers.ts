import {
  HardwareDeviceSpec,
  RackDeviceInstance,
  SimulationConfig,
  WorkspaceSettings,
} from '../types/power';
import { DEMO_UNBALANCED_PRESET } from '../data/presets';
import {
  getDeviceSpec,
  registerCustomDeviceSpec,
} from '../engine/powerEngine';
import { decodeRackStateFromSearch, ShareableRackPayload } from '../utils/urlState';
import { DEFAULT_WORKSPACE_SETTINGS } from '../utils/workspaceJson';

export type ThemeMode = 'light' | 'dark';

export interface HistorySnapshot {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}

export const MAX_HISTORY = 40;
const THEME_STORAGE_KEY = 'wyesim-theme';
const LEGACY_THEME_STORAGE_KEY = 'rackguard-theme';
const FAULT_ACCENT_STORAGE_KEY = 'wyesim-fault-accent-v2';
const SETTINGS_STORAGE_KEY = 'wyesim-settings';

export function cloneDevices(devices: RackDeviceInstance[]): RackDeviceInstance[] {
  return devices.map((d) => ({
    ...d,
    feedA: d.feedA.map((c) => ({ ...c })),
    feedB: d.feedB.map((c) => ({ ...c })),
    feedC: d.feedC ? d.feedC.map((c) => ({ ...c })) : undefined,
  }));
}

export function cloneConfig(config: SimulationConfig): SimulationConfig {
  return {
    ...config,
    trippedBranchOverrides: [...(config.trippedBranchOverrides ?? [])],
  };
}

export function makeSnapshot(
  config: SimulationConfig,
  devices: RackDeviceInstance[]
): HistorySnapshot {
  return {
    config: cloneConfig(config),
    devices: cloneDevices(devices),
  };
}

export function pushHistory(
  past: HistorySnapshot[],
  config: SimulationConfig,
  devices: RackDeviceInstance[]
): HistorySnapshot[] {
  const next = [...past, makeSnapshot(config, devices)];
  return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
}

export function isAutostartUrl(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' || params.has('state');
  } catch {
    return false;
  }
}

export function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  try {
    const saved =
      window.localStorage.getItem(THEME_STORAGE_KEY) ??
      window.localStorage.getItem(LEGACY_THEME_STORAGE_KEY);
    if (saved === 'dark' || saved === 'light') {
      document.documentElement.classList.toggle('dark', saved === 'dark');
      window.localStorage.setItem(THEME_STORAGE_KEY, saved);
      return saved;
    }
  } catch {
    // ignore storage errors
  }
  document.documentElement.classList.remove('dark');
  return 'light';
}

export function syncThemeDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  try {
    window.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // ignore storage errors
  }
}

export function getInitialFaultRedAccent(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = window.localStorage.getItem(FAULT_ACCENT_STORAGE_KEY);
    const enabled = saved === null ? true : saved === 'true';
    document.documentElement.classList.toggle('fault-accent', enabled);
    return enabled;
  } catch {
    // ignore storage errors
  }
  document.documentElement.classList.add('fault-accent');
  return true;
}

export function syncFaultRedAccentDom(enabled: boolean): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('fault-accent', enabled);
  }
  try {
    window.localStorage.setItem(FAULT_ACCENT_STORAGE_KEY, enabled ? 'true' : 'false');
  } catch {
    // ignore storage errors
  }
}

export function getInitialWorkspaceSettings(): WorkspaceSettings {
  const theme = getInitialTheme();
  const faultRedAccent = getInitialFaultRedAccent();
  if (typeof window === 'undefined') {
    return { ...DEFAULT_WORKSPACE_SETTINGS, theme, faultRedAccent };
  }
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceSettings>;
      return {
        theme,
        faultRedAccent,
        cableStyle:
          parsed.cableStyle === 'orthogonal' || parsed.cableStyle === 'hover-only'
            ? parsed.cableStyle
            : DEFAULT_WORKSPACE_SETTINGS.cableStyle,
        uNumbering:
          parsed.uNumbering === 'top-down' ? 'top-down' : 'bottom-up',
        tempUnit: parsed.tempUnit === 'F' ? 'F' : 'C',
        defaultVoltageStandard:
          parsed.defaultVoltageStandard === '400V-IEC' ||
          parsed.defaultVoltageStandard === '208V-DELTA'
            ? parsed.defaultVoltageStandard
            : DEFAULT_WORKSPACE_SETTINGS.defaultVoltageStandard,
        continuousLoadLimitPct: parsed.continuousLoadLimitPct === 100 ? 100 : 80,
        defaultAmbientTempC:
          typeof parsed.defaultAmbientTempC === 'number'
            ? Math.max(20, Math.min(65, parsed.defaultAmbientTempC))
            : DEFAULT_WORKSPACE_SETTINGS.defaultAmbientTempC,
      };
    }
  } catch {
    // ignore storage errors
  }
  return { ...DEFAULT_WORKSPACE_SETTINGS, theme, faultRedAccent };
}

export function persistWorkspaceSettings(settings: WorkspaceSettings): void {
  syncThemeDom(settings.theme);
  syncFaultRedAccentDom(settings.faultRedAccent);
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage errors
  }
}

export function normalizeLoadedPayload(decoded: ShareableRackPayload): {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
  customSpecs: HardwareDeviceSpec[];
} {
  const fallbackConfig: SimulationConfig = {
    ...DEMO_UNBALANCED_PRESET.config,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };

  const customSpecs = decoded.customSpecs ?? [];
  for (const spec of customSpecs) {
    registerCustomDeviceSpec({ ...spec, isCustom: true });
  }

  return {
    config: {
      ...fallbackConfig,
      ...decoded.config,
      feedBOnline: decoded.config.feedBOnline ?? true,
      feedCOnline: decoded.config.feedCOnline ?? true,
      topologyMode: decoded.config.topologyMode ?? '2N',
      trippedBranchOverrides: decoded.config.trippedBranchOverrides ?? [],
    },
    devices: cloneDevices(decoded.devices),
    customSpecs,
  };
}

export function hydrateInitialRackState(): {
  config: SimulationConfig;
  devices: RackDeviceInstance[];
  customSpecs: HardwareDeviceSpec[];
  hydratedFromUrl: boolean;
} {
  const fallbackConfig: SimulationConfig = {
    ...DEMO_UNBALANCED_PRESET.config,
    feedBOnline: true,
    feedCOnline: true,
    topologyMode: '2N',
    trippedBranchOverrides: [],
  };
  const fallbackDevices = cloneDevices(DEMO_UNBALANCED_PRESET.devices);

  if (typeof window === 'undefined') {
    return {
      config: fallbackConfig,
      devices: fallbackDevices,
      customSpecs: [],
      hydratedFromUrl: false,
    };
  }

  const decoded = decodeRackStateFromSearch(window.location.search);
  if (!decoded) {
    return {
      config: fallbackConfig,
      devices: fallbackDevices,
      customSpecs: [],
      hydratedFromUrl: false,
    };
  }

  const normalized = normalizeLoadedPayload(decoded);
  return {
    ...normalized,
    hydratedFromUrl: true,
  };
}

export function findFreeUStart(
  devices: RackDeviceInstance[],
  uHeight: number,
  preferredUStart?: number,
  excludeInstanceId?: string
): number | null {
  const occupied = new Set<number>();
  for (const d of devices) {
    if (d.instanceId === excludeInstanceId) continue;
    const h = getDeviceSpec(d.catalogId).uHeight;
    for (let u = d.uStart; u < d.uStart + h; u++) {
      occupied.add(u);
    }
  }

  const fitsAt = (start: number): boolean => {
    if (start < 1 || start + uHeight - 1 > 42) return false;
    for (let u = start; u < start + uHeight; u++) {
      if (occupied.has(u)) return false;
    }
    return true;
  };

  if (preferredUStart !== undefined && fitsAt(preferredUStart)) {
    return preferredUStart;
  }

  // Search from U1 upward (heavy equipment near bottom)
  for (let start = 1; start <= 42 - uHeight + 1; start++) {
    if (fitsAt(start)) return start;
  }
  return null;
}
