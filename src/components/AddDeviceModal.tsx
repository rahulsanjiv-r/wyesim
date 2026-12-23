import React, { useMemo, useState } from 'react';
import { Cpu, ExternalLink, Plus, Wrench, X } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { getAllDeviceSpecs } from '../engine/powerEngine';
import { getVerifiedDatasheetUrl } from '../data/catalogLoader';
import {
  FailoverBehavior,
  getLineToNeutralVoltage,
  HardwareDeviceSpec,
  PlugType,
} from '../types/power';

type DrawerTab = 'catalog' | 'custom';

export function AddDeviceModal() {
  const addDeviceOpen = useRackStore((s) => s.addDeviceOpen);
  const setAddDeviceOpen = useRackStore((s) => s.setAddDeviceOpen);
  const addDeviceFromCatalog = useRackStore((s) => s.addDeviceFromCatalog);
  const addCustomHardware = useRackStore((s) => s.addCustomHardware);
  const customSpecs = useRackStore((s) => s.customSpecs);
  const config = useRackStore((s) => s.config);

  const [tab, setTab] = useState<DrawerTab>('catalog');

  const [vendor, setVendor] = useState('Custom OEM');
  const [model, setModel] = useState('HGX B200 8U Node');
  const [category, setCategory] = useState<HardwareDeviceSpec['category']>('compute');
  const [uHeight, setUHeight] = useState(8);
  const [maxKw, setMaxKw] = useState(14.0);
  const [typicalKw, setTypicalKw] = useState(11.5);
  const [powerFactor, setPowerFactor] = useState(0.97);
  const [psusPerFeed, setPsusPerFeed] = useState<1 | 2 | 3>(3);
  const [minPsusRequired, setMinPsusRequired] = useState(3);
  const [plug, setPlug] = useState<PlugType>('C21');
  const [failoverBehavior, setFailoverBehavior] =
    useState<FailoverBehavior>('gpu-power-brake');
  const [failoverLoadFactor, setFailoverLoadFactor] = useState(0.75);
  const [formError, setFormError] = useState<string | null>(null);

  const allSpecs = useMemo(() => {
    void customSpecs;
    return getAllDeviceSpecs();
  }, [customSpecs]);

  const vLN = getLineToNeutralVoltage(config.voltageStandard);

  const livePreview = useMemo(() => {
    const psuTotal = psusPerFeed * 2;
    const typicalW = Math.max(100, typicalKw * 1000);
    const maxW = Math.max(typicalW, maxKw * 1000);
    const pf = Math.max(0.8, Math.min(1.0, powerFactor));
    const normalCordAmps = typicalW / psuTotal / (vLN * pf);
    const survivingFactor =
      failoverBehavior === 'gpu-power-brake' ? failoverLoadFactor : 1.0;
    const n1CordAmps =
      failoverBehavior === 'hard-shutdown' && psusPerFeed < minPsusRequired
        ? 0
        : (maxW * survivingFactor) / psusPerFeed / (vLN * pf);
    return { normalCordAmps, n1CordAmps, psuTotal };
  }, [
    failoverBehavior,
    failoverLoadFactor,
    maxKw,
    minPsusRequired,
    powerFactor,
    psusPerFeed,
    typicalKw,
    vLN,
  ]);

  React.useEffect(() => {
    if (!addDeviceOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAddDeviceOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addDeviceOpen, setAddDeviceOpen]);

  if (!addDeviceOpen) return null;

  const handleCreateCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanModel = model.trim();
    const cleanVendor = vendor.trim() || 'Custom';
    if (!cleanModel) {
      setFormError('Enter a hardware model name.');
      return;
    }
    if (typicalKw <= 0 || maxKw <= 0 || typicalKw > maxKw) {
      setFormError('Typical kW must be positive and less than or equal to Max kW.');
      return;
    }

    const psuCount = psusPerFeed * 2;
    const clampedMinPsus = Math.max(1, Math.min(psuCount, minPsusRequired));
    const slug = cleanModel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const id = `custom-${slug || 'chassis'}-${Date.now().toString(36).slice(-4)}`;

    const spec: HardwareDeviceSpec = {
      id,
      schemaVersion: '1.0',
      vendor: cleanVendor,
      model: cleanModel,
      category,
      uHeight: Math.max(1, Math.min(12, Math.round(uHeight))),
      maxWatts: Math.round(maxKw * 1000),
      typicalWatts: Math.round(typicalKw * 1000),
      powerFactor: Number(Math.max(0.8, Math.min(0.99, powerFactor)).toFixed(2)),
      defaultThirdHarmonicRatio: 0.15,
      psuCount,
      psusPerFeed,
      minPsusRequired: clampedMinPsus,
      plug,
      failoverBehavior,
      failoverLoadFactor:
        failoverBehavior === 'gpu-power-brake' ? failoverLoadFactor : 1.0,
      notes: `User-defined ${uHeight}U chassis (${psusPerFeed}+${psusPerFeed} ${plug}, PF ${powerFactor.toFixed(2)}, ${failoverBehavior}).`,
      isCustom: true,
    };

    setFormError(null);
    addCustomHardware(spec, 'typical');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-device-title"
      className="fixed inset-0 z-50 flex items-end justify-end bg-black/50 sm:items-stretch"
      onClick={() => setAddDeviceOpen(false)}
    >
      <div
        data-testid="hardware-drawer"
        className="flex max-h-[92dvh] w-full flex-col rounded-t-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] overflow-hidden surface-panel sm:h-full sm:max-h-none sm:max-w-[540px] sm:rounded-none sm:border-y-0 sm:border-r-0 sm:border-l"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-[6px] bg-[var(--border-strong)] sm:hidden"
        />

        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3 sm:px-5">
          <div>
            <h2 id="add-device-title" className="text-sm font-bold tracking-tight">
              Hardware Catalog &amp; Custom Builder
            </h2>
            <p className="font-mono text-[10px] text-[var(--ink-muted)]">
              Verified schema v1.0 datasheets or custom rack chassis
            </p>
          </div>
          <button
            type="button"
            onClick={() => setAddDeviceOpen(false)}
            aria-label="Close hardware drawer"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="grid shrink-0 grid-cols-2 border-b border-[var(--border-hairline)] bg-[var(--bg-inset)] p-1">
          <button
            type="button"
            data-testid="tab-hardware-catalog"
            onClick={() => setTab('catalog')}
            className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
              tab === 'catalog'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
            Verified Catalog ({allSpecs.length})
          </button>
          <button
            type="button"
            data-testid="tab-hardware-custom"
            onClick={() => setTab('custom')}
            className={`inline-flex min-h-[34px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] font-mono text-[11px] font-semibold transition-colors ${
              tab === 'custom'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
            Custom Builder
          </button>
        </div>

        {tab === 'catalog' ? (
          <div className="flex-1 overflow-y-auto divide-y divide-[var(--border-hairline)]">
            {allSpecs.map((spec) => {
              const verifiedDatasheetUrl = getVerifiedDatasheetUrl(spec.id);
              return (
              <div
                key={spec.id}
                className="flex flex-col justify-between gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:px-5"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-[var(--ink-primary)]">
                      {spec.model}
                    </span>
                    <span className="font-mono text-[10.5px] text-[var(--ink-muted)]">
                      {spec.uHeight}U · {spec.plug}
                    </span>
                    {spec.isCustom ? (
                      <span className="rounded-[6px] border border-[var(--border-strong)] px-1 font-mono text-[9px] font-bold text-[var(--ink-primary)]">
                        CUSTOM
                      </span>
                    ) : (
                      <span className="font-mono text-[9.5px] text-[var(--ink-subtle)]">
                        v{spec.schemaVersion ?? '1.0'}
                      </span>
                    )}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] tabular-nums text-[var(--ink-muted)]">
                    Max {(spec.maxWatts / 1000).toFixed(2)} kW · Typ{' '}
                    {(spec.typicalWatts / 1000).toFixed(2)} kW · PF{' '}
                    {spec.powerFactor.toFixed(2)} · {spec.psusPerFeed}+{spec.psusPerFeed} PSUs
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--ink-muted)]">
                    <span>
                      Failover:{' '}
                      <strong className="font-semibold text-[var(--ink-primary)]">
                        {spec.failoverBehavior}
                      </strong>
                    </span>
                    {verifiedDatasheetUrl && (
                      <a
                        href={verifiedDatasheetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] underline underline-offset-2 hover:opacity-75"
                      >
                        Datasheet
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => addDeviceFromCatalog(spec.id, 'typical')}
                    className="inline-flex min-h-[36px] flex-1 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3 py-1.5 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)] sm:flex-none"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Typical
                  </button>
                  <button
                    type="button"
                    onClick={() => addDeviceFromCatalog(spec.id, 'max')}
                    className="min-h-[36px] flex-1 cursor-pointer whitespace-nowrap rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 py-1.5 font-mono text-[11px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)] sm:flex-none"
                  >
                    Add Max
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        ) : (
          <form
            onSubmit={handleCreateCustom}
            className="flex flex-1 flex-col space-y-4 overflow-y-auto px-4 py-4 text-xs sm:px-5"
          >
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="custom-vendor"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Vendor
                </label>
                <input
                  id="custom-vendor"
                  type="text"
                  value={vendor}
                  onChange={(e) => setVendor(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 text-xs text-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-model"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Model Name
                </label>
                <input
                  id="custom-model"
                  type="text"
                  required
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 text-xs text-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="custom-category"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Category
                </label>
                <select
                  id="custom-category"
                  value={category}
                  onChange={(e) =>
                    setCategory(e.target.value as HardwareDeviceSpec['category'])
                  }
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 font-mono text-xs text-[var(--ink-primary)]"
                >
                  <option value="compute">AI / GPU Compute</option>
                  <option value="storage">Storage</option>
                  <option value="network">Network Switch</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="custom-u"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Height (1–12U)
                </label>
                <input
                  id="custom-u"
                  type="number"
                  min={1}
                  max={12}
                  value={uHeight}
                  onChange={(e) => setUHeight(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink-primary)]"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-pf"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Power Factor
                </label>
                <input
                  id="custom-pf"
                  type="number"
                  min={0.8}
                  max={0.99}
                  step={0.01}
                  value={powerFactor}
                  onChange={(e) => setPowerFactor(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="custom-typ-kw"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Typical Load (kW)
                </label>
                <input
                  id="custom-typ-kw"
                  type="number"
                  min={0.1}
                  max={40}
                  step={0.1}
                  value={typicalKw}
                  onChange={(e) => setTypicalKw(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink-primary)]"
                />
              </div>
              <div>
                <label
                  htmlFor="custom-max-kw"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Peak / Max Load (kW)
                </label>
                <input
                  id="custom-max-kw"
                  type="number"
                  min={0.1}
                  max={40}
                  step={0.1}
                  value={maxKw}
                  onChange={(e) => setMaxKw(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink-primary)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  PSU Topology
                </div>
                <div className="mt-1 grid grid-cols-3 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                  {([1, 2, 3] as const).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setPsusPerFeed(n);
                        setMinPsusRequired((prev) => Math.min(n * 2, Math.max(1, prev)));
                      }}
                      className={`h-8 cursor-pointer rounded-[8px] font-mono text-[11px] font-semibold ${
                        psusPerFeed === n
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {n}+{n}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                  IEC Cord Plug
                </div>
                <div className="mt-1 grid grid-cols-4 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                  {(['C13', 'C15', 'C19', 'C21'] as const).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPlug(p)}
                      className={`h-8 cursor-pointer rounded-[8px] font-mono text-[10.5px] font-semibold ${
                        plug === p
                          ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="custom-failover"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  N-1 Failover Mode
                </label>
                <select
                  id="custom-failover"
                  value={failoverBehavior}
                  onChange={(e) => {
                    const next = e.target.value as FailoverBehavior;
                    setFailoverBehavior(next);
                    if (next === 'hard-shutdown') {
                      setMinPsusRequired(Math.min(psusPerFeed * 2, psusPerFeed + 1));
                    } else if (minPsusRequired > psusPerFeed) {
                      setMinPsusRequired(psusPerFeed);
                    }
                  }}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 font-mono text-xs text-[var(--ink-primary)]"
                >
                  <option value="seamless">Seamless 2N Transfer</option>
                  <option value="cold-redundancy">Cold Redundancy (0A Standby)</option>
                  <option value="gpu-power-brake">GPU Power Brake (Throttle)</option>
                  <option value="hard-shutdown">Hard Shutdown if &lt; Min PSUs</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="custom-min-psus"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]"
                >
                  Min PSUs Required (1–{psusPerFeed * 2})
                </label>
                <input
                  id="custom-min-psus"
                  type="number"
                  min={1}
                  max={psusPerFeed * 2}
                  value={minPsusRequired}
                  onChange={(e) => setMinPsusRequired(Number(e.target.value))}
                  className="mt-1 h-9 w-full rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 font-mono text-xs tabular-nums text-[var(--ink-primary)]"
                />
              </div>
            </div>

            {failoverBehavior === 'gpu-power-brake' && (
              <div>
                <div className="flex items-center justify-between font-mono text-[10px] text-[var(--ink-muted)]">
                  <label htmlFor="custom-throttle-pct">Power Brake Cap on Feed Loss</label>
                  <span className="font-bold text-[var(--ink-primary)]">
                    {Math.round(failoverLoadFactor * 100)}%
                  </span>
                </div>
                <input
                  id="custom-throttle-pct"
                  type="range"
                  min={50}
                  max={95}
                  step={5}
                  value={Math.round(failoverLoadFactor * 100)}
                  onChange={(e) => setFailoverLoadFactor(Number(e.target.value) / 100)}
                  className="mt-1 w-full cursor-pointer accent-[var(--ink-primary)]"
                />
              </div>
            )}

            <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] p-3 font-mono text-[11px] tabular-nums">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                Live Cord Telemetry Preview ({vLN}V L-N)
              </div>
              <div className="mt-1.5 grid grid-cols-2 gap-2">
                <div>
                  <span className="text-[var(--ink-muted)]">Normal ({livePreview.psuTotal} cords):</span>{' '}
                  <strong className="text-[var(--ink-primary)]">
                    {livePreview.normalCordAmps.toFixed(2)}A/cord
                  </strong>
                </div>
                <div>
                  <span className="text-[var(--ink-muted)]">N-1 Worst-Case:</span>{' '}
                  <strong
                    className={
                      livePreview.n1CordAmps > 16
                        ? 'text-[var(--fault-ink)]'
                        : 'text-[var(--ink-primary)]'
                    }
                  >
                    {livePreview.n1CordAmps > 16 ? '× ' : ''}
                    {livePreview.n1CordAmps === 0
                      ? 'Offline (Under-PSU)'
                      : `${livePreview.n1CordAmps.toFixed(2)}A/cord`}
                  </strong>
                </div>
              </div>
            </div>

            {formError && (
              <div className="rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] px-3 py-2 font-mono text-[11px] font-semibold text-[var(--fault-surface-ink)]">
                × {formError}
              </div>
            )}

            <div className="mt-auto flex items-center justify-end gap-2 border-t border-[var(--border-hairline)] pt-3">
              <button
                type="button"
                onClick={() => setAddDeviceOpen(false)}
                className="min-h-[38px] cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-3.5 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                data-testid="btn-create-custom-hardware"
                className="inline-flex min-h-[38px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-4 font-mono text-[11px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
              >
                <Plus className="h-3.5 w-3.5" />
                Save &amp; Mount Chassis
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
