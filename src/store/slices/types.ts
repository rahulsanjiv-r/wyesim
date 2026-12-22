import type { StateCreator } from 'zustand';
import {
  AutoBalanceResult,
  HardwareDeviceSpec,
  MoveDragMode,
  OutletAssignment,
  PduSide,
  PowerTopologyMode,
  RackDeviceInstance,
  RackEvaluation,
  RackRecord,
  RackRole,
  RowEvaluation,
  ServerPowerMode,
  SimulationConfig,
  VoltageStandard,
  WorkspaceSettings,
  WorkspaceTopView,
} from '../../types/power';
import { evaluateRack } from '../../engine/powerEngine';
import {
  getEffectiveRackConfig,
  reevaluateSingleRackInRow,
} from '../../engine/rowEngine';
import {
  TelemetrySnapshotResult,
  WebSocketStreamStatus,
} from '../../engine/telemetryAdapter';
import { NetboxImportResult } from '../../engine/netboxBridge';
import { ParsedBomItem } from '../../utils/bomParser';
import { HistorySnapshot, ThemeMode } from '../rackHelpers';

export type SelectedEntity =
  | { kind: 'pdu'; side: PduSide }
  | { kind: 'device'; instanceId: string }
  | null;

export type FaultScenario = 'normal' | 'feed-a-loss' | 'feed-b-loss' | 'feed-c-loss';
export type FtueStep = 1 | 2 | 3 | 'done';
export type ImportModalTab = 'bom' | 'netbox' | 'telemetry';

export interface AutoBalanceDiff {
  movedCordKeys: string[];
  beforeUnbalancePct: number;
  afterUnbalancePct: number;
  cordsMoved: number;
}

export interface StatusBanner {
  tone: 'info' | 'success' | 'warning' | 'error';
  text: string;
}

export interface DeviceSlice {
  devices: RackDeviceInstance[];
  customSpecs: HardwareDeviceSpec[];
  setDeviceLoadMode: (instanceId: string, mode: ServerPowerMode) => void;
  setDeviceThirdHarmonic: (instanceId: string, ratio: number) => void;
  reassignCord: (
    instanceId: string,
    feed: 'A' | 'B',
    cordIndex: number,
    assignment: OutletAssignment
  ) => void;
  moveDeviceUStart: (
    instanceId: string,
    targetUStart: number,
    detachCables?: boolean
  ) => { ok: boolean; reason?: string };
  autoPatchSelectedDevice: (instanceId?: string) => void;
  addDeviceFromCatalog: (
    catalogId: string,
    loadMode?: ServerPowerMode,
    preferredUStart?: number
  ) => void;
  addCustomHardware: (
    spec: HardwareDeviceSpec,
    loadMode?: ServerPowerMode,
    preferredUStart?: number
  ) => void;
  removeDevice: (instanceId: string) => void;
}

export interface FaultSlice {
  config: SimulationConfig;
  evaluation: RackEvaluation;
  toggleFeedA: () => void;
  toggleFeedB: () => void;
  setFeedAOnline: (online: boolean) => void;
  setFaultScenario: (scenario: FaultScenario) => void;
  toggleManualBranchTrip: (side: PduSide, branchId: string) => void;
  clearManualBranchTrips: () => void;
  setTopologyMode: (mode: PowerTopologyMode) => void;
  setVoltageStandard: (std: VoltageStandard) => void;
  setAmbientTempC: (tempC: number) => void;
  setThirdHarmonicOverride: (ratio: number | null) => void;
  setNemaVoltageUnbalancePct: (pct: number) => void;
}

export interface PduSlice {
  lastBalanceResult: AutoBalanceResult | null;
  lastBalanceDiff: AutoBalanceDiff | null;
  setPduModel: (side: PduSide, modelId: string) => void;
  loadPreset: (presetId: string) => void;
  runAutoBalance: () => void;
  clearBalanceDiff: () => void;
}

export interface RowSlice {
  racks: RackRecord[];
  activeRackId: string;
  buswayAOnline: boolean;
  buswayBOnline: boolean;
  rowEvaluation: RowEvaluation;
  setActiveRack: (rackId: string, openRackView?: boolean) => void;
  addRack: (options?: {
    name?: string;
    role?: RackRole;
    location?: string;
    presetId?: string;
  }) => void;
  addBulkRacks: (count: number) => void;
  duplicateRack: (rackId: string) => void;
  deleteRack: (rackId: string) => void;
  updateRackMeta: (
    rackId: string,
    patch: { name?: string; role?: RackRole; location?: string }
  ) => void;
  moveDeviceToRack: (
    instanceId: string,
    targetRackId: string
  ) => { ok: boolean; reason?: string };
  toggleBuswayA: () => void;
  toggleBuswayB: () => void;
  runRowAutoBalance: () => void;
  exportWorkspaceJson: () => string;
  importWorkspaceJson: (rawText: string) => { ok: boolean; error?: string };
}

