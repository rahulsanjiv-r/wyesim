import React from 'react';
import {
  GitBranch,
  LayoutList,
  Plus,
  SlidersHorizontal,
} from 'lucide-react';
import { PhaseBalanceIcon } from './icons/TechnicalIcons';

export type WorkspaceViewMode = 'rack' | 'map';

interface MobileBottomBarProps {
  viewMode: WorkspaceViewMode;
  onChangeViewMode: (mode: WorkspaceViewMode) => void;
  onAutoBalance: () => void;
  onOpenAdd: () => void;
  onOpenTools: () => void;
  hasEnvAlert: boolean;
}

export function MobileBottomBar({
  viewMode,
  onChangeViewMode,
  onAutoBalance,
  onOpenAdd,
  onOpenTools,
  hasEnvAlert,
}: MobileBottomBarProps) {
  return (
    <nav
      aria-label="Mobile workspace actions"
      className="no-print grid shrink-0 grid-cols-4 divide-x divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] md:hidden pb-[env(safe-area-inset-bottom)]"
    >
      <button
        type="button"
        onClick={() => onChangeViewMode(viewMode === 'rack' ? 'map' : 'rack')}
        aria-pressed={viewMode === 'map'}
        className={`flex h-13 cursor-pointer flex-col items-center justify-center gap-0.5 font-mono text-[10px] font-semibold transition-colors ${
          viewMode === 'map'
            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            : 'text-[var(--ink-primary)] active:bg-[var(--bg-inset)]'
        }`}
      >
        {viewMode === 'rack' ? (
          <>
            <GitBranch className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>42U Bay</span>
          </>
        ) : (
          <>
            <LayoutList className="h-[18px] w-[18px]" aria-hidden="true" />
            <span>Rack</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={onAutoBalance}
        className="flex h-13 cursor-pointer flex-col items-center justify-center gap-0.5 bg-[var(--bg-surface-alt)] font-mono text-[10px] font-bold text-[var(--ink-primary)] transition-colors active:bg-[var(--btn-solid-bg)] active:text-[var(--btn-solid-ink)]"
      >
        <PhaseBalanceIcon className="h-[18px] w-[18px]" />
        <span>Balance</span>
      </button>

      <button
        type="button"
        onClick={onOpenAdd}
        className="flex h-13 cursor-pointer flex-col items-center justify-center gap-0.5 font-mono text-[10px] font-semibold text-[var(--ink-primary)] transition-colors active:bg-[var(--bg-inset)]"
      >
        <Plus className="h-[18px] w-[18px]" aria-hidden="true" />
        <span>Mount</span>
      </button>

      <button
        type="button"
        onClick={onOpenTools}
        className="flex h-13 cursor-pointer flex-col items-center justify-center gap-0.5 font-mono text-[10px] font-semibold text-[var(--ink-primary)] transition-colors active:bg-[var(--bg-inset)]"
      >
        <SlidersHorizontal className="h-[18px] w-[18px]" aria-hidden="true" />
        <span>{hasEnvAlert ? '! Settings' : 'Settings'}</span>
      </button>
    </nav>
  );
}
