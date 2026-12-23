import React, { useState } from 'react';
import {
  FileSpreadsheet,
  Plug,
  Upload,
  X,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { getDeviceSpec } from '../engine/powerEngine';
import { parseBomDeterministic, ParsedBomItem } from '../utils/bomParser';
import {
  NetboxImportResult,
  parseNetboxYaml,
  SAMPLE_NETBOX_RACK_YAML,
} from '../engine/netboxBridge';
import {
  parseAnyTelemetryPayload,
  SAMPLE_RARITAN_TELEMETRY_CSV,
  SAMPLE_REDFISH_TELEMETRY_JSON,
  SAMPLE_SNMP_WALK_TEXT,
  TelemetrySnapshotResult,
  validateTelemetryWebSocketUrl,
} from '../engine/telemetryAdapter';
import { HarmonicWaveIcon, NetboxRackIcon } from './icons/TechnicalIcons';

const SAMPLE_MESSY_BOM = `QTY,Item Description,Notes
1x,NVIDIA DGX H100 8U AI System,max load
1,Dell PowerEdge XE9680 (typical),requires C21 cords
1x,Supermicro AS-8125GS-TNHR,typical
2,Dell PowerScale F710 1U Storage,max
1,NVIDIA QM9700 InfiniBand Switch,typical
1,NVIDIA SN5600 Ethernet,typical
4,Rail Kit 42U Toolless,ignore accessory`;

export function BomImportModal() {
  const bomModalOpen = useRackStore((s) => s.bomModalOpen);
  const bomModalTab = useRackStore((s) => s.bomModalTab);
  const config = useRackStore((s) => s.config);
  const openImportModal = useRackStore((s) => s.openImportModal);
  const setBomModalOpen = useRackStore((s) => s.setBomModalOpen);
  const importBomItems = useRackStore((s) => s.importBomItems);
  const importNetboxRack = useRackStore((s) => s.importNetboxRack);
  const applyTelemetrySnapshot = useRackStore((s) => s.applyTelemetrySnapshot);
  const liveStreamStatus = useRackStore((s) => s.liveStreamStatus);
  const liveStreamDetail = useRackStore((s) => s.liveStreamDetail);
  const liveStreamLastFrameAt = useRackStore((s) => s.liveStreamLastFrameAt);
  const connectTelemetryStream = useRackStore((s) => s.connectTelemetryStream);
  const disconnectTelemetryStream = useRackStore((s) => s.disconnectTelemetryStream);

  const [rawText, setRawText] = useState('');
  const [parsedItems, setParsedItems] = useState<ParsedBomItem[] | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [netboxText, setNetboxText] = useState('');
  const [netboxParsed, setNetboxParsed] = useState<NetboxImportResult | null>(null);
  const [netboxError, setNetboxError] = useState<string | null>(null);

  const [telemetryText, setTelemetryText] = useState('');
  const [snapshot, setSnapshot] = useState<TelemetrySnapshotResult | null>(null);
  const [telemetryError, setTelemetryError] = useState<string | null>(null);
  const [wsUrlInput, setWsUrlInput] = useState('wss://dcim.internal.example/redfish/v1/stream');
  const [wsValidationError, setWsValidationError] = useState<string | null>(null);

  if (!bomModalOpen) return null;

  const handleParseBom = () => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Paste a rack BOM, CSV, or equipment list first.');
      return;
    }

    setError(null);
    const items = parseBomDeterministic(trimmed);
    setParsedItems(items);
    setNotice(
      items.length > 0
        ? `Parsed ${items.length} catalog line item${items.length === 1 ? '' : 's'} locally with deterministic rules.`
        : null
    );
  };

  const handleParseNetbox = (overrideText?: string) => {
    const text = (overrideText ?? netboxText).trim();
    if (!text) {
      setNetboxError('Paste or upload a NetBox DCIM rack YAML/JSON extract first.');
      setNetboxParsed(null);
      return;
    }
    const res = parseNetboxYaml(text, config);
    if (res.devices.length === 0 && res.warnings.length > 0) {
      setNetboxError(res.warnings[0]);
      setNetboxParsed(res);
      return;
    }
    setNetboxError(null);
    setNetboxParsed(res);
  };

  const handleNetboxFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setNetboxText(content);
      handleParseNetbox(content);
    };
    reader.readAsText(file);
  };

  const handleParseTelemetry = (overrideText?: string) => {
    const trimmed = (overrideText ?? telemetryText).trim();
    if (!trimmed) {
      setTelemetryError('Paste or upload a Raritan/APC CSV, Redfish JSON, or SNMP walk payload first.');
      setSnapshot(null);
      return;
    }
    const parsed = parseAnyTelemetryPayload(trimmed);
    setSnapshot(parsed);
    setTelemetryError(
      parsed.deviceReadings.length === 0 && parsed.ambientTempC === undefined && parsed.warnings.length > 0
        ? parsed.warnings[0]
        : null
    );
  };

  const handleTelemetryFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setTelemetryText(content);
      handleParseTelemetry(content);
    };
    reader.readAsText(file);
  };

  const handleToggleWebSocket = () => {
    if (liveStreamStatus === 'connected' || liveStreamStatus === 'connecting') {
      disconnectTelemetryStream();
      setWsValidationError(null);
      return;
    }
    const check = validateTelemetryWebSocketUrl(wsUrlInput);
    if (!check.ok || !check.url) {
      setWsValidationError(check.error ?? 'Invalid WebSocket URL.');
      return;
    }
    setWsValidationError(null);
    connectTelemetryStream(check.url);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bom-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={() => setBomModalOpen(false)}
    >
      <div
        data-testid="import-modal"
        className="flex max-h-[92dvh] w-full max-w-2xl flex-col rounded-t-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] overflow-hidden surface-panel sm:max-h-[88vh] sm:rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-[6px] bg-[var(--border-strong)] sm:hidden"
        />

        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3 sm:px-5">
          <div className="flex items-center gap-2">
            {bomModalTab === 'telemetry' ? (
              <HarmonicWaveIcon className="h-4 w-4 text-[var(--ink-primary)]" />
            ) : bomModalTab === 'netbox' ? (
              <NetboxRackIcon className="h-4 w-4 text-[var(--ink-primary)]" />
            ) : (
              <FileSpreadsheet className="h-4 w-4 text-[var(--ink-primary)]" aria-hidden="true" />
            )}
            <h2 id="bom-modal-title" className="text-sm font-bold tracking-tight">
              {bomModalTab === 'telemetry'
                ? 'DCIM Telemetry & Live Stream'
                : bomModalTab === 'netbox'
                ? 'NetBox DCIM Rack YAML Bridge'
                : 'Import Rack BOM / CSV'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setBomModalOpen(false)}
            aria-label="Close import modal"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          role="tablist"
          aria-label="Import source type"
          className="grid shrink-0 grid-cols-3 border-b border-[var(--border-hairline)] bg-[var(--bg-inset)] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={bomModalTab === 'bom'}
            data-testid="tab-import-bom"
            onClick={() => openImportModal('bom')}
            className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
              bomModalTab === 'bom'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>BOM / CSV</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={bomModalTab === 'netbox'}
            data-testid="tab-import-netbox"
            onClick={() => openImportModal('netbox')}
            className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
              bomModalTab === 'netbox'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <NetboxRackIcon className="h-3.5 w-3.5 shrink-0" />
            <span>NetBox YAML</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={bomModalTab === 'telemetry'}
            data-testid="tab-import-telemetry"
            onClick={() => openImportModal('telemetry')}
            className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
              bomModalTab === 'telemetry'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <HarmonicWaveIcon className="h-3.5 w-3.5 shrink-0" />
            <span>Telemetry / WS</span>
          </button>
        </div>

        {bomModalTab === 'bom' ? (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <label htmlFor="bom-input">
                  Paste CSV, vendor quote, or equipment list. Maps to verified catalog SKUs only.
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setRawText(SAMPLE_MESSY_BOM);
                    setError(null);
                  }}
                  className="cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                >
                  Insert Sample BOM
                </button>
              </div>

              <textarea
                id="bom-input"
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                rows={6}
                placeholder="e.g. 1x Dell XE9680 (typical), 2x PowerScale F710, 1 NVIDIA QM9700..."
                className="w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] p-3 font-mono text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
              />

              {error && (
                <div className="flex items-center gap-2 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] px-3 py-2 font-mono text-xs text-[var(--fault-surface-ink)]">
                  <span className="font-bold">×</span>
                  <span>{error}</span>
                </div>
              )}

              {notice && (
                <div className="flex items-center gap-2 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 py-2 font-mono text-xs text-[var(--ink-primary)]">
                  <span className="font-bold">✓</span>
                  <span>{notice}</span>
                </div>
              )}

              {parsedItems && (
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]">
                  <div className="flex items-center justify-between border-b border-[var(--border-hairline)] px-3 py-2 font-mono text-[10.5px] text-[var(--ink-muted)]">
                    <span>
                      Recognized Hardware ({parsedItems.length} line item
                      {parsedItems.length === 1 ? '' : 's'})
                    </span>
                    <span className="font-semibold text-[var(--ink-primary)]">
                      Source: Deterministic Parser
                    </span>
                  </div>

                  {parsedItems.length === 0 ? (
                    <div className="px-3 py-4 text-xs text-[var(--ink-muted)]">
                      No supported catalog devices found. Supported: DGX H100, Dell XE9680,
                      Supermicro 8125GS, Dell R760xa, PowerScale F710, NVIDIA QM9700, NVIDIA SN5600.
                    </div>
                  ) : (
                    <div className="overflow-x-auto bg-[var(--bg-surface)]">
                      <table className="w-full min-w-[420px] text-left text-xs">
                        <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Model</th>
                            <th className="px-3 py-2 font-semibold">Qty</th>
                            <th className="px-3 py-2 font-semibold">Mode</th>
                            <th className="px-3 py-2 text-right font-semibold">Watts / unit</th>
                            <th className="px-3 py-2 text-right font-semibold">Plug</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
                          {parsedItems.map((item, i) => {
                            const spec = getDeviceSpec(item.catalogId);
                            const w = item.loadMode === 'max' ? spec.maxWatts : spec.typicalWatts;
                            return (
                              <tr key={`${item.catalogId}-${i}`}>
                                <td className="px-3 py-2 font-sans font-medium text-[var(--ink-primary)]">
                                  {spec.model}
                                </td>
                                <td className="px-3 py-2">{item.quantity}</td>
                                <td className="px-3 py-2 text-[var(--ink-muted)]">
                                  {item.loadMode}
                                </td>
                                <td className="px-3 py-2 text-right font-semibold">
                                  {w.toLocaleString()} W
                                </td>
                                <td className="px-3 py-2 text-right text-[var(--ink-muted)]">
                                  {spec.plug}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              <button
                type="button"
                onClick={handleParseBom}
                className="inline-flex min-h-[38px] flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)] disabled:opacity-50 sm:flex-none"
              >
                Parse BOM
              </button>

              {parsedItems && parsedItems.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => importBomItems(parsedItems, false)}
                    className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)] sm:flex-none"
                  >
                    Append to Rack
                  </button>
                  <button
                    type="button"
                    onClick={() => importBomItems(parsedItems, true)}
                    className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)] sm:flex-none"
                  >
                    Replace Rack
                  </button>
                </>
              )}
            </div>
          </>
        ) : bomModalTab === 'netbox' ? (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>
                  Import a NetBox DCIM rack YAML/JSON extract with U-positions and custom fields.
                </span>
                <div className="flex items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]">
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    Upload .yaml
                    <input
                      type="file"
                      accept=".yaml,.yml,.json,text/yaml,application/json"
                      onChange={handleNetboxFileUpload}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="btn-insert-sample-netbox"
                    onClick={() => {
                      setNetboxText(SAMPLE_NETBOX_RACK_YAML);
                      handleParseNetbox(SAMPLE_NETBOX_RACK_YAML);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                  >
                    Insert Sample NetBox YAML
                  </button>
                </div>
              </div>

              <textarea
                id="netbox-input"
                aria-label="NetBox Rack YAML Input"
                value={netboxText}
                onChange={(e) => setNetboxText(e.target.value)}
                rows={8}
                placeholder="Paste NetBox rack YAML (rack: { name, custom_fields }, devices: [ { name, device_type, position } ])..."
                className="w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] p-3 font-mono text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
              />

              {netboxError && (
                <div className="flex items-center gap-2 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] px-3 py-2 font-mono text-xs text-[var(--fault-surface-ink)]">
                  <span className="font-bold">×</span>
                  <span>{netboxError}</span>
                </div>
              )}

              {netboxParsed && netboxParsed.devices.length > 0 && (
                <div
                  data-testid="netbox-preview"
                  className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2 font-mono text-[10.5px]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      NetBox Rack: {netboxParsed.rackName} ({netboxParsed.matchedCount} matched)
                    </span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {netboxParsed.configPatch.voltageStandard ?? config.voltageStandard} ·{' '}
                      {netboxParsed.configPatch.topologyMode ?? config.topologyMode ?? '2N'} ·{' '}
                      {netboxParsed.configPatch.ambientTempC ?? config.ambientTempC}°C
                    </span>
                  </div>

                  {netboxParsed.skippedDevices.length > 0 && (
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--warn-surface-bg)] px-3 py-1.5 font-mono text-[10px] text-[var(--warn-surface-ink)]">
                      ! Skipped {netboxParsed.skippedDevices.length} unmapped device(s):{' '}
                      {netboxParsed.skippedDevices.map((d) => `${d.name} (${d.model})`).join(', ')}
                    </div>
                  )}

                  <div className="overflow-x-auto bg-[var(--bg-surface)]">
                    <table className="w-full min-w-[440px] text-left text-xs">
                      <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">U-Slot</th>
                          <th className="px-3 py-2 font-semibold">Hostname</th>
                          <th className="px-3 py-2 font-semibold">Verified SKU</th>
                          <th className="px-3 py-2 text-right font-semibold">Mode</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
                        {netboxParsed.devices.map((d) => {
                          const spec = getDeviceSpec(d.catalogId);
                          return (
                            <tr key={d.instanceId}>
                              <td className="px-3 py-2 text-[var(--ink-muted)]">
                                U{d.uStart}–U{d.uStart + spec.uHeight - 1}
                              </td>
                              <td className="px-3 py-2 font-sans font-medium text-[var(--ink-primary)]">
                                {d.label}
                              </td>
                              <td className="px-3 py-2 text-[var(--ink-muted)]">{spec.model}</td>
                              <td className="px-3 py-2 text-right font-semibold">{d.loadMode}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              <button
                type="button"
                onClick={() => handleParseNetbox()}
                className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)] sm:flex-none"
              >
                Parse NetBox YAML
              </button>

              {netboxParsed && netboxParsed.devices.length > 0 && (
                <button
                  type="button"
                  data-testid="btn-apply-netbox"
                  onClick={() => importNetboxRack(netboxParsed, true)}
                  className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-4 py-1.5 font-mono text-xs font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)] sm:flex-none"
                >
                  Apply NetBox Rack
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="border-b border-[var(--border-hairline)] pb-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Plug className="h-3.5 w-3.5 text-[var(--ink-primary)]" aria-hidden="true" />
                    <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-[var(--ink-primary)]">
                      Live WebSocket Telemetry Stream (Redfish / SNMP Bridge)
                    </span>
                  </div>
                  {liveStreamStatus !== 'disconnected' && (
                    <span
                      data-testid="ws-stream-status"
                      className={`inline-flex items-center gap-1.5 rounded-[8px] px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        liveStreamStatus === 'connected'
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : liveStreamStatus === 'connecting'
                          ? 'border border-[var(--border-strong)] text-[var(--ink-primary)]'
                          : 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                      }`}
                    >
                      {liveStreamStatus === 'connected' ? '✓ ' : liveStreamStatus === 'error' ? '× ' : ''}
                      {liveStreamStatus}
                    </span>
                  )}
                </div>

                <div className="mt-2 flex flex-wrap gap-2">
                  <input
                    type="url"
                    aria-label="WebSocket Telemetry Endpoint URL"
                    data-testid="ws-url-input"
                    value={wsUrlInput}
                    onChange={(e) => setWsUrlInput(e.target.value)}
                    placeholder="wss://dcim.example.com/redfish/v1/stream"
                    className="min-w-[220px] flex-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 py-1.5 font-mono text-xs text-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
                  />
                  <button
                    type="button"
                    data-testid="btn-ws-connect"
                    onClick={handleToggleWebSocket}
                    className={`cursor-pointer whitespace-nowrap rounded-[8px] border px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors ${
                      liveStreamStatus === 'connected' || liveStreamStatus === 'connecting'
                        ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                        : 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    }`}
                  >
                    {liveStreamStatus === 'connected' || liveStreamStatus === 'connecting'
                      ? 'Disconnect Stream'
                      : 'Connect Stream'}
                  </button>
                </div>

                {(wsValidationError || liveStreamDetail) && (
                  <p className="mt-1.5 font-mono text-[10.5px] text-[var(--ink-muted)]">
                    {wsValidationError ?? liveStreamDetail}
                    {liveStreamLastFrameAt ? ` · Last frame ${liveStreamLastFrameAt}` : ''}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                <span>Or paste/upload a static telemetry snapshot:</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  <label className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]">
                    <Upload className="h-3 w-3" aria-hidden="true" />
                    File
                    <input
                      type="file"
                      accept=".csv,.json,.txt,.mib,text/csv,application/json,text/plain"
                      onChange={handleTelemetryFileUpload}
                      className="sr-only"
                    />
                  </label>
                  <button
                    type="button"
                    data-testid="btn-insert-sample-telemetry"
                    onClick={() => {
                      setTelemetryText(SAMPLE_RARITAN_TELEMETRY_CSV);
                      handleParseTelemetry(SAMPLE_RARITAN_TELEMETRY_CSV);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                  >
                    Raritan CSV
                  </button>
                  <button
                    type="button"
                    data-testid="btn-insert-sample-redfish"
                    onClick={() => {
                      setTelemetryText(SAMPLE_REDFISH_TELEMETRY_JSON);
                      handleParseTelemetry(SAMPLE_REDFISH_TELEMETRY_JSON);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                  >
                    Redfish JSON
                  </button>
                  <button
                    type="button"
                    data-testid="btn-insert-sample-snmp"
                    onClick={() => {
                      setTelemetryText(SAMPLE_SNMP_WALK_TEXT);
                      handleParseTelemetry(SAMPLE_SNMP_WALK_TEXT);
                    }}
                    className="cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                  >
                    SNMP Walk
                  </button>
                </div>
              </div>

              <textarea
                id="telemetry-input"
                value={telemetryText}
                onChange={(e) => setTelemetryText(e.target.value)}
                rows={7}
                placeholder="Paste Raritan PX4/APC CSV, DMTF Redfish PowerDistributionMetrics JSON, or PDU2-MIB / PowerNet-MIB SNMP walk..."
                className="w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] p-3 font-mono text-xs text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
              />

              {telemetryError && (
                <div className="flex items-center gap-2 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] px-3 py-2 font-mono text-xs text-[var(--fault-surface-ink)]">
                  <span className="font-bold">×</span>
                  <span>{telemetryError}</span>
                </div>
              )}

              {snapshot && (
                <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-hairline)] px-3 py-2 font-mono text-[10.5px]">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {snapshot.sourceLabel}
                    </span>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {snapshot.voltageStandard ?? config.voltageStandard} ·{' '}
                      {snapshot.ambientTempC ?? config.ambientTempC}°C
                      {snapshot.nemaVoltageUnbalancePct !== undefined
                        ? ` · NEMA Unbal ${snapshot.nemaVoltageUnbalancePct.toFixed(1)}%`
                        : ''}
                    </span>
                  </div>

                  {snapshot.warnings.length > 0 && (
                    <div className="border-b border-[var(--border-hairline)] bg-[var(--warn-surface-bg)] px-3 py-1.5 font-mono text-[10px] text-[var(--warn-surface-ink)]">
                      ! {snapshot.warnings.join(' · ')}
                    </div>
                  )}

                  <div className="overflow-x-auto bg-[var(--bg-surface)]">
                    <table className="w-full min-w-[440px] text-left text-xs">
                      <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Telemetry Match</th>
                          <th className="px-3 py-2 text-right font-semibold">Measured Power</th>
                          <th className="px-3 py-2 text-right font-semibold">3rd Harmonic</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)] font-mono tabular-nums">
                        {snapshot.deviceReadings.map((d, i) => (
                          <tr key={`${d.matchQuery}-${i}`}>
                            <td className="px-3 py-2 font-sans font-medium text-[var(--ink-primary)]">
                              {d.matchQuery}
                            </td>
                            <td className="px-3 py-2 text-right font-semibold">
                              {(d.watts / 1000).toFixed(2)} kW ({d.watts.toLocaleString()} W)
                            </td>
                            <td className="px-3 py-2 text-right text-[var(--ink-muted)]">
                              {d.thirdHarmonicRatio !== undefined
                                ? `${Math.round(d.thirdHarmonicRatio * 100)}%`
                                : 'Default'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-5">
              <button
                type="button"
                onClick={() => handleParseTelemetry()}
                className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3.5 py-1.5 font-mono text-xs font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)] sm:flex-none"
              >
                Parse Snapshot
              </button>

              {snapshot && snapshot.deviceReadings.length > 0 && (
                <button
                  type="button"
                  data-testid="btn-apply-telemetry"
                  onClick={() => applyTelemetrySnapshot(snapshot)}
                  className="min-h-[38px] flex-1 cursor-pointer rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-4 py-1.5 font-mono text-xs font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)] sm:flex-none"
                >
                  Apply Telemetry Snapshot
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