export interface HistorySlice {
  past: HistorySnapshot[];
  future: HistorySnapshot[];
  canUndo: boolean;
  canRedo: boolean;
  undo: () => void;
  redo: () => void;
}

export interface UiSlice {
  workspaceView: WorkspaceTopView;
  moveMode: MoveDragMode;
  settings: WorkspaceSettings;
  theme: ThemeMode;
  faultRedAccent: boolean;
  selected: SelectedEntity;
  hoveredDeviceId: string | null;
  inspectorOpen: boolean;
  bomModalOpen: boolean;
  bomModalTab: ImportModalTab;
  addDeviceOpen: boolean;
  commissioningSheetOpen: boolean;
  commandPaletteOpen: boolean;
  hardwareDockOpen: boolean;
  expandAllCables: boolean;
  expandedBundleDevices: string[];
  ftueDismissed: boolean;
  ftueStep: FtueStep;
  statusBanner: StatusBanner | null;
  setWorkspaceView: (view: WorkspaceTopView) => void;
  setMoveMode: (mode: MoveDragMode) => void;
  toggleMoveMode: () => void;
  updateSettings: (patch: Partial<WorkspaceSettings>) => void;
  resetSettings: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setFaultRedAccent: (enabled: boolean) => void;
  toggleFaultRedAccent: () => void;
  selectEntity: (entity: SelectedEntity) => void;
  closeInspector: () => void;
  setHoveredDeviceId: (id: string | null) => void;
  setBomModalOpen: (open: boolean) => void;
  openImportModal: (tab?: ImportModalTab) => void;
  setAddDeviceOpen: (open: boolean) => void;
  setCommissioningSheetOpen: (open: boolean) => void;
  setCommandPaletteOpen: (open: boolean) => void;
  setHardwareDockOpen: (open: boolean) => void;
  setExpandAllCables: (expand: boolean) => void;
  toggleDeviceBundle: (instanceId: string) => void;
  dismissFtue: () => void;
  advanceFtueStep: (step: FtueStep) => void;
  clearBanner: () => void;
}

export interface InteroperabilitySlice {
  liveStreamStatus: WebSocketStreamStatus;
  liveStreamUrl: string;
  liveStreamDetail: string | null;
  liveStreamLastFrameAt: string | null;
  hydrateFromUrlAsync: () => Promise<void>;
  shareCurrentRackUrl: () => Promise<string>;
  importBomItems: (items: ParsedBomItem[], replaceExisting: boolean) => void;
  importNetboxRack: (parsed: NetboxImportResult, replaceExisting: boolean) => void;
  applyTelemetrySnapshot: (snapshot: TelemetrySnapshotResult, keepModalOpen?: boolean) => void;
  connectTelemetryStream: (wsUrl: string) => void;
  disconnectTelemetryStream: () => void;
}

export type RackStoreState = DeviceSlice &
  FaultSlice &
  PduSlice &
  RowSlice &
  HistorySlice &
  UiSlice &
  InteroperabilitySlice;

export type SliceCreator<T> = StateCreator<RackStoreState, [], [], T>;

export function recomputeRack(
  devices: RackDeviceInstance[],
  config: SimulationConfig
): RackEvaluation {
  return evaluateRack(devices, config);
}

/**
 * Synchronizes active rack mutations back into `racks[]` and performs an O(1) incremental
 * update of the aggregate upstream Busway/RPP `rowEvaluation`.
 */
export function syncActiveRackState(
  state: Pick<
    RackStoreState,
    'racks' | 'activeRackId' | 'buswayAOnline' | 'buswayBOnline' | 'rowEvaluation'
  >,
  nextDevices: RackDeviceInstance[],
  nextConfig: SimulationConfig
): {
  racks: RackRecord[];
  devices: RackDeviceInstance[];
  config: SimulationConfig;
  evaluation: RackEvaluation;
  rowEvaluation: RowEvaluation;
} {
  const nextRacks = state.racks.map((r) =>
    r.id === state.activeRackId
      ? { ...r, devices: nextDevices, config: nextConfig }
      : r
  );
  const busway = {
    buswayAOnline: state.buswayAOnline,
    buswayBOnline: state.buswayBOnline,
  };
  const nextRowEval = reevaluateSingleRackInRow(
    nextRacks,
    state.rowEvaluation,
    state.activeRackId,
    busway
  );
  const nextEval =
    nextRowEval.rackEvaluations[state.activeRackId] ??
    evaluateRack(nextDevices, getEffectiveRackConfig(nextConfig, busway));

  return {
    racks: nextRacks,
    devices: nextDevices,
    config: nextConfig,
    evaluation: nextEval,
    rowEvaluation: nextRowEval,
  };
}
