import {
  HardwareDeviceSpec,
  RackRecord,
  WorkspaceSettings,
} from '../types/power';
import { registerCustomDeviceSpec } from '../engine/powerEngine';

export const WORKSPACE_SCHEMA_VERSION = 'wyesim-workspace/v1' as const;

export const DEFAULT_WORKSPACE_SETTINGS: WorkspaceSettings = {
  theme: 'light',
  faultRedAccent: true,
  cableStyle: 'curved',
  uNumbering: 'bottom-up',
  tempUnit: 'C',
  defaultVoltageStandard: '415V-NA',
  continuousLoadLimitPct: 80,
  defaultAmbientTempC: 32,
};

export interface WyesimWorkspaceFile {
  schema: typeof WORKSPACE_SCHEMA_VERSION;
  exportedAt: string;
  activeRackId: string;
  buswayAOnline: boolean;
  buswayBOnline: boolean;
  settings: WorkspaceSettings;
  customSpecs: HardwareDeviceSpec[];
  racks: RackRecord[];
}

export function serializeWorkspaceJson(input: {
  activeRackId: string;
  buswayAOnline: boolean;
  buswayBOnline: boolean;
  settings: WorkspaceSettings;
  customSpecs: HardwareDeviceSpec[];
  racks: RackRecord[];
}): string {
  const payload: WyesimWorkspaceFile = {
    schema: WORKSPACE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    activeRackId: input.activeRackId,
    buswayAOnline: input.buswayAOnline,
    buswayBOnline: input.buswayBOnline,
    settings: input.settings,
    customSpecs: input.customSpecs,
    racks: input.racks,
  };
  return JSON.stringify(payload, null, 2);
}

export type ParseWorkspaceResult =
  | { ok: true; workspace: WyesimWorkspaceFile }
  | { ok: false; error: string };

export function parseWorkspaceJson(rawText: string): ParseWorkspaceResult {
  try {
    const parsed = JSON.parse(rawText) as Partial<WyesimWorkspaceFile>;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'Invalid JSON: expected a wyesim workspace object.' };
    }
    if (parsed.schema !== WORKSPACE_SCHEMA_VERSION) {
      return {
        ok: false,
        error: `Unsupported schema "${String(parsed.schema ?? 'unknown')}". Expected "${WORKSPACE_SCHEMA_VERSION}".`,
      };
    }
    if (!Array.isArray(parsed.racks) || parsed.racks.length === 0) {
      return { ok: false, error: 'Workspace JSON must contain at least one rack in racks[].' };
    }

    const customSpecs: HardwareDeviceSpec[] = Array.isArray(parsed.customSpecs)
      ? parsed.customSpecs.map((spec) => ({ ...spec, isCustom: true }))
      : [];
    for (const spec of customSpecs) {
      registerCustomDeviceSpec(spec);
    }

    const settings: WorkspaceSettings = {
      theme: parsed.settings?.theme === 'dark' ? 'dark' : 'light',
      faultRedAccent:
        parsed.settings?.faultRedAccent === undefined
          ? true
          : Boolean(parsed.settings.faultRedAccent),
      cableStyle:
        parsed.settings?.cableStyle === 'orthogonal' ||
        parsed.settings?.cableStyle === 'hover-only'
          ? parsed.settings.cableStyle
          : 'curved',
      uNumbering:
        parsed.settings?.uNumbering === 'top-down' ? 'top-down' : 'bottom-up',
      tempUnit: parsed.settings?.tempUnit === 'F' ? 'F' : 'C',
      defaultVoltageStandard:
        parsed.settings?.defaultVoltageStandard === '400V-IEC' ||
        parsed.settings?.defaultVoltageStandard === '208V-DELTA'
          ? parsed.settings.defaultVoltageStandard
          : '415V-NA',
      continuousLoadLimitPct:
        parsed.settings?.continuousLoadLimitPct === 100 ? 100 : 80,
      defaultAmbientTempC:
        typeof parsed.settings?.defaultAmbientTempC === 'number'
          ? Math.max(20, Math.min(65, parsed.settings.defaultAmbientTempC))
          : DEFAULT_WORKSPACE_SETTINGS.defaultAmbientTempC,
    };

    const racks: RackRecord[] = parsed.racks.map((r, idx) => ({
      id: typeof r.id === 'string' && r.id.trim() ? r.id : `rack-${idx + 1}`,
      name: typeof r.name === 'string' && r.name.trim() ? r.name : `Rack ${idx + 1}`,
      role:
        r.role === 'AI Compute' ||
        r.role === 'Storage' ||
        r.role === 'Network' ||
        r.role === 'Mixed'
          ? r.role
          : 'Mixed',
      location:
        typeof r.location === 'string' && r.location.trim()
          ? r.location
          : 'Row A · Pod 1',
      config: {
        ...r.config,
        feedBOnline: r.config?.feedBOnline ?? true,
        feedCOnline: r.config?.feedCOnline ?? true,
        topologyMode: r.config?.topologyMode ?? '2N',
        trippedBranchOverrides: r.config?.trippedBranchOverrides ?? [],
      },
      devices: Array.isArray(r.devices) ? r.devices : [],
    }));

    const activeRackId =
      typeof parsed.activeRackId === 'string' &&
      racks.some((r) => r.id === parsed.activeRackId)
        ? parsed.activeRackId
        : racks[0].id;

    return {
      ok: true,
      workspace: {
        schema: WORKSPACE_SCHEMA_VERSION,
        exportedAt:
          typeof parsed.exportedAt === 'string'
            ? parsed.exportedAt
            : new Date().toISOString(),
        activeRackId,
        buswayAOnline: parsed.buswayAOnline ?? true,
        buswayBOnline: parsed.buswayBOnline ?? true,
        settings,
        customSpecs,
        racks,
      },
    };
  } catch (err) {
    return {
      ok: false,
      error: `Failed to parse workspace JSON: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
