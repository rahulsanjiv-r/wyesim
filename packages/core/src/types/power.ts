export type VoltageStandard =
  | '415V-NA'
  | '400V-IEC'
  | '208V-DELTA'
  | '1P-120V'
  | '1P-230V';

export type ComplianceProfile = 'NEC_80' | 'IEC_100' | 'BS7671' | 'IS732';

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
  failoverLoadFactor: number;
  defaultThirdHarmonicRatio: number;
  schemaVersion?: string;
  datasheetUrl?: string;
  isCustom?: boolean;
  notes: string;
}

export interface PduBranchSpec {
  id: string;
  label: string;
  phase: Phase;
  ratedAmps: number;
  outletCount: number;
  outletTypes: OutletSocketType[];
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
  outletIndex: number;
}

export interface RackDeviceInstance {
  instanceId: string;
  catalogId: string;
  label: string;
  uStart: number;
  loadMode: ServerPowerMode;
  customWatts?: number;
  thirdHarmonicRatio?: number;
  feedA: OutletAssignment[];
  feedB: OutletAssignment[];
  feedC?: OutletAssignment[];
}

export interface SimulationConfig {
  voltageStandard: VoltageStandard;
  feedAOnline: boolean;
  feedBOnline?: boolean;
  feedCOnline?: boolean;
  topologyMode?: PowerTopologyMode;
  trippedBranchOverrides?: string[];
  ambientTempC: number;
  thirdHarmonicOverride: number | null;
  nemaVoltageUnbalancePct: number;
  pduAModelId: string;
  pduBModelId: string;
  pduCModelId?: string;
  /** Regional continuous-load standard (defaults to NEC_80 for backward compatibility) */
  complianceProfile?: ComplianceProfile;
  /** Cable ambient/grouping derating factor for IEC_100 / BS7671 / IS732 (defaults to 1.0) */
  cableDeratingFactor?: number;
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
  continuousLimitAmps: number;
  twoNCeilingAmps: number;
  deratingFactor: number;
  effectiveTripAmps: number;
  totalAmps: number;
  postTripAmps: number;
  trippedWave?: number;
  utilizationPct: number;
  continuousPct: number;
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
  phaseAmps: Record<Phase, number>;
  branchPhaseAmps: Record<Phase, number>;
  phaseHarmonicAmps: Record<Phase, number>;
  totalAmpsSum: number;
  apparentKva: number;
  avgPhaseAmps: number;
  currentUnbalancePct: number;
  unbalanceSeverity: LoadSeverity;
  fundamentalNeutralAmps: number;
  triplenHarmonicNeutralAmps: number;
  totalNeutralAmps: number;
  neutralWarning: boolean;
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
  trippedBranches: string[];
  affectedDevices: string[];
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
  pduC?: PduEvaluation;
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

export function isSinglePhaseVoltage(standard: VoltageStandard): boolean {
  return standard === '1P-120V' || standard === '1P-230V';
}

export function getLineToNeutralVoltage(standard: VoltageStandard): number {
  if (standard === '415V-NA') return 240;
  if (standard === '208V-DELTA') return 208;
  if (standard === '1P-120V') return 120;
  return 230;
}

export type RackRole = 'AI Compute' | 'Storage' | 'Network' | 'Mixed';

export type CableStyle = 'curved' | 'orthogonal' | 'hover-only';

export type UNumberingDirection = 'bottom-up' | 'top-down';

export type TempUnit = 'C' | 'F';

export type MoveDragMode = 'grab' | 'move';

export type WorkspaceTopView = 'row' | 'rack' | 'settings';

export interface WorkspaceSettings {
  theme: 'light' | 'dark';
  faultRedAccent: boolean;
  cableStyle: CableStyle;
  uNumbering: UNumberingDirection;
  tempUnit: TempUnit;
  defaultVoltageStandard: VoltageStandard;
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
