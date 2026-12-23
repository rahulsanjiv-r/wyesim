import React, { useTransition } from 'react';
import {
  Command,
  FileCheck2,
  FileSpreadsheet,
  Layers,
  Moon,
  Package,
  SlidersHorizontal,
  Sun,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { WorkspaceTopView } from '../types/power';
import { NetboxRackIcon } from './icons/TechnicalIcons';

interface RailButtonProps {
  active?: boolean;
  label: string;
  title: string;
  testId?: string;
  badge?: string | number;
  ariaCurrent?: 'page' | undefined;
  ariaPressed?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

function RailButton({
  active = false,
  label,
  title,
  testId,
  badge,
  ariaCurrent,
  ariaPressed,
  onClick,
  children,
}: RailButtonProps) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      title={title}
      aria-label={`${badge !== undefined ? `${badge} ` : ''}${label}: ${title}`}
      aria-current={ariaCurrent}
      aria-pressed={ariaPressed}
      className={`group relative flex h-12 w-full cursor-pointer flex-col items-center justify-center gap-0.5 border-l-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ink-primary)] ${
        active
          ? 'border-l-[var(--ink-primary)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
          : 'border-l-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-surface-alt)] hover:text-[var(--ink-primary)]'
      }`}
    >
      <span
        className={`relative flex h-6 w-6 items-center justify-center rounded-[8px] transition-colors ${
          active
            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            : 'text-current'
        }`}
      >
        {children}
        {badge !== undefined && (
          <span
            aria-hidden="true"
            className={`absolute -top-1.5 -right-2 rounded-[6px] border px-1 font-mono text-[8px] font-bold leading-[11px] tabular-nums ${
              active
                ? 'border-[var(--ink-primary)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-inset)] text-[var(--ink-primary)]'
            }`}
          >
            {badge}
          </span>
        )}
      </span>{' '}
      <span className="font-mono text-[8.5px] font-semibold uppercase tracking-[0.04em] leading-none">
        {label}
      </span>
    </button>
  );
}

export function ActivityRail() {
  const workspaceView = useRackStore((s) => s.workspaceView);
  const setWorkspaceView = useRackStore((s) => s.setWorkspaceView);
  const racksCount = useRackStore((s) => s.racks.length);
  const hardwareDockOpen = useRackStore((s) => s.hardwareDockOpen);
  const setHardwareDockOpen = useRackStore((s) => s.setHardwareDockOpen);
  const openImportModal = useRackStore((s) => s.openImportModal);
  const setCommissioningSheetOpen = useRackStore((s) => s.setCommissioningSheetOpen);
  const setCommandPaletteOpen = useRackStore((s) => s.setCommandPaletteOpen);
  const theme = useRackStore((s) => s.theme);
  const toggleTheme = useRackStore((s) => s.toggleTheme);

  const [, startTransition] = useTransition();

  const switchView = (next: WorkspaceTopView) => {
    startTransition(() => {
      setWorkspaceView(next);
    });
  };

  const handleToggleCatalog = () => {
    if (workspaceView !== 'rack') {
      startTransition(() => {
        setWorkspaceView('rack');
        setHardwareDockOpen(true);
      });
      return;
    }
    setHardwareDockOpen(!hardwareDockOpen);
  };

  return (
    <aside
      data-testid="activity-rail"
      aria-label="Primary workspace navigation"
      className="no-print hidden w-[52px] shrink-0 flex-col justify-between border-r border-[var(--border-hairline)] bg-[var(--bg-surface)] py-1.5 select-none md:flex"
    >
      {/* Top Primary Views & Commissioning Tools */}
      <nav aria-label="Workspace views" className="flex flex-col gap-0.5">
        <RailButton
          testId="nav-view-row"
          active={workspaceView === 'row'}
          ariaCurrent={workspaceView === 'row' ? 'page' : undefined}
          label="ROW"
          badge={racksCount}
          title={`Row Overview (${racksCount} racks)`}
          onClick={() => switchView('row')}
        >
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>

        <RailButton
          testId="nav-view-rack"
          active={workspaceView === 'rack'}
          ariaCurrent={workspaceView === 'rack' ? 'page' : undefined}
          label="42U"
          title="Active 42U Rack Workbench"
          onClick={() => switchView('rack')}
        >
          <NetboxRackIcon className="h-3.5 w-3.5" />
        </RailButton>

        <div
          aria-hidden="true"
          className="mx-2.5 my-1 h-px bg-[var(--border-hairline)]"
        />

        <RailButton
          testId="rail-toggle-catalog"
          active={workspaceView === 'rack' && hardwareDockOpen}
          ariaPressed={workspaceView === 'rack' && hardwareDockOpen}
          label="CAT"
          title={
            workspaceView === 'rack' && hardwareDockOpen
              ? 'Collapse Drag-and-Drop Hardware Catalog'
              : 'Open Drag-and-Drop Hardware Catalog'
          }
          onClick={handleToggleCatalog}
        >
          <Package className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>

        <RailButton
          testId="btn-open-import"
          label="IMP"
          title="Import BOM / CSV, NetBox Rack YAML, or Telemetry"
          onClick={() => openImportModal('bom')}
        >
          <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>

        <RailButton
          testId="btn-commissioning-sheet"
          label="SHEET"
          title="Open Printable Commissioning & Patching Sheet"
          onClick={() => setCommissioningSheetOpen(true)}
        >
          <FileCheck2 className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>
      </nav>

      {/* Bottom Workspace Utilities */}
      <div className="flex flex-col gap-0.5 border-t border-[var(--border-hairline)] pt-1.5">
        <RailButton
          testId="rail-open-command"
          label="CMD"
          title="Open Command Palette (⌘K / Ctrl+K)"
          onClick={() => setCommandPaletteOpen(true)}
        >
          <Command className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>

        <RailButton
          testId="btn-theme-toggle"
          label={theme === 'light' ? 'DARK' : 'LIGHT'}
          title={
            theme === 'light'
              ? 'Switch to Monochrome Dark theme'
              : 'Switch to Monochrome Light theme'
          }
          onClick={toggleTheme}
        >
          {theme === 'light' ? (
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <Sun className="h-3.5 w-3.5" aria-hidden="true" />
          )}
        </RailButton>

        <RailButton
          testId="nav-view-settings"
          active={workspaceView === 'settings'}
          ariaCurrent={workspaceView === 'settings' ? 'page' : undefined}
          label="CFG"
          title="Workspace Settings & Theme Preferences"
          onClick={() => switchView('settings')}
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
        </RailButton>
      </div>
    </aside>
  );
}
