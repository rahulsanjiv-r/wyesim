export type VoltageStandard = '415V-NA' | '400V-IEC' | '208V-DELTA';

export type Phase = 'L1' | 'L2' | 'L3';

export type PduSide = 'A' | 'B' | 'C';

export type PlugType = 'C13' | 'C15' | 'C19' | 'C21';

export type OutletSocketType =
  | 'C13'
  | 'C13/C15'
  | 'C13/C15/C19'
  | 'C19'
  | 'C19/C21'
  | 'C13/C15/C19/C21';

export type BreakerTech = 'hydraulic-magnetic' | 'thermal-magnetic';

export type PhaseLayout = 'alternating' | 'banked';

export type FailoverBehavior =
  | 'seamless'
  | 'cold-redundancy'
  | 'hard-shutdown'
  | 'gpu-power-brake';

export type PowerTopologyMode = '2N' | '3-feed-N+1';

export type ServerPowerMode = 'max' | 'typical';

export type DeviceStatus =
  | 'ONLINE'
  | 'STANDBY'
  | 'THROTTLED'
  | 'HARD_SHUTDOWN';

export type LoadSeverity = 'normal' | 'warning' | 'critical';

export interface HardwareDeviceSpec {
  id: string;
  model: string;
  vendor: string;
  category: 'compute' | 'storage' | 'network';
  uHeight: number;
  maxWatts: number;
  typicalWatts: number;
  powerFactor: number;
  psuCount: number;
  psusPerFeed: number;
  minPsusRequired: number;
  plug: PlugType;
  failoverBehavior: FailoverBehavior;
  failoverLoadFactor: number; // fraction of active load drawn when throttled under N-1
  defaultThirdHarmonicRatio: number; // SMPS 3rd harmonic fraction of fundamental current
  schemaVersion?: string;
  datasheetUrl?: string;
  isCustom?: boolean;
  notes: string;
}

export interface PduBranchSpec {
  id: string; // e.g., 'B1'..'B6'
  label: string;
  phase: Phase;
  ratedAmps: number;
  outletCount: number;
  outletTypes: OutletSocketType[]; // per-outlet socket definitions
}

export interface PduSpec {
  id: string;
  model: string;
  vendor: string;
  capacityKva: number;
  ratedAmps: number;
  neutralRatedAmps: number;
  phaseLayout: PhaseLayout;
  breakerTech: BreakerTech;
  inputPlug: string;
  outletSummary: string;
  branches: PduBranchSpec[];
}

export interface OutletAssignment {
  pduSide: PduSide;
  branchId: string;
  outletIndex: number; // 0-based index within branch
}

export interface RackDeviceInstance {
  instanceId: string;
  catalogId: string;
  label: string;
  uStart: number; // 1..42 (bottom-indexed rack U)
  loadMode: ServerPowerMode;
  customWatts?: number;
  thirdHarmonicRatio?: number;
  feedA: OutletAssignment[]; // length === psusPerFeed (2N) or 2 (3-feed-N+1)
  feedB: OutletAssignment[]; // length === psusPerFeed (2N) or 2 (3-feed-N+1)
  feedC?: OutletAssignment[]; // optional explicit Feed C assignments under 3-feed-N+1
}

export interface SimulationConfig {
  voltageStandard: VoltageStandard;
  feedAOnline: boolean;
  feedBOnline?: boolean; // defaults to true for backward compatibility
  feedCOnline?: boolean; // defaults to true under 3-feed-N+1
  topologyMode?: PowerTopologyMode; // defaults to '2N'
  trippedBranchOverrides?: string[]; // e.g., ['A:B1', 'B:B2', 'C:B3']
  ambientTempC: number;
  thirdHarmonicOverride: number | null; // null = per-device default
  nemaVoltageUnbalancePct: number; // facility input NEMA MG-1 (1.0% threshold)
  pduAModelId: string;
  pduBModelId: string;
  pduCModelId?: string; // defaults to pduBModelId under 3-feed-N+1
}

export interface CordEvaluation {
  deviceId: string;
  deviceLabel: string;
  catalogId: string;
  feed: PduSide;
  cordIndex: number;
  plug: PlugType;
  branchId: string;
  outletIndex: number;
  outletSocket: OutletSocketType;
  phase: Phase;
  watts: number;
  amps: number;
  thirdHarmonicAmps: number;
  plugCompatible: boolean;
  samePduViolation: boolean;
  outletCollision: boolean;
  standbyColdRedundancy: boolean;
}

