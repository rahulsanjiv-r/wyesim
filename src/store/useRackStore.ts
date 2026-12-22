import { create } from 'zustand';
import {
  findFreeUStart,
  HistorySnapshot,
  hydrateInitialRackState,
  ThemeMode,
} from './rackHelpers';
import { createInitialRowRacks } from '../engine/rowEngine';
import { createDeviceSlice } from './slices/deviceSlice';
import { createFaultSlice } from './slices/faultSlice';
import { createHistorySlice } from './slices/historySlice';
import { createInteroperabilitySlice } from './slices/interoperabilitySlice';
import { createPduSlice } from './slices/pduSlice';
import { createRowSlice } from './slices/rowSlice';
import {
  AutoBalanceDiff,
  FaultScenario,
  FtueStep,
  ImportModalTab,
  RackStoreState,
  SelectedEntity,
} from './slices/types';
import { createUiSlice } from './slices/uiSlice';

export { findFreeUStart };
export type {
  AutoBalanceDiff,
  FaultScenario,
  FtueStep,
  HistorySnapshot,
  ImportModalTab,
  RackStoreState,
  SelectedEntity,
  ThemeMode,
};

const hydrated = hydrateInitialRackState();
const initialRacks = createInitialRowRacks({
  config: hydrated.config,
  devices: hydrated.devices,
});
const activeInitialRack = initialRacks[0];

const initialBanner = hydrated.hydratedFromUrl
  ? {
      tone: 'info' as const,
      text: `Loaded shared rack configuration from URL (${hydrated.devices.length} devices).`,
    }
  : null;

/**
 * Modular Zustand store composed from seven domain-isolated slices:
 * Device, Fault & Topology, PDU & Solver, Multi-Rack Row/Busway, History, UI/Settings, and Interoperability.
 */
export const useRackStore = create<RackStoreState>()((...args) => ({
  ...createDeviceSlice({
    devices: activeInitialRack.devices,
    customSpecs: hydrated.customSpecs,
  })(...args),
  ...createFaultSlice({
    config: activeInitialRack.config,
    devices: activeInitialRack.devices,
  })(...args),
  ...createPduSlice()(...args),
  ...createRowSlice({
    racks: initialRacks,
    activeRackId: activeInitialRack.id,
  })(...args),
  ...createHistorySlice()(...args),
  ...createUiSlice(initialBanner)(...args),
  ...createInteroperabilitySlice()(...args),
}));
