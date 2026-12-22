import { RackDeviceInstance, SimulationConfig } from '../types/power';

export interface DemoPreset {
  id: string;
  name: string;
  summary: string;
  config: SimulationConfig;
  devices: RackDeviceInstance[];
}

/**
 * Default Demo Preset: Unbalanced high-density AI rack that appears safe in
 * Normal mode (or looks fine on total PDU kVA), then triggers a cascading
 * branch trip on Feed B during Feed A loss alongside DGX H100 hard shutdown
 * and Dell XE9680 GPU Power Brake behaviors.
 */
export const DEMO_UNBALANCED_PRESET: DemoPreset = {
  id: 'ai-failover-demo',
  name: 'Unbalanced AI Rack (Trips on Failover)',
  summary:
    'Loads 1× Supermicro 8125GS, 1× Dell XE9680, 1× DGX H100, storage & switches. Feed B Branch 1 trips crimson under N-1 until Auto-Balance redistributes cords.',
  config: {
    voltageStandard: '415V-NA',
    feedAOnline: true,
    ambientTempC: 38,
    thirdHarmonicOverride: null,
    nemaVoltageUnbalancePct: 0.6,
    pduAModelId: 'apc-apdu11450me',
    pduBModelId: 'apc-apdu11450me',
  },
  devices: [
    {
      instanceId: 'srv-sm-1',
      catalogId: 'sm-8125gs',
      label: 'Supermicro 8125GS #1',
      uStart: 1,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.16,
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B3', outletIndex: 3 },
      ],
      // Deliberately overloaded onto B1 (L1) so N-1 trips B1 while PDU B kVA looks moderate
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 5 },
      ],
    },
    {
      instanceId: 'srv-dgx-1',
      catalogId: 'dgx-h100',
      label: 'NVIDIA DGX H100 #1',
      uStart: 10,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.12,
      feedA: [
        { pduSide: 'A', branchId: 'B4', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B5', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B6', outletIndex: 3 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B3', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B5', outletIndex: 3 },
      ],
    },
    {
      instanceId: 'srv-xe-1',
      catalogId: 'dell-xe9680',
      label: 'Dell XE9680 #1',
      uStart: 19,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.14,
      feedA: [
        { pduSide: 'A', branchId: 'B4', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B5', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B6', outletIndex: 4 },
      ],
      // Shares B1 on Feed B + uses C21 hybrid outlets on APC APDU11450ME
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 6 },
        { pduSide: 'B', branchId: 'B4', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B4', outletIndex: 4 },
      ],
    },
    {
      instanceId: 'str-f710-1',
      catalogId: 'dell-f710',
      label: 'PowerScale F710 #1',
      uStart: 27,
      loadMode: 'max',
      thirdHarmonicRatio: 0.18,
      feedA: [{ pduSide: 'A', branchId: 'B4', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B1', outletIndex: 0 }],
    },
    {
      instanceId: 'net-qm-1',
      catalogId: 'nv-qm9700',
      label: 'NVIDIA QM9700 IB',
      uStart: 30,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.16,
      feedA: [{ pduSide: 'A', branchId: 'B5', outletIndex: 5 }],
      feedB: [{ pduSide: 'B', branchId: 'B2', outletIndex: 0 }],
    },
    {
      instanceId: 'net-sn-1',
      catalogId: 'nv-sn5600',
      label: 'NVIDIA SN5600 Eth',
      uStart: 33,
      loadMode: 'typical',
      thirdHarmonicRatio: 0.16,
      feedA: [{ pduSide: 'A', branchId: 'B6', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B3', outletIndex: 0 }],
    },
  ],
};

export const HARMONIC_HOT_AISLE_PRESET: DemoPreset = {
  id: 'hot-aisle-harmonics',
  name: 'Legacy Bank-Phased + 55°C Hot Aisle',
  summary:
    'Demonstrates thermal-magnetic breaker derating at 55°C (13.6A ceiling) and elevated 3rd harmonic neutral current I_N.',
  config: {
    voltageStandard: '400V-IEC',
    feedAOnline: true,
    ambientTempC: 55,
    thirdHarmonicOverride: 0.35,
    nemaVoltageUnbalancePct: 1.4,
    pduAModelId: 'legacy-banked-60a',
    pduBModelId: 'legacy-banked-60a',
  },
  devices: [
    {
      instanceId: 'srv-xe-ha1',
      catalogId: 'dell-xe9680',
      label: 'Dell XE9680 #1',
      uStart: 2,
      loadMode: 'max',
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'A', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 3 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 3 },
        { pduSide: 'B', branchId: 'B1', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B2', outletIndex: 3 },
      ],
    },
    {
      instanceId: 'srv-sm-ha1',
      catalogId: 'sm-8125gs',
      label: 'Supermicro 8125GS #1',
      uStart: 10,
      loadMode: 'typical',
      feedA: [
        { pduSide: 'A', branchId: 'B1', outletIndex: 5 },
        { pduSide: 'A', branchId: 'B2', outletIndex: 4 },
        { pduSide: 'A', branchId: 'B3', outletIndex: 3 },
      ],
      feedB: [
        { pduSide: 'B', branchId: 'B1', outletIndex: 5 },
        { pduSide: 'B', branchId: 'B2', outletIndex: 4 },
        { pduSide: 'B', branchId: 'B3', outletIndex: 3 },
      ],
    },
    {
      instanceId: 'srv-r760-ha1',
      catalogId: 'dell-r760xa',
      label: 'Dell R760xa #1',
      uStart: 20,
      loadMode: 'max',
      feedA: [{ pduSide: 'A', branchId: 'B5', outletIndex: 3 }],
      feedB: [{ pduSide: 'B', branchId: 'B5', outletIndex: 3 }],
    },
    {
      instanceId: 'net-sn-ha1',
      catalogId: 'nv-sn5600',
      label: 'NVIDIA SN5600 Eth',
      uStart: 38,
      loadMode: 'max',
      feedA: [{ pduSide: 'A', branchId: 'B4', outletIndex: 0 }],
      feedB: [{ pduSide: 'B', branchId: 'B4', outletIndex: 0 }],
    },
  ],
};

export const DEMO_PRESETS: DemoPreset[] = [
  DEMO_UNBALANCED_PRESET,
  HARMONIC_HOT_AISLE_PRESET,
];
