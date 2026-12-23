import React, { useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Moon,
  RotateCcw,
  Sun,
  Upload,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { formatTemperature } from '../engine/rowEngine';
import {
  CableStyle,
  TempUnit,
  UNumberingDirection,
  VoltageStandard,
} from '../types/power';

function downloadPlaintextFile(filename: string, content: string) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function SettingsView() {
  const settings = useRackStore((s) => s.settings);
  const racks = useRackStore((s) => s.racks);
  const updateSettings = useRackStore((s) => s.updateSettings);
  const resetSettings = useRackStore((s) => s.resetSettings);
  const setVoltageStandard = useRackStore((s) => s.setVoltageStandard);
  const setAmbientTempC = useRackStore((s) => s.setAmbientTempC);
  const exportWorkspaceJson = useRackStore((s) => s.exportWorkspaceJson);
  const importWorkspaceJson = useRackStore((s) => s.importWorkspaceJson);

  const [jsonInput, setJsonInput] = useState('');
  const [importFeedback, setImportFeedback] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [copiedJson, setCopiedJson] = useState(false);

  const handleDownloadWorkspace = () => {
    const json = exportWorkspaceJson();
    downloadPlaintextFile('wyesim-workspace.json', json);
    setImportFeedback({
      ok: true,
      text: `Exported wyesim-workspace.json (${racks.length} racks + settings).`,
    });
  };

  const handleCopyWorkspace = async () => {
    const json = exportWorkspaceJson();
    try {
      await navigator.clipboard.writeText(json);
      setCopiedJson(true);
      setTimeout(() => setCopiedJson(false), 1800);
    } catch {
      setJsonInput(json);
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setJsonInput(content);
      const res = importWorkspaceJson(content);
      setImportFeedback(
        res.ok
          ? { ok: true, text: `Imported ${file.name} successfully.` }
          : { ok: false, text: res.error ?? 'Failed to import workspace JSON.' }
      );
    };
    reader.readAsText(file);
  };

  const handleApplyPastedJson = () => {
    if (!jsonInput.trim()) {
      setImportFeedback({ ok: false, text: 'Paste or upload wyesim-workspace.json first.' });
      return;
    }
    const res = importWorkspaceJson(jsonInput);
    setImportFeedback(
      res.ok
        ? { ok: true, text: 'Workspace JSON applied — racks and settings restored.' }
        : { ok: false, text: res.error ?? 'Invalid workspace JSON.' }
    );
  };

  const handleApplyDefaultsToActiveRack = () => {
    setVoltageStandard(settings.defaultVoltageStandard);
    setAmbientTempC(settings.defaultAmbientTempC);
    setImportFeedback({
      ok: true,
      text: `Applied ${settings.defaultVoltageStandard} and ${formatTemperature(
        settings.defaultAmbientTempC,
        settings.tempUnit
      )} to the active rack.`,
    });
  };

  return (
    <div
      data-testid="settings-view"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      <div className="mx-auto w-full max-w-[1040px] px-4 py-5 lg:px-6">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-hairline)] pb-3">
          <div>
            <h1 className="font-mono text-sm font-bold uppercase tracking-wider text-[var(--ink-primary)]">
              Workspace Settings &amp; Portability
            </h1>
            <p className="mt-0.5 font-mono text-[11px] text-[var(--ink-muted)]">
              Strict monochrome instrument preferences, facility defaults, and plaintext wyesim-workspace.json I/O
            </p>
          </div>
          <button
            type="button"
            onClick={resetSettings}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            Reset Defaults
          </button>
        </div>

        <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          {/* Column 1: Appearance */}
          <section className="rounded-[12px] surface-panel border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
              Appearance &amp; Schematic Display
            </div>

            <div className="divide-y divide-[var(--border-hairline)] px-4 text-xs">
              {/* Theme Mode */}
              <div className="py-3.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Surface Polarity
                </div>
                <div className="mt-2 grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                  <button
                    type="button"
                    data-testid="settings-theme-light"
                    onClick={() => updateSettings({ theme: 'light' })}
                    aria-pressed={settings.theme === 'light'}
                    className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
                      settings.theme === 'light'
                        ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <Sun className="h-3.5 w-3.5" aria-hidden="true" />
                    Light Monochrome
                  </button>
                  <button
                    type="button"
                    data-testid="settings-theme-dark"
                    onClick={() => updateSettings({ theme: 'dark' })}
                    aria-pressed={settings.theme === 'dark'}
                    className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
                      settings.theme === 'dark'
                        ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                    }`}
                  >
                    <Moon className="h-3.5 w-3.5" aria-hidden="true" />
                    Dark Monochrome
                  </button>
                </div>
              </div>

              {/* Optional Signal Red Accent Toggle */}
              <div className="flex items-center justify-between gap-3 py-3.5">
                <div className="min-w-0">
                  <div className="font-mono text-[11px] font-bold text-[var(--ink-primary)]">
                    Signal Red for Faults Only
                  </div>
                  <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                    On by default. Keeps nominal UI pure monochrome while highlighting tripped breakers, lost feeds, and offline servers in calibrated signal red.
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.faultRedAccent}
                  data-testid="toggle-fault-red-accent"
                  onClick={() =>
                    updateSettings({ faultRedAccent: !settings.faultRedAccent })
                  }
                  className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-[8px] border transition-colors ${
                    settings.faultRedAccent
                      ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)]'
                      : 'border-[var(--border-strong)] bg-[var(--bg-inset)]'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 rounded-[6px] transition-transform ${
                      settings.faultRedAccent
                        ? 'translate-x-5 bg-[var(--fault-badge-ink)]'
                        : 'translate-x-1 bg-[var(--ink-primary)]'
                    }`}
                  />
                </button>
              </div>

              {/* Cable Style */}
              <div className="py-3.5">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                  Patch Cable Routing Style
                </div>
                <div className="mt-2 grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                  {(
                    [
                      { id: 'curved', label: 'Curved' },
                      { id: 'orthogonal', label: 'Orthogonal' },
                      { id: 'hover-only', label: 'Hover Only' },
                    ] as { id: CableStyle; label: string }[]
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`settings-cable-${opt.id}`}
                      onClick={() => updateSettings({ cableStyle: opt.id })}
                      aria-pressed={settings.cableStyle === opt.id}
                      className={`min-h-[32px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold transition-colors ${
                        settings.cableStyle === opt.id
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* U-Numbering & Temperature Units */}
              <div className="grid grid-cols-1 gap-3 py-3.5 sm:grid-cols-2">
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    EIA-310 U-Numbering
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                    {(
                      [
                        { id: 'bottom-up', label: 'Bottom-Up' },
                        { id: 'top-down', label: 'Top-Down' },
                      ] as { id: UNumberingDirection; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-u-${opt.id}`}
                        onClick={() => updateSettings({ uNumbering: opt.id })}
                        aria-pressed={settings.uNumbering === opt.id}
                        className={`min-h-[30px] cursor-pointer rounded-[8px] font-mono text-[10px] font-semibold transition-colors ${
                          settings.uNumbering === opt.id
                            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    Temperature Units
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                    {(
                      [
                        { id: 'C', label: '°C Celsius' },
                        { id: 'F', label: '°F Fahr.' },
                      ] as { id: TempUnit; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`settings-temp-${opt.id.toLowerCase()}`}
                        onClick={() => updateSettings({ tempUnit: opt.id })}
                        aria-pressed={settings.tempUnit === opt.id}
                        className={`min-h-[30px] cursor-pointer rounded-[8px] font-mono text-[10px] font-semibold transition-colors ${
                          settings.tempUnit === opt.id
                            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* Column 2: Electrical Defaults & Tactile Hotkeys */}
          <div className="space-y-5">
            <section className="rounded-[12px] surface-panel border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2.5 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Facility &amp; Electrical Defaults
              </div>

              <div className="divide-y divide-[var(--border-hairline)] px-4 text-xs">
                {/* Default Voltage Standard */}
                <div className="py-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    Default Distribution Voltage
                  </div>
                  <div className="mt-2 grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                    {(
                      [
                        { id: '415V-NA', label: '415V Wye' },
                        { id: '400V-IEC', label: '400V IEC' },
                        { id: '208V-DELTA', label: '208V Δ' },
                      ] as { id: VoltageStandard; label: string }[]
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() =>
                          updateSettings({ defaultVoltageStandard: opt.id })
                        }
                        aria-pressed={settings.defaultVoltageStandard === opt.id}
                        className={`min-h-[32px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold transition-colors ${
                          settings.defaultVoltageStandard === opt.id
                            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                            : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* NEC/IEC Continuous Limit */}
                <div className="py-3.5">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                    Continuous Load Code Reference
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                    <button
                      type="button"
                      onClick={() => updateSettings({ continuousLoadLimitPct: 80 })}
                      aria-pressed={settings.continuousLoadLimitPct === 80}
                      className={`min-h-[32px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                        settings.continuousLoadLimitPct === 80
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      80% NEC 210.20(A)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateSettings({ continuousLoadLimitPct: 100 })}
                      aria-pressed={settings.continuousLoadLimitPct === 100}
                      className={`min-h-[32px] cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                        settings.continuousLoadLimitPct === 100
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      100% IEC Continuous
                    </button>
                  </div>
                </div>

                {/* Default Hot-Aisle Temp */}
                <div className="py-3.5">
                  <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
                    <label
                      htmlFor="default-hot-aisle"
                      className="font-bold uppercase tracking-wider text-[var(--ink-muted)]"
                    >
                      Default Hot-Aisle Temperature
                    </label>
                    <span className="font-bold text-[var(--ink-primary)]">
                      {formatTemperature(settings.defaultAmbientTempC, settings.tempUnit)}
                    </span>
                  </div>
                  <input
                    id="default-hot-aisle"
                    type="range"
                    min={20}
                    max={65}
                    step={1}
                    value={settings.defaultAmbientTempC}
                    onChange={(e) =>
                      updateSettings({ defaultAmbientTempC: Number(e.target.value) })
                    }
                    className="mt-2 w-full cursor-pointer accent-[var(--ink-primary)]"
                  />
                  <div className="mt-2.5 flex justify-end">
                    <button
                      type="button"
                      onClick={handleApplyDefaultsToActiveRack}
                      className="h-7 cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                    >
                      Apply Defaults to Active Rack
                    </button>
                  </div>
                </div>
              </div>
            </section>

            {/* KiCad + Blender Tactile Hotkeys Card */}
            <section className="rounded-[12px] surface-panel border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
              <div className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2 font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                Tactile Rack &amp; Wiring Hotkeys
              </div>
              <dl className="divide-y divide-[var(--border-hairline)] px-4 font-mono text-[11px]">
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[var(--ink-muted)]">Grab Mode (keep cables attached)</dt>
                  <dd className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-1.5 py-0.5 font-bold">
                    G
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[var(--ink-muted)]">Move Mode (detach cables on move)</dt>
                  <dd className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-1.5 py-0.5 font-bold">
                    M
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[var(--ink-muted)]">One-Key Auto-Patch selected server</dt>
                  <dd className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-1.5 py-0.5 font-bold">
                    O
                  </dd>
                </div>
                <div className="flex items-center justify-between py-2">
                  <dt className="text-[var(--ink-muted)]">Command Palette / Undo</dt>
                  <dd className="rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-1.5 py-0.5 font-bold">
                    ⌘K · ⌘Z
                  </dd>
                </div>
              </dl>
            </section>
          </div>
        </div>

        {/* Full-Width Plaintext wyesim-workspace.json Export / Import */}
        <section className="mt-5 rounded-[12px] surface-panel border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2.5">
            <div>
              <div className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--ink-primary)]">
                Plaintext Workspace Snapshot (wyesim-workspace.json)
              </div>
              <p className="font-mono text-[10px] text-[var(--ink-muted)]">
                Export or restore all {racks.length} rack(s), busway states, custom hardware, and display preferences in one file.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="btn-export-workspace-json"
                onClick={handleDownloadWorkspace}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 font-mono text-[10.5px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
              >
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                Export wyesim-workspace.json
              </button>
              <button
                type="button"
                onClick={() => void handleCopyWorkspace()}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                {copiedJson ? (
                  <Check className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {copiedJson ? 'Copied' : 'Copy JSON'}
              </button>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                Load .json File
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="space-y-3 p-4">
            <textarea
              data-testid="workspace-json-textarea"
              aria-label="Paste wyesim-workspace.json content"
              value={jsonInput}
              onChange={(e) => setJsonInput(e.target.value)}
              rows={6}
              placeholder='Paste plaintext wyesim-workspace.json here (or click "Load .json File" above)...'
              className="w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] p-3 font-mono text-[11px] text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ink-primary)]"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              {importFeedback ? (
                <div
                  role="status"
                  className={`font-mono text-[11px] font-semibold ${
                    importFeedback.ok
                      ? 'text-[var(--ink-primary)]'
                      : 'text-[var(--fault-ink)]'
                  }`}
                >
                  {importFeedback.ok ? '✓ ' : '× '}
                  {importFeedback.text}
                </div>
              ) : (
                <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
                  Schema: wyesim-workspace/v1
                </span>
              )}

              <button
                type="button"
                data-testid="btn-import-workspace-json"
                onClick={handleApplyPastedJson}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                Apply Workspace JSON
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
