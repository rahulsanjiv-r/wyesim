import { makeSnapshot, MAX_HISTORY, pushHistory } from '../rackHelpers';
import { HistorySlice, SliceCreator, syncActiveRackState } from './types';

export function createHistorySlice(): SliceCreator<HistorySlice> {
  return (set, get) => ({
    past: [],
    future: [],
    canUndo: false,
    canRedo: false,

    undo: () => {
      const state = get();
      if (state.past.length === 0) return;
      const previous = state.past[state.past.length - 1];
      const nextPast = state.past.slice(0, -1);
      const nextFuture = [makeSnapshot(state.config, state.devices), ...state.future].slice(
        0,
        MAX_HISTORY
      );
      set({
        ...syncActiveRackState(state, previous.devices, previous.config),
        past: nextPast,
        future: nextFuture,
        canUndo: nextPast.length > 0,
        canRedo: true,
        lastBalanceDiff: null,
        statusBanner: { tone: 'info', text: 'Reverted previous rack change.' },
      });
    },

    redo: () => {
      const state = get();
      if (state.future.length === 0) return;
      const [nextSnapshot, ...restFuture] = state.future;
      const nextPast = pushHistory(state.past, state.config, state.devices);
      set({
        ...syncActiveRackState(state, nextSnapshot.devices, nextSnapshot.config),
        past: nextPast,
        future: restFuture,
        canUndo: true,
        canRedo: restFuture.length > 0,
        lastBalanceDiff: null,
        statusBanner: { tone: 'info', text: 'Reapplied rack change.' },
      });
    },
  });
}
