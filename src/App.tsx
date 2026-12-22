import React from 'react';
import { X } from 'lucide-react';
import { TopControlBar } from './components/TopControlBar';
import { ActivityRail } from './components/ActivityRail';
import { FtueScenarioRail } from './components/FtueScenarioRail';
import { RackWorkbench } from './components/RackWorkbench';
import { RowOverview } from './components/RowOverview';
import { SettingsView } from './components/SettingsView';
import { FaultInjectionBar } from './components/FaultInjectionBar';
import { MobileRackView } from './components/MobileRackView';
import { MobileBottomBar, WorkspaceViewMode } from './components/MobileBottomBar';
import { ToolsSheet } from './components/ToolsSheet';
import { DetailInspector } from './components/DetailInspector';
import { BomImportModal } from './components/BomImportModal';
import { AddDeviceModal } from './components/AddDeviceModal';
import { CommandPalette } from './components/CommandPalette';
import { CommissioningSheetModal } from './components/CommissioningSheetModal';
import { useRackStore } from './store/useRackStore';

function getInitialViewMode(): WorkspaceViewMode {
  if (typeof window !== 'undefined' && window.innerWidth < 768) {
    return 'rack';
  }
  return 'map';
}

export default function App() {
  const workspaceView = useRackStore((s) => s.workspaceView);
  const statusBanner = useRackStore((s) => s.statusBanner);
  const clearBanner = useRackStore((s) => s.clearBanner);
  const config = useRackStore((s) => s.config);
  const evaluation = useRackStore((s) => s.evaluation);
  const theme = useRackStore((s) => s.theme);
  const faultRedAccent = useRackStore((s) => s.faultRedAccent);
  const runAutoBalance = useRackStore((s) => s.runAutoBalance);
  const setAddDeviceOpen = useRackStore((s) => s.setAddDeviceOpen);
  const setMoveMode = useRackStore((s) => s.setMoveMode);
  const autoPatchSelectedDevice = useRackStore((s) => s.autoPatchSelectedDevice);
  const undo = useRackStore((s) => s.undo);
  const redo = useRackStore((s) => s.redo);
  const hydrateFromUrlAsync = useRackStore((s) => s.hydrateFromUrlAsync);

  const [viewMode, setViewMode] = React.useState<WorkspaceViewMode>(getInitialViewMode);
  const [toolsOpen, setToolsOpen] = React.useState(false);

  // Hydrate deflate-raw compressed shareable URLs (?state=z1....) on mount
  React.useEffect(() => {
    void hydrateFromUrlAsync();
  }, [hydrateFromUrlAsync]);

  // Global keyboard shortcuts: Undo/Redo + KiCad/Blender Tactile Rack Hotkeys (G / M / O)
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          redo();
        } else {
          undo();
        }
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (workspaceView === 'rack') {
        if (key === 'g') {
          e.preventDefault();
          setMoveMode('grab');
        } else if (key === 'm') {
          e.preventDefault();
          setMoveMode('move');
        } else if (key === 'o') {
          e.preventDefault();
          autoPatchSelectedDevice();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [autoPatchSelectedDevice, redo, setMoveMode, undo, workspaceView]);

  // Sync theme & optional Signal Red Fault Accent classes on <html>
  React.useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  React.useEffect(() => {
    document.documentElement.classList.toggle('fault-accent', faultRedAccent);
  }, [faultRedAccent]);

  // Force 42U Commissioning Bay when resizing up to desktop (lg+)
  const [isDesktop, setIsDesktop] = React.useState(
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );

  React.useEffect(() => {
    const mqDesktop = window.matchMedia('(min-width: 1024px)');
    const mqMobile = window.matchMedia('(max-width: 767px)');
    const onDesktopChange = (e: MediaQueryListEvent) => setIsDesktop(e.matches);
    const onMobileChange = (e: MediaQueryListEvent) => {
      if (e.matches) setViewMode('rack');
    };
    setIsDesktop(mqDesktop.matches);
    if (mqMobile.matches) setViewMode('rack');
    mqDesktop.addEventListener('change', onDesktopChange);
    mqMobile.addEventListener('change', onMobileChange);
    return () => {
      mqDesktop.removeEventListener('change', onDesktopChange);
      mqMobile.removeEventListener('change', onMobileChange);
    };
  }, []);

  const showRackCards = !isDesktop && viewMode === 'rack';
  const hasEnvAlert = evaluation.nemaVoltageWarning || config.ambientTempC > 40;

  const showBanner =
    statusBanner !== null &&
    !(
      workspaceView === 'rack' &&
      (statusBanner.tone === 'error' || statusBanner.tone === 'warning') &&
      (evaluation.trippedBranchCount > 0 ||
        evaluation.hardShutdownCount > 0 ||
        evaluation.throttledCount > 0)
    );

  const bannerToneClass =
    statusBanner?.tone === 'error'
      ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
      : statusBanner?.tone === 'warning'
      ? 'border-[var(--warn-border)] bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
      : statusBanner?.tone === 'success'
      ? 'border-[var(--ok-border)] bg-[var(--ok-surface-bg)] text-[var(--ok-surface-ink)]'
      : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]';

  const bannerGlyph =
    statusBanner?.tone === 'error'
      ? '×'
      : statusBanner?.tone === 'warning'
      ? '!'
      : statusBanner?.tone === 'success'
      ? '✓'
      : '·';

  return (
    <div className="flex h-[100dvh] w-screen flex-col overflow-hidden bg-[var(--bg-canvas)] text-[var(--ink-primary)]">
      <TopControlBar
        viewMode={viewMode}
        onChangeViewMode={setViewMode}
        onOpenTools={() => setToolsOpen(true)}
      />

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <ActivityRail />

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {workspaceView === 'rack' && <FtueScenarioRail />}

          {showBanner && statusBanner && (
            <div
              role="status"
              className={`flex shrink-0 items-center justify-between gap-3 border-b px-3.5 py-1 font-mono text-[11px] sm:px-4 lg:px-5 ${bannerToneClass}`}
            >
              <span className="flex min-w-0 items-center gap-2 leading-snug text-pretty">
                <span
                  aria-hidden="true"
                  className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[1px] font-bold ${
                    statusBanner.tone === 'error'
                      ? 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                      : statusBanner.tone === 'warning'
                      ? 'border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] text-[var(--warn-badge-ink)]'
                      : 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                  }`}
                >
                  {bannerGlyph}
                </span>
                <span className="min-w-0">{statusBanner.text}</span>
              </span>
              <button
                type="button"
                onClick={clearBanner}
                aria-label="Dismiss notification"
                className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[1px] opacity-80 hover:bg-[var(--bg-inset)] hover:opacity-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <main className="relative flex min-h-0 flex-1 overflow-hidden">
            {workspaceView === 'row' ? (
              <RowOverview />
            ) : workspaceView === 'settings' ? (
              <SettingsView />
            ) : (
              <>
                {showRackCards ? <MobileRackView /> : <RackWorkbench />}
                <DetailInspector />
              </>
            )}
          </main>

          {workspaceView === 'rack' && <FaultInjectionBar />}
        </div>
      </div>

      {workspaceView === 'rack' && (
        <MobileBottomBar
          viewMode={viewMode}
          onChangeViewMode={setViewMode}
          onAutoBalance={runAutoBalance}
          onOpenAdd={() => setAddDeviceOpen(true)}
          onOpenTools={() => setToolsOpen(true)}
          hasEnvAlert={hasEnvAlert}
        />
      )}

      <ToolsSheet open={toolsOpen} onClose={() => setToolsOpen(false)} />
      <CommandPalette />
      <BomImportModal />
      <AddDeviceModal />
      <CommissioningSheetModal />
    </div>
  );
}