export interface BranchEvaluation {
  pduSide: PduSide;
  branchId: string;
  label: string;
  phase: Phase;
  ratedAmps: number;
  continuousLimitAmps: number; // ratedAmps * 0.80
  twoNCeilingAmps: number; // ratedAmps * 0.40
  deratingFactor: number;
  effectiveTripAmps: number; // ratedAmps * 0.80 * deratingFactor
  totalAmps: number; // Peak tripping fault current if overload-tripped, else steady-state amps
  postTripAmps: number; // Post-convergence current (0A once breaker opens)
  trippedWave?: number; // Cascade wave index (1-based) in which this breaker tripped
  utilizationPct: number; // vs ratedAmps
  continuousPct: number; // vs effectiveTripAmps
  tripped: boolean;
  manuallyTripped: boolean;
  exceeds2NCeiling: boolean;
  severity: LoadSeverity;
  cords: CordEvaluation[];
  outletOccupancy: Record<number, { deviceId: string; cordLabel: string }>;
  outletCollisionCount: number;
}

export interface PduEvaluation {
  side: PduSide;
  spec: PduSpec;
  online: boolean;
  isDeltaTopology: boolean;
  deratingFactor: number;
  thermalDerated: boolean;
  /**
   * For Wye (415V/400V): phase currents I_L1, I_L2, I_L3 (= leg currents).
   * For 208V Delta: exact unbalanced line-conductor phasor magnitudes
   *   |I_L1| = |I_AB - I_CA|, |I_L2| = |I_BC - I_AB|, |I_L3| = |I_CA - I_BC|.
   */
  phaseAmps: Record<Phase, number>;
  /** Raw branch-sum leg currents (I_AB, I_BC, I_CA in Delta; identical to phaseAmps in Wye). */
  branchPhaseAmps: Record<Phase, number>;
  phaseHarmonicAmps: Record<Phase, number>;
  totalAmpsSum: number;
  apparentKva: number;
  avgPhaseAmps: number;
  currentUnbalancePct: number;
  unbalanceSeverity: LoadSeverity;
  fundamentalNeutralAmps: number; // I_F (0 in Delta)
  triplenHarmonicNeutralAmps: number; // I_3N (0 in Delta)
  totalNeutralAmps: number; // I_N (0 in Delta)
  neutralWarning: boolean; // I_N > 0.80 * neutralRatedAmps (always false in Delta)
  neutralPct: number;
  branches: BranchEvaluation[];
  trippedBranches: string[];
  mainOverloaded: boolean;
  mainEffectiveLimitAmps: number;
}

export interface DeviceEvaluation {
  instanceId: string;
  label: string;
  catalogId: string;
  spec: HardwareDeviceSpec;
  uStart: number;
  uHeight: number;
  nominalWatts: number;
  activeWatts: number;
  status: DeviceStatus;
  statusReason: string;
  energizedPsus: number;
  feedAAmps: number;
  feedBAmps: number;
  feedCAmps: number;
  cords: CordEvaluation[];
  hasPlugMismatch: boolean;
  hasSamePduViolation: boolean;
  hasOutletCollision: boolean;
  affectedByTrippedBranch: boolean;
  trippedBranchIds: string[];
}

export interface CascadeWave {
  wave: number;
  trippedBranches: string[]; // e.g. ['A:B1']
  affectedDevices: string[]; // device labels connected to those newly tripped branches
}

export interface RackEvaluation {
  voltageStandard: VoltageStandard;
  vLN: number;
  isDeltaTopology: boolean;
  feedAOnline: boolean;
  feedBOnline: boolean;
  feedCOnline: boolean;
  topologyMode: PowerTopologyMode;
  manualTrippedBranches: string[];
  ambientTempC: number;
  nemaVoltageUnbalancePct: number;
  nemaVoltageWarning: boolean;
  totalNominalWatts: number;
  totalActiveWatts: number;
  pduA: PduEvaluation;
  pduB: PduEvaluation;
  pduC?: PduEvaluation; // Populated when topologyMode === '3-feed-N+1'
  devices: DeviceEvaluation[];
  cascadeWaves: CascadeWave[];
  trippedBranchCount: number;
  plugMismatchCount: number;
  samePduViolationCount: number;
  outletCollisionCount: number;
  hardShutdownCount: number;
  throttledCount: number;
  overallStatus: LoadSeverity;
}

