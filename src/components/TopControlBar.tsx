import React, { useTransition } from 'react';
import {
  FileSpreadsheet,
  GitBranch,
  LayoutList,
  Link2,
  Moon,
  Plus,
  Redo2,
  SlidersHorizontal,
  Sun,
  Undo2,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { WorkspaceTopView } from '../types/power';
import { WorkspaceViewMode } from './MobileBottomBar';
import { formatTemperature } from '../engine/rowEngine';
import {
  BreakerClosedIcon,
  BreakerOpenIcon,
  PhaseBalanceIcon,
  WyesimWordmark,
} from './icons/TechnicalIcons';

interface TopControlBarProps {
  viewMode: WorkspaceViewMode;
  onChangeViewMode: (mode: WorkspaceViewMode) => void;
  onOpenTools: () => void;
}

export function TopControlBar({
  viewMode,
  onChangeViewMode,
  onOpenTools,
}: TopControlBarProps) {
  const workspaceView = useRackStore((s) => s.workspaceView);
  const setWorkspaceView = useRackStore((s) => s.setWorkspaceView);
  const racks = useRackStore((s) => s.racks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const setActiveRack = useRackStore((s) => s.setActiveRack);
  const rowEvaluation = useRackStore((s) => s.rowEvaluation);

  const theme = useRackStore((s) => s.theme);
  const toggleTheme = useRackStore((s) => s.toggleTheme);
  const tempUnit = useRackStore((s) => s.settings.tempUnit);
  const config = useRackStore((s) => s.config);
  const evaluation = useRackStore((s) => s.evaluation);
  const toggleFeedA = useRackStore((s) => s.toggleFeedA);
  const setVoltageStandard = useRackStore((s) => s.setVoltageStandard);
  const runAutoBalance = useRackStore((s) => s.runAutoBalance);
  const runRowAutoBalance = useRackStore((s) => s.runRowAutoBalance);
  const openImportModal = useRackStore((s) => s.openImportModal);
  const setAddDeviceOpen = useRackStore((s) => s.setAddDeviceOpen);
  const canUndo = useRackStore((s) => s.canUndo);
  const canRedo = useRackStore((s) => s.canRedo);
  const undo = useRackStore((s) => s.undo);
  const redo = useRackStore((s) => s.redo);
  const shareCurrentRackUrl = useRackStore((s) => s.shareCurrentRackUrl);

  const [, startTransition] = useTransition();

  const activeRack = racks.find((r) => r.id === activeRackId) ?? racks[0];

  const maxUnbalance = Math.max(
    evaluation.pduA.currentUnbalancePct,
    evaluation.pduB.currentUnbalancePct,
    evaluation.pduC?.currentUnbalancePct ?? 0
  );

  const hasFault = evaluation.trippedBranchCount > 0 || evaluation.hardShutdownCount > 0;
  const hasThrottle = !hasFault && evaluation.throttledCount > 0;
  const hasEnvAlert = evaluation.nemaVoltageWarning || config.ambientTempC > 40;

  const handleSwitchView = (next: WorkspaceTopView) => {
    startTransition(() => {
      setWorkspaceView(next);
    });
  };

  return (
    <header className="no-print shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]">
      {/* Primary Single-Row Industrial Header (48px) */}
      <div className="flex h-12 items-center justify-between gap-2 px-2.5 sm:px-4">
        {/* Zone 1: Brand Wordmark + Desktop Breadcrumb / Mobile View Switcher */}
        <div className="flex min-w-0 shrink items-center gap-2 sm:shrink-0">
          <div className="flex shrink-0 items-center" data-testid="brand-logo">
            <WyesimWordmark className="h-[22px] w-auto shrink-0 translate-y-[1px] text-[var(--ink-primary)] sm:h-[25px]" />
          </div>

          {/* Mobile-only compact 3-way view switcher (hidden on md+ where Left Activity Rail is active) */}
          <nav
            aria-label="Mobile workspace views"
            className="inline-flex h-8 shrink-0 items-center rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5 font-mono text-[10px] md:hidden"
          >
            <button
              type="button"
              data-testid="mobile-nav-view-row"
              onClick={() => handleSwitchView('row')}
              aria-current={workspaceView === 'row' ? 'page' : undefined}
              className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-1.5 font-semibold transition-colors ${
                workspaceView === 'row'
                  ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Row
            </button>
            <button
              type="button"
              data-testid="mobile-nav-view-rack"
              onClick={() => handleSwitchView('rack')}
              aria-current={workspaceView === 'rack' ? 'page' : undefined}
              className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-1.5 font-semibold transition-colors ${
                workspaceView === 'rack'
                  ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Rack
            </button>
            <button
              type="button"
              data-testid="mobile-nav-view-settings"
              onClick={() => handleSwitchView('settings')}
              aria-current={workspaceView === 'settings' ? 'page' : undefined}
              className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-1.5 font-semibold transition-colors ${
                workspaceView === 'settings'
                  ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              Cfg
            </button>
          </nav>

          {/* Desktop md+ Swiss Breadcrumb & Active Rack Selector */}
          <div className="hidden items-center gap-2 md:flex">
            <span aria-hidden="true" className="font-mono text-xs text-[var(--border-strong)]">
              /
            </span>
            {workspaceView === 'row' ? (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Row Overview ({racks.length})
              </span>
            ) : workspaceView === 'settings' ? (
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-primary)]">
                Workspace Settings
              </span>
            ) : racks.length > 1 ? (
              <select
                aria-label="Switch active rack"
                data-testid="select-active-rack"
                value={activeRackId}
                onChange={(e) => startTransition(() => setActiveRack(e.target.value, false))}
                className="h-8 max-w-[180px] cursor-pointer truncate rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-2 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                {racks.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="font-mono text-[11px] font-semibold text-[var(--ink-primary)]">
                {activeRack?.name ?? '42U Active Rack'}
              </span>
            )}
          </div>
        </div>

        {/* Zone 2: Clean Unboxed Live Telemetry */}
        <div className="hidden min-w-0 items-center gap-1.5 overflow-hidden font-mono text-[10.5px] tabular-nums text-[var(--ink-muted)] lg:flex xl:gap-2 xl:text-[11px]">
          {workspaceView === 'row' ? (
            <>
              <span className="whitespace-nowrap font-semibold text-[var(--ink-primary)]">
                {(rowEvaluation.totalActiveWatts / 1000).toFixed(1)} kW Row
              </span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">/</span>
              <span className="whitespace-nowrap">
                Unbal {rowEvaluation.rowUnbalancePct.toFixed(1)}%
              </span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">/</span>
              <span
                className={`whitespace-nowrap ${
                  rowEvaluation.totalTrippedBranches > 0 || rowEvaluation.totalHardShutdowns > 0
                    ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 font-bold text-[var(--fault-badge-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {rowEvaluation.totalTrippedBranches > 0 || rowEvaluation.totalHardShutdowns > 0
                  ? '× '
                  : ''}
                {rowEvaluation.totalTrippedBranches} tripped
              </span>
            </>
          ) : (
            <>
              <span className="whitespace-nowrap font-semibold text-[var(--ink-primary)]">
                {(evaluation.totalActiveWatts / 1000).toFixed(1)} kW
              </span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">/</span>
              <span className="whitespace-nowrap">
                {evaluation.isDeltaTopology ? '208V Δ' : `${evaluation.vLN}V`}
              </span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">/</span>
              <span
                className={`whitespace-nowrap ${
                  maxUnbalance > 20
                    ? 'rounded-[8px] bg-[var(--btn-solid-bg)] px-1 font-bold text-[var(--btn-solid-ink)]'
                    : maxUnbalance > 15
                    ? 'font-bold text-[var(--warn-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {maxUnbalance > 20 ? '! ' : maxUnbalance > 15 ? '! ' : ''}
                Unbal {maxUnbalance.toFixed(1)}%
              </span>
              <span aria-hidden="true" className="text-[var(--border-strong)]">/</span>
              <span
                className={`whitespace-nowrap ${
                  hasFault
                    ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 font-bold text-[var(--fault-badge-ink)]'
                    : hasThrottle
                    ? 'rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1 font-bold text-[var(--warn-badge-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {hasFault ? '× ' : hasThrottle ? '! ' : ''}
                {evaluation.trippedBranchCount} tripped
                {evaluation.hardShutdownCount > 0
                  ? ` · ${evaluation.hardShutdownCount} off`
                  : ''}
              </span>
            </>
          )}
        </div>

        {/* Zone 3: Focused Primary Actions (Desktop) / Failover CTA (Mobile) */}
        <div className="flex shrink-0 items-center gap-1.5">
          {/* Desktop Focused Toolbar (Import / Sheet / CMD / Theme live in Left Activity Rail) */}
          <div className="hidden items-center gap-1.5 lg:flex">
            <button
              type="button"
              onClick={() => setAddDeviceOpen(true)}
              data-testid="btn-open-hardware"
              title="Mount Verified Catalog or Custom Hardware"
              className="inline-flex h-8 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-2.5 text-[11px] font-medium text-[var(--ink-primary)] transition-colors hover:border-[var(--ink-primary)]"
            >
              <Plus className="h-3 w-3 text-[var(--ink-muted)]" aria-hidden="true" />
              <span>Hardware</span>
            </button>

            <button
              type="button"
              onClick={() => void shareCurrentRackUrl()}
              data-testid="btn-share-url"
              title="Copy Compressed Shareable URL (?state=z1....)"
              aria-label="Copy Compressed Shareable URL"
              className="inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-muted)] transition-colors hover:border-[var(--ink-primary)] hover:text-[var(--ink-primary)]"
            >
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            {/* Undo / Redo History Controls */}
            <div
              role="group"
              aria-label="History undo and redo"
              className="inline-flex h-8 items-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]"
            >
              <button
                type="button"
                onClick={undo}
                disabled={!canUndo}
                data-testid="btn-undo"
                aria-label="Undo last rack change (Ctrl+Z)"
                title="Undo (Ctrl/Cmd+Z)"
                className="flex h-full w-7 cursor-pointer items-center justify-center text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-inset)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={redo}
                disabled={!canRedo}
                data-testid="btn-redo"
                aria-label="Redo rack change (Ctrl+Shift+Z)"
                title="Redo (Ctrl/Cmd+Shift+Z)"
                className="flex h-full w-7 cursor-pointer items-center justify-center border-l border-[var(--border-hairline)] text-[var(--ink-primary)] transition-colors hover:bg-[var(--bg-inset)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Redo2 className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {/* Voltage Toggle (415V Wye | 400V Wye | 208V Delta) */}
            <div
              role="group"
              aria-label="Distribution voltage standard"
              className="inline-flex h-8 items-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-inset)] p-0.5"
            >
              <button
                type="button"
                onClick={() => setVoltageStandard('415V-NA')}
                className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-2 font-mono text-[10px] font-semibold transition-colors ${
                  config.voltageStandard === '415V-NA'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                415V
              </button>
              <button
                type="button"
                onClick={() => setVoltageStandard('400V-IEC')}
                className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-2 font-mono text-[10px] font-semibold transition-colors ${
                  config.voltageStandard === '400V-IEC'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                400V
              </button>
              <button
                type="button"
                onClick={() => setVoltageStandard('208V-DELTA')}
                data-testid="btn-voltage-208"
                title="208V 3-Phase Delta (208V L-L, No Neutral Conductor)"
                className={`h-full cursor-pointer whitespace-nowrap rounded-[8px] px-2 font-mono text-[10px] font-semibold transition-colors ${
                  config.voltageStandard === '208V-DELTA'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                208V Δ
              </button>
            </div>

            <button
              type="button"
              onClick={() =>
                startTransition(() =>
                  workspaceView === 'row' ? runRowAutoBalance() : runAutoBalance()
                )
              }
              data-testid="btn-auto-balance"
              className="inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 text-[11px] font-semibold text-[var(--btn-solid-ink)] transition-colors hover:bg-[var(--btn-solid-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] focus-visible:ring-offset-1 focus-visible:ring-offset-[var(--bg-surface)]"
            >
              <PhaseBalanceIcon className="h-3.5 w-3.5" />
              <span>{workspaceView === 'row' ? 'Balance Row' : 'Auto-Balance'}</span>
            </button>
          </div>

          {/* Mobile-only Theme Toggle (md+ uses Left Activity Rail) */}
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={
              theme === 'light'
                ? 'Switch to Monochrome Dark theme'
                : 'Switch to Monochrome Light theme'
            }
            className="inline-flex h-[34px] w-[34px] shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] md:hidden"
          >
            {theme === 'light' ? (
              <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            ) : (
              <Sun className="h-3.5 w-3.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={toggleFeedA}
            className={`inline-flex min-h-[34px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2.5 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:hidden ${
              config.feedAOnline
                ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)] hover:opacity-90'
                : 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            }`}
          >
            {config.feedAOnline ? (
              <>
                <BreakerOpenIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Failover A</span>
                <span className="sm:hidden">A×</span>
              </>
            ) : (
              <>
                <BreakerClosedIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden sm:inline">Restore A</span>
                <span className="sm:hidden">A✓</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Mobile-only compact live telemetry strip */}
      <div className="no-scrollbar flex h-7 items-center gap-1.5 overflow-x-auto border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-3 font-mono text-[10.5px] tabular-nums text-[var(--ink-muted)] md:hidden">
        <span className="whitespace-nowrap font-semibold text-[var(--ink-primary)]">
          {(evaluation.totalActiveWatts / 1000).toFixed(1)} kW
        </span>
        <span aria-hidden="true">/</span>
        <span className="whitespace-nowrap">
          {evaluation.isDeltaTopology ? '208V Δ' : `${evaluation.vLN}V`}
        </span>
        <span aria-hidden="true">/</span>
        <span
          className={`whitespace-nowrap ${
            maxUnbalance > 20
              ? 'font-bold text-[var(--ink-primary)]'
              : maxUnbalance > 15
              ? 'font-bold text-[var(--warn-ink)]'
              : 'text-[var(--ink-primary)]'
          }`}
        >
          {maxUnbalance > 15 ? '! ' : ''}
          Unb {maxUnbalance.toFixed(1)}%
        </span>
        <span aria-hidden="true">/</span>
        <span
          className={`whitespace-nowrap ${
            hasFault
              ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1 font-bold text-[var(--fault-badge-ink)]'
              : hasThrottle
              ? 'font-bold text-[var(--warn-ink)]'
              : 'text-[var(--ink-primary)]'
          }`}
        >
          {hasFault ? '× ' : hasThrottle ? '! ' : ''}
          {evaluation.trippedBranchCount} trip
          {evaluation.hardShutdownCount > 0
            ? ` · ${evaluation.hardShutdownCount} off`
            : ''}
        </span>
      </div>

      {/* Tablet single-row toolbar (md to < lg) */}
      {workspaceView === 'rack' && (
        <div className="hidden h-10 items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 md:flex lg:hidden">
          <div className="flex items-center gap-2">
            <div
              role="group"
              aria-label="View mode"
              className="inline-flex rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5"
            >
              <button
                type="button"
                onClick={() => onChangeViewMode('rack')}
                aria-pressed={viewMode === 'rack'}
                className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  viewMode === 'rack'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <LayoutList className="h-3 w-3" aria-hidden="true" />
                Rack
              </button>
              <button
                type="button"
                onClick={() => onChangeViewMode('map')}
                aria-pressed={viewMode === 'map'}
                className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[11px] font-semibold transition-colors ${
                  viewMode === 'map'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <GitBranch className="h-3 w-3" aria-hidden="true" />
                42U Bay
              </button>
            </div>

            <button
              type="button"
              onClick={runAutoBalance}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 py-1 text-[11px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
            >
              <PhaseBalanceIcon className="h-3 w-3" />
              Auto-Balance
            </button>

            <button
              type="button"
              onClick={() => openImportModal('bom')}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              <FileSpreadsheet className="h-3 w-3 text-[var(--ink-muted)]" aria-hidden="true" />
              Import
            </button>

            <button
              type="button"
              onClick={() => setAddDeviceOpen(true)}
              className="inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              <Plus className="h-3 w-3 text-[var(--ink-muted)]" aria-hidden="true" />
              Hardware
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenTools}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              hasEnvAlert
                ? 'border-[var(--warn-border)] bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
            }`}
          >
            <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
            <span>{hasEnvAlert ? '! ' : ''}Controls</span>
            <span className="font-mono tabular-nums text-[var(--ink-muted)]">
              · {formatTemperature(config.ambientTempC, tempUnit)}
            </span>
          </button>
        </div>
      )}
    </header>
  );
}
