import React, { useEffect } from 'react';
import { FileSpreadsheet, Moon, Printer, RotateCcw, Sun, X } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { DEMO_PRESETS } from '../data/presets';
import { formatTemperature } from '../engine/rowEngine';
import { HarmonicWaveIcon, NetboxRackIcon } from './icons/TechnicalIcons';

interface ToolsSheetProps {
  open: boolean;
  onClose: () => void;
}

export function ToolsSheet({ open, onClose }: ToolsSheetProps) {
  const theme = useRackStore((s) => s.theme);
  const setTheme = useRackStore((s) => s.setTheme);
  const faultRedAccent = useRackStore((s) => s.faultRedAccent);
  const toggleFaultRedAccent = useRackStore((s) => s.toggleFaultRedAccent);
  const tempUnit = useRackStore((s) => s.settings.tempUnit);
  const config = useRackStore((s) => s.config);
  const evaluation = useRackStore((s) => s.evaluation);
  const loadPreset = useRackStore((s) => s.loadPreset);
  const setFaultScenario = useRackStore((s) => s.setFaultScenario);
  const setTopologyMode = useRackStore((s) => s.setTopologyMode);
  const setVoltageStandard = useRackStore((s) => s.setVoltageStandard);
  const setAmbientTempC = useRackStore((s) => s.setAmbientTempC);
  const setThirdHarmonicOverride = useRackStore((s) => s.setThirdHarmonicOverride);
  const setNemaVoltageUnbalancePct = useRackStore((s) => s.setNemaVoltageUnbalancePct);
  const openImportModal = useRackStore((s) => s.openImportModal);
  const setCommissioningSheetOpen = useRackStore((s) => s.setCommissioningSheetOpen);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const activeScenario = !evaluation.feedAOnline
    ? 'feed-a-loss'
    : !evaluation.feedBOnline
    ? 'feed-b-loss'
    : 'normal';
  const topology = config.topologyMode ?? '2N';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tools-sheet-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        data-testid="settings-modal"
        className="flex max-h-[88dvh] w-full flex-col rounded-t-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] overflow-hidden surface-panel sm:max-w-lg sm:rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="mx-auto mt-2 h-1 w-10 rounded-[6px] bg-[var(--border-strong)] sm:hidden"
          aria-hidden="true"
        />

        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-5 py-3">
          <h2 id="tools-sheet-title" className="text-sm font-bold tracking-tight">
            Settings &amp; Facility Controls
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Display & Monochrome Appearance Settings */}
          <div className="space-y-3 border-b border-[var(--border-hairline)] pb-4">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Display Settings
            </div>

            <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
              <button
                type="button"
                onClick={() => setTheme('light')}
                aria-pressed={theme === 'light'}
                className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
                  theme === 'light'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                Light Monochrome
              </button>
              <button
                type="button"
                onClick={() => setTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
                  theme === 'dark'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                Dark Monochrome
              </button>
            </div>

            <div className="flex items-center justify-between gap-3 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-3 py-2.5">
              <div className="min-w-0">
                <div className="font-mono text-[11px] font-bold text-[var(--ink-primary)]">
                  Signal Red for Faults Only
                </div>
                <div className="mt-0.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                  On by default. Keeps nominal UI pure monochrome and marks only tripped breakers &amp; offline faults in calibrated red.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={faultRedAccent}
                data-testid="toggle-fault-red-accent"
                onClick={toggleFaultRedAccent}
                className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-[8px] border p-0.5 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
                  faultRedAccent
                    ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-inset)]'
                }`}
              >
                <span className="sr-only">Toggle Fault Red Accent</span>
                <span
                  aria-hidden="true"
                  className={`inline-block h-4 w-4 rounded-[6px] transition-transform ${
                    faultRedAccent
                      ? 'translate-x-5 bg-[var(--fault-badge-ink)]'
                      : 'translate-x-0 bg-[var(--ink-primary)]'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Feed Fault Scenarios */}
          <div>
            <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Feed Fault Mode
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
              {(
                [
                  ['normal', 'Normal A+B'],
                  ['feed-a-loss', 'Feed A Loss'],
                  ['feed-b-loss', 'Feed B Loss'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFaultScenario(id)}
                  className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
                    activeScenario === id
                      ? id === 'normal'
                        ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                        : 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Topology Mode */}
          <div>
            <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Rack Power Topology
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
              <button
                type="button"
                onClick={() => setTopologyMode('2N')}
                className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[11px] font-semibold ${
                  topology === '2N'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                Standard 2N (A+B)
              </button>
              <button
                type="button"
                onClick={() => setTopologyMode('3-feed-N+1')}
                className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[11px] font-semibold ${
                  topology === '3-feed-N+1'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                3-Feed N+1 (DGX Safe)
              </button>
            </div>
          </div>

          {/* Quick Presets, Import & Commissioning Sheet */}
          <div className="space-y-2 border-t border-[var(--border-hairline)] pt-4">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Scenarios, Telemetry &amp; Export
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  loadPreset(DEMO_PRESETS[0].id);
                  onClose();
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                <RotateCcw className="h-3.5 w-3.5 text-[var(--ink-muted)]" aria-hidden="true" />
                Demo Preset
              </button>

              <button
                type="button"
                onClick={() => {
                  loadPreset(DEMO_PRESETS[1].id);
                  onClose();
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                55°C Legacy Preset
              </button>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openImportModal('bom');
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                BOM
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openImportModal('netbox');
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                <NetboxRackIcon className="h-3.5 w-3.5 shrink-0" />
                NetBox
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openImportModal('telemetry');
                }}
                className="inline-flex min-h-[38px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                <HarmonicWaveIcon className="h-3.5 w-3.5 shrink-0" />
                Telemetry
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                onClose();
                setCommissioningSheetOpen(true);
              }}
              className="inline-flex min-h-[40px] w-full cursor-pointer items-center justify-center gap-2 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 text-xs font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Open Commissioning &amp; Patch Sheet
            </button>
          </div>

          {/* Voltage standard */}
          <div className="border-t border-[var(--border-hairline)] pt-4">
            <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Distribution Voltage Standard
            </div>
            <div className="grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
              <button
                type="button"
                onClick={() => setVoltageStandard('415V-NA')}
                className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                  config.voltageStandard === '415V-NA'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                415V Wye
              </button>
              <button
                type="button"
                onClick={() => setVoltageStandard('400V-IEC')}
                className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                  config.voltageStandard === '400V-IEC'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                400V IEC
              </button>
              <button
                type="button"
                onClick={() => setVoltageStandard('208V-DELTA')}
                className={`min-h-[38px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                  config.voltageStandard === '208V-DELTA'
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                }`}
              >
                208V Δ
              </button>
            </div>
          </div>

          {/* Environmental & Harmonic Sliders */}
          <div className="space-y-4 border-t border-[var(--border-hairline)] pt-4">
            <div>
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="sheet-ambient-temp" className="font-semibold text-[var(--ink-primary)]">
                  Hot-Aisle Rear Exhaust ({tempUnit === 'F' ? '°F' : '°C'})
                </label>
                <span className="font-mono font-bold tabular-nums text-[var(--ink-primary)]">
                  {formatTemperature(config.ambientTempC, tempUnit)}
                </span>
              </div>
              <input
                id="sheet-ambient-temp"
                type="range"
                min={20}
                max={65}
                step={1}
                value={config.ambientTempC}
                onChange={(e) => setAmbientTempC(Number(e.target.value))}
                className="mt-2 h-6 w-full cursor-pointer accent-[var(--ink-primary)]"
              />
              <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                Hydraulic-magnetic stays 1.0×; thermal-magnetic derates above 40°C (0.85× at 55°C).
              </div>
            </div>

            <div className={evaluation.isDeltaTopology ? 'opacity-50' : ''}>
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="sheet-harmonic-override"
                  className="font-semibold text-[var(--ink-primary)]"
                >
                  3rd Harmonic Ratio (I_3p / I_p)
                </label>
                <span className="font-mono font-bold tabular-nums text-[var(--ink-primary)]">
                  {evaluation.isDeltaTopology
                    ? 'N/A — Delta'
                    : config.thirdHarmonicOverride === null
                    ? 'Per-device'
                    : `${Math.round(config.thirdHarmonicOverride * 100)}%`}
                </span>
              </div>
              <div className="mt-2 flex items-center gap-3">
                <input
                  id="sheet-harmonic-override"
                  type="range"
                  min={0}
                  max={60}
                  step={5}
                  disabled={evaluation.isDeltaTopology}
                  value={
                    config.thirdHarmonicOverride === null
                      ? 15
                      : Math.round(config.thirdHarmonicOverride * 100)
                  }
                  onChange={(e) => setThirdHarmonicOverride(Number(e.target.value) / 100)}
                  className="h-6 flex-1 cursor-pointer accent-[var(--ink-primary)] disabled:cursor-not-allowed"
                />
                {!evaluation.isDeltaTopology && config.thirdHarmonicOverride !== null && (
                  <button
                    type="button"
                    onClick={() => setThirdHarmonicOverride(null)}
                    className="min-h-[32px] cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-[11px] font-semibold text-[var(--ink-primary)]"
                  >
                    Auto
                  </button>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between text-xs">
                <label
                  htmlFor="sheet-nema-voltage"
                  className="font-semibold text-[var(--ink-primary)]"
                >
                  NEMA MG-1 Voltage Unbalance
                </label>
                <span
                  className={`font-mono font-bold tabular-nums ${
                    evaluation.nemaVoltageWarning
                      ? 'text-[var(--warn-ink)]'
                      : 'text-[var(--ink-primary)]'
                  }`}
                >
                  {evaluation.nemaVoltageWarning ? '! ' : ''}
                  {config.nemaVoltageUnbalancePct.toFixed(1)}%
                </span>
              </div>
              <input
                id="sheet-nema-voltage"
                type="range"
                min={0}
                max={3.5}
                step={0.1}
                value={config.nemaVoltageUnbalancePct}
                onChange={(e) => setNemaVoltageUnbalancePct(Number(e.target.value))}
                className="mt-2 h-6 w-full cursor-pointer accent-[var(--ink-primary)]"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