export interface AutoBalanceResult {
  devices: RackDeviceInstance[];
  beforeEval: RackEvaluation;
  afterEval: RackEvaluation;
  solveTimeMs: number;
  solved: boolean;
  strategy: 'csp-backtracking' | 'greedy-swap-refined' | 'partial-best-effort';
  cordsMoved: number;
  message: string;
}

export const SOCKET_ACCEPT_MAP: Record<OutletSocketType, PlugType[]> = {
  C13: ['C13'],
  'C13/C15': ['C13', 'C15'],
  'C13/C15/C19': ['C13', 'C15', 'C19'],
  C19: ['C19'],
  'C19/C21': ['C19', 'C21'],
  'C13/C15/C19/C21': ['C13', 'C15', 'C19', 'C21'],
};

export function isPlugCompatible(plug: PlugType, socket: OutletSocketType): boolean {
  return SOCKET_ACCEPT_MAP[socket].includes(plug);
}

export function isDeltaVoltage(standard: VoltageStandard): boolean {
  return standard === '208V-DELTA';
}

export function getLineToNeutralVoltage(standard: VoltageStandard): number {
  if (standard === '415V-NA') return 240;
  if (standard === '208V-DELTA') return 208;
  return 230;
}

// ---------------------------------------------------------------------------
// Multi-Rack Row / Pod, Shared Upstream Busway / RPP & Workspace Settings
// ---------------------------------------------------------------------------

export type RackRole = 'AI Compute' | 'Storage' | 'Network' | 'Mixed';

export type CableStyle = 'curved' | 'orthogonal' | 'hover-only';

export type UNumberingDirection = 'bottom-up' | 'top-down';

export type TempUnit = 'C' | 'F';

export type MoveDragMode = 'grab' | 'move';

export type WorkspaceTopView = 'row' | 'rack' | 'settings';

export interface WorkspaceSettings {
  theme: 'light' | 'dark';
  /** Pure monochrome by default (false); when true, faults use high-contrast signal red only */
  faultRedAccent: boolean;
  cableStyle: CableStyle;
  uNumbering: UNumberingDirection;
  tempUnit: TempUnit;
  defaultVoltageStandard: VoltageStandard;
  /** NEC 210.20(A) 80% continuous default vs. 100% IEC continuous-rated reference */
  continuousLoadLimitPct: 80 | 100;
  defaultAmbientTempC: number;
}

export interface RackRecord {
  id: string;
  name: string;
  role: RackRole;
  location: string;
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}

export interface BuswayFeedEvaluation {
  side: 'A' | 'B';
  online: boolean;
  ratedAmps: number;
  phaseAmps: Record<Phase, number>;
  phaseHarmonicAmps: Record<Phase, number>;
  apparentKva: number;
  currentUnbalancePct: number;
  unbalanceSeverity: LoadSeverity;
  fundamentalNeutralAmps: number;
  triplenHarmonicNeutralAmps: number;
  totalNeutralAmps: number;
  overloaded: boolean;
}

export interface RowEvaluation {
  rackCount: number;
  buswayAOnline: boolean;
  buswayBOnline: boolean;
  totalNominalWatts: number;
  totalActiveWatts: number;
  totalApparentKva: number;
  buswayA: BuswayFeedEvaluation;
  buswayB: BuswayFeedEvaluation;
  combinedPhaseAmps: Record<Phase, number>;
  rowNeutralAmps: number;
  rowUnbalancePct: number;
  rowUnbalanceSeverity: LoadSeverity;
  totalTrippedBranches: number;
  totalHardShutdowns: number;
  totalThrottled: number;
  affectedRackCount: number;
  rackEvaluations: Record<string, RackEvaluation>;
}

export interface RowAutoBalanceResult {
  racks: RackRecord[];
  beforeRowEval: RowEvaluation;
  afterRowEval: RowEvaluation;
  racksBalanced: number;
  cordsMoved: number;
  solveTimeMs: number;
  message: string;
}

export interface AutoPatchResult {
  devices: RackDeviceInstance[];
  patchedCords: number;
  message: string;
}

