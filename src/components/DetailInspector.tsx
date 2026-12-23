import React, { useMemo, useState } from 'react';
import { ArrowRightLeft, ExternalLink, Trash2, X } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { PDU_CATALOG, getPduSpec } from '../engine/powerEngine';
import { getVerifiedDatasheetUrl } from '../data/catalogLoader';
import { formatTemperature } from '../engine/rowEngine';
import { isPlugCompatible } from '../types/power';
import { formatDeviceStatusLabel } from '../utils/statusCopy';
import { formatSocketShort, IecSocketGlyph, PhasePatternSwatch } from './PduColumn';

export function DetailInspector() {
  const selected = useRackStore((s) => s.selected);
  const inspectorOpen = useRackStore((s) => s.inspectorOpen);
  const evaluation = useRackStore((s) => s.evaluation);
  const devices = useRackStore((s) => s.devices);
  const racks = useRackStore((s) => s.racks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const settings = useRackStore((s) => s.settings);
  const closeInspector = useRackStore((s) => s.closeInspector);
  const setPduModel = useRackStore((s) => s.setPduModel);
  const setDeviceLoadMode = useRackStore((s) => s.setDeviceLoadMode);
  const setDeviceThirdHarmonic = useRackStore((s) => s.setDeviceThirdHarmonic);
  const reassignCord = useRackStore((s) => s.reassignCord);
  const autoPatchSelectedDevice = useRackStore((s) => s.autoPatchSelectedDevice);
  const moveDeviceToRack = useRackStore((s) => s.moveDeviceToRack);
  const removeDevice = useRackStore((s) => s.removeDevice);

  const otherRacks = useMemo(
    () => racks.filter((r) => r.id !== activeRackId),
    [activeRackId, racks]
  );
  const [showMoveMenu, setShowMoveMenu] = useState(false);

  const occupiedBySocket = useMemo(() => {
    const map = new Map<string, string>();
    for (const d of devices) {
      d.feedA.forEach((c, idx) => {
        map.set(`${c.pduSide}:${c.branchId}:${c.outletIndex}`, `${d.instanceId}:A:${idx}`);
      });
      d.feedB.forEach((c, idx) => {
        map.set(`${c.pduSide}:${c.branchId}:${c.outletIndex}`, `${d.instanceId}:B:${idx}`);
      });
    }
    return map;
  }, [devices]);

  if (!inspectorOpen || !selected) return null;

  return (
    <>
      <div
        aria-hidden="true"
        onClick={closeInspector}
        className="fixed inset-0 z-30 bg-black/45 xl:hidden"
      />
      <aside
        aria-label="Detail inspector"
        data-testid="detail-inspector"
        className="fixed inset-x-0 bottom-0 z-40 flex max-h-[86dvh] w-full shrink-0 flex-col rounded-t-[12px] border-t border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] surface-panel sm:inset-y-0 sm:left-auto sm:right-0 sm:h-full sm:max-h-none sm:w-[380px] sm:max-w-[92vw] sm:rounded-none sm:border-l sm:border-t-0 xl:static xl:z-auto xl:w-[368px] xl:border-[var(--border-hairline)]"
      >
        <div
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-[6px] bg-[var(--border-strong)] sm:hidden"
        />
        {selected.kind === 'pdu'
          ? (() => {
              const pdu =
                selected.side === 'A'
                  ? evaluation.pduA
                  : selected.side === 'C' && evaluation.pduC
                  ? evaluation.pduC
                  : evaluation.pduB;
              const maxScale = Math.max(pdu.spec.neutralRatedAmps, pdu.totalNeutralAmps, 1);
              const fPct = (pdu.fundamentalNeutralAmps / maxScale) * 100;
              const hPct = (pdu.triplenHarmonicNeutralAmps / maxScale) * 100;
              const isDerated = pdu.deratingFactor < 0.999;

              return (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        PDU {pdu.side} Inspector
                      </div>
                      <h2 className="mt-0.5 truncate text-sm font-bold tracking-tight text-[var(--ink-primary)]">
                        {pdu.spec.model}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={closeInspector}
                      aria-label="Close inspector"
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-transparent text-[var(--ink-muted)] hover:border-[var(--border-hairline)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto text-xs">
                    {/* Hardware Model Selector */}
                    <section className="px-4 py-3.5">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        Vertical 0U PDU Hardware
                      </div>
                      <div className="mt-2 divide-y divide-[var(--border-hairline)] border border-[var(--border-hairline)]">
                        {PDU_CATALOG.map((p) => {
                          const active = p.id === pdu.spec.id;
                          return (
                            <button
                              key={p.id}
                              type="button"
                              onClick={() => setPduModel(pdu.side, p.id)}
                              aria-pressed={active}
                              className={`w-full cursor-pointer px-3 py-2 text-left transition-colors ${
                                active
                                  ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--bg-surface-alt)]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="truncate font-semibold">{p.model}</span>
                                <span className="shrink-0 font-mono text-[10px] tabular-nums opacity-85">
                                  {p.capacityKva} kVA
                                </span>
                              </div>
                              <div className="mt-0.5 font-mono text-[9.5px] opacity-80">
                                {p.phaseLayout} · {p.breakerTech} · {p.outletSummary}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </section>

                    {/* Phase Balance & Thermal Physics */}
                    <section className="px-4 py-3.5">
                      <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                        Phase Balance &amp; Breaker Physics
                      </h3>
                      <div className="mt-2.5 grid grid-cols-3 divide-x divide-[var(--border-hairline)] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono tabular-nums">
                        {(['L1', 'L2', 'L3'] as const).map((ph) => (
                          <div key={ph} className="px-2.5 py-2">
                            <div className="flex items-center gap-1.5 text-[10px] font-bold text-[var(--ink-primary)]">
                              <PhasePatternSwatch phase={ph} className="h-2 w-3.5 shrink-0" />
                              <span>{ph}</span>
                            </div>
                            <div className="mt-0.5 text-sm font-bold text-[var(--ink-primary)]">
                              {pdu.phaseAmps[ph].toFixed(1)}
                              <span className="ml-0.5 text-[10px] font-normal text-[var(--ink-muted)]">
                                A
                              </span>
                            </div>
                            <div className="text-[10px] text-[var(--ink-muted)]">
                              {pdu.isDeltaTopology
                                ? 'Δ L-L'
                                : `H3 ${pdu.phaseHarmonicAmps[ph].toFixed(1)}A`}
                            </div>
                          </div>
                        ))}
                      </div>
                      <dl className="mt-3 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--ink-muted)]">Current Unbalance</dt>
                          <dd
                            className={`font-mono font-semibold tabular-nums ${
                              pdu.unbalanceSeverity === 'critical'
                                ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1 font-bold text-[var(--fault-badge-ink)]'
                                : pdu.unbalanceSeverity === 'warning'
                                ? 'font-bold text-[var(--warn-ink)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {pdu.unbalanceSeverity === 'critical'
                              ? '× '
                              : pdu.unbalanceSeverity === 'warning'
                              ? '! '
                              : ''}
                            {pdu.currentUnbalancePct.toFixed(1)}% (warn &gt;15%, crit &gt;20%)
                          </dd>
                        </div>
                        <div className="flex items-center justify-between">
                          <dt className="text-[var(--ink-muted)]">
                            Thermal Factor @ {formatTemperature(evaluation.ambientTempC, settings.tempUnit)}
                          </dt>
                          <dd
                            className={`font-mono tabular-nums ${
                              isDerated
                                ? 'font-bold text-[var(--warn-ink)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {isDerated ? '! ' : ''}×{pdu.deratingFactor.toFixed(2)} ({pdu.spec.breakerTech})
                          </dd>
                        </div>
                      </dl>
                    </section>

                    {/* Wye Neutral Current Breakdown (Solid I_F + Hatched I_3N) */}
                    <section className="px-4 py-3.5">
                      <div className="flex items-center justify-between">
                        <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                          {pdu.isDeltaTopology
                            ? 'Neutral Conductor (I_N)'
                            : 'Wye Neutral Current (I_N)'}
                        </h3>
                        {pdu.isDeltaTopology ? (
                          <span
                            data-testid="inspector-delta-neutral"
                            className="font-mono text-xs font-semibold text-[var(--ink-subtle)]"
                          >
                            N/A — Delta
                          </span>
                        ) : (
                          <span
                            className={`font-mono text-sm font-bold tabular-nums ${
                              pdu.neutralWarning
                                ? 'rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 text-[var(--warn-badge-ink)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {pdu.neutralWarning ? '! ' : ''}
                            {pdu.totalNeutralAmps.toFixed(2)} A
                          </span>
                        )}
                      </div>

                      {pdu.isDeltaTopology ? (
                        <div className="mt-2 border border-[var(--border-hairline)] bg-[var(--bg-inset)] px-3 py-2.5 text-[11px] leading-snug text-[var(--ink-muted)]">
                          <div className="font-mono text-[10px] font-bold uppercase text-[var(--ink-primary)]">
                            N/A — 208V 3-Phase Delta Topology
                          </div>
                          <p className="mt-1 text-pretty">
                            3-wire Delta distributions feed PSUs line-to-line without a neutral
                            return wire. Neutral harmonic current is 0.0 A; line currents follow
                            exact phasor sums (I_L1 = |I_AB − I_CA|).
                          </p>
                        </div>
                      ) : (
                        <>
                          <svg
                            viewBox="0 0 300 14"
                            className="mt-2 h-3.5 w-full overflow-hidden rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-inset)]"
                            role="img"
                            aria-label="Wye neutral current composition"
                          >
                            <defs>
                              <pattern
                                id="harmonic-hatch"
                                width="5"
                                height="5"
                                patternUnits="userSpaceOnUse"
                                patternTransform="rotate(45)"
                              >
                                <line
                                  x1="0"
                                  y1="0"
                                  x2="0"
                                  y2="5"
                                  stroke="var(--ink-primary)"
                                  strokeWidth="1.5"
                                />
                              </pattern>
                            </defs>
                            <rect
                              x={0}
                              y={0}
                              width={Math.min(300, fPct * 3)}
                              height={14}
                              fill="var(--ink-primary)"
                            />
                            <rect
                              x={Math.min(300, fPct * 3)}
                              y={0}
                              width={Math.min(300 - fPct * 3, hPct * 3)}
                              height={14}
                              fill="url(#harmonic-hatch)"
                            />
                            <line
                              x1={240}
                              y1={0}
                              x2={240}
                              y2={14}
                              stroke="var(--fault-stroke)"
                              strokeWidth={1.5}
                            />
                          </svg>

                          <dl className="mt-2 space-y-1 font-mono text-[10.5px] tabular-nums text-[var(--ink-muted)]">
                            <div className="flex justify-between">
                              <dt className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                                <span className="inline-block h-2 w-3 bg-[var(--ink-primary)]" />
                                Fundamental (I_F)
                              </dt>
                              <dd className="text-[var(--ink-primary)]">
                                {pdu.fundamentalNeutralAmps.toFixed(2)} A
                              </dd>
                            </div>
                            <div className="flex justify-between">
                              <dt className="flex items-center gap-1.5 font-semibold text-[var(--ink-primary)]">
                                <span className="inline-block h-2 w-3 border border-[var(--ink-primary)] bg-[var(--bg-inset)]" />
                                3rd Harmonic (I_3N · Hatched)
                              </dt>
                              <dd className="text-[var(--ink-primary)]">
                                {pdu.triplenHarmonicNeutralAmps.toFixed(2)} A
                              </dd>
                            </div>
                            <div className="flex justify-between">
                              <dt>80% thermal warning limit</dt>
                              <dd>{(pdu.spec.neutralRatedAmps * 0.8).toFixed(1)} A</dd>
                            </div>
                          </dl>
                        </>
                      )}
                    </section>

                    {/* Branch Breaker Schedule */}
                    <section className="px-4 py-3.5">
                      <h3 className="mb-2 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                        Branch Breakers &amp; Assigned Cords
                      </h3>
                      <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                        {pdu.branches.map((br) => (
                          <div
                            key={br.branchId}
                            className={`py-2.5 ${
                              br.tripped
                                ? '-mx-4 bg-[var(--fault-surface-bg)] px-4 text-[var(--fault-surface-ink)]'
                                : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            <div className="flex items-center justify-between font-mono tabular-nums">
                              <span className="inline-flex items-center gap-1.5 font-bold">
                                <PhasePatternSwatch phase={br.phase} className="h-2 w-3 shrink-0" />
                                {br.branchId} · {br.phase}
                              </span>
                              <span
                                className={
                                  br.tripped
                                    ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1 font-bold text-[var(--fault-badge-ink)]'
                                    : br.severity === 'warning'
                                    ? 'font-bold text-[var(--warn-ink)]'
                                    : 'font-semibold'
                                }
                              >
                                {br.tripped ? '× ' : br.severity === 'warning' ? '! ' : ''}
                                {br.totalAmps.toFixed(2)} / {br.effectiveTripAmps.toFixed(1)} A
                                {isDerated ? ` (of ${br.ratedAmps}A)` : ''}
                              </span>
                            </div>
                            <div className="mt-0.5 font-mono text-[10px] opacity-75 tabular-nums">
                              2N 40% ceiling: {br.twoNCeilingAmps.toFixed(1)} A · {br.cords.length}{' '}
                              cord(s)
                            </div>
                            {br.cords.length > 0 && (
                              <ul className="mt-1.5 space-y-1 pl-2">
                                {br.cords.map((c, i) => (
                                  <li
                                    key={`${c.deviceId}-${c.cordIndex}-${i}`}
                                    className="flex items-center justify-between gap-2 text-[11px]"
                                  >
                                    <span className="truncate">
                                      {c.deviceLabel}{' '}
                                      <span className="font-mono text-[10px] opacity-75">
                                        ({c.plug} → #{c.outletIndex + 1})
                                      </span>
                                    </span>
                                    <span className="shrink-0 font-mono font-semibold tabular-nums">
                                      {c.standbyColdRedundancy ? 'STBY 0A' : `${c.amps.toFixed(1)} A`}
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        ))}
                      </div>
                    </section>
                  </div>
                </>
              );
            })()
          : (() => {
              const devEval = evaluation.devices.find(
                (d) => d.instanceId === selected.instanceId
              );
              const devInst = devices.find((d) => d.instanceId === selected.instanceId);
              if (!devEval || !devInst) return null;

              const pduASpec = getPduSpec(evaluation.pduA.spec.id);
              const pduBSpec = getPduSpec(evaluation.pduB.spec.id);

              return (
                <>
                  <div className="flex items-start justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-3">
                    <div className="min-w-0">
                      <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[var(--ink-muted)]">
                        U{devEval.uStart}–U{devEval.uStart + devEval.uHeight - 1} ·{' '}
                        {devEval.spec.vendor}
                      </div>
                      <h2 className="mt-0.5 truncate text-sm font-bold tracking-tight text-[var(--ink-primary)]">
                        {devEval.label}
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={closeInspector}
                      aria-label="Close inspector"
                      className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border border-transparent text-[var(--ink-muted)] hover:border-[var(--border-hairline)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex-1 divide-y divide-[var(--border-hairline)] overflow-y-auto text-xs">
                    {/* Monochrome Status Strip */}
                    <section
                      className={`px-4 py-3 ${
                        devEval.status === 'HARD_SHUTDOWN'
                          ? 'bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
                          : devEval.status === 'THROTTLED'
                          ? 'bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
                          : 'bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold uppercase tracking-wide">
                        {devEval.status === 'HARD_SHUTDOWN' && (
                          <span className="rounded-[8px] bg-[var(--fault-badge-bg)] px-1 text-[10px] text-[var(--fault-badge-ink)]">
                            ×
                          </span>
                        )}
                        {devEval.status === 'THROTTLED' && (
                          <span className="rounded-[8px] border border-[var(--warn-border)] px-1 text-[10px]">
                            !
                          </span>
                        )}
                        <span>{formatDeviceStatusLabel(devEval.status)}</span>
                      </div>
                      <p className="mt-1 text-[11.5px] leading-snug text-pretty">
                        {devEval.statusReason}
                      </p>
                    </section>

                    {/* Key Electrical Metrics */}
                    <section className="grid grid-cols-2 divide-x divide-[var(--border-hairline)] font-mono tabular-nums text-[11px]">
                      <div className="px-4 py-3">
                        <div className="text-[9.5px] uppercase text-[var(--ink-muted)]">
                          Active / Nominal
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-[var(--ink-primary)]">
                          {(devEval.activeWatts / 1000).toFixed(2)}
                          <span className="ml-1 text-[10px] font-normal text-[var(--ink-muted)]">
                            / {(devEval.nominalWatts / 1000).toFixed(2)} kW
                          </span>
                        </div>
                      </div>
                      <div className="px-4 py-3">
                        <div className="text-[9.5px] uppercase text-[var(--ink-muted)]">
                          Power Factor · Plug
                        </div>
                        <div className="mt-0.5 text-sm font-bold text-[var(--ink-primary)]">
                          {devEval.spec.powerFactor.toFixed(2)}
                          <span className="ml-1 text-[10px] font-normal text-[var(--ink-muted)]">
                            · IEC {devEval.spec.plug}
                          </span>
                        </div>
                      </div>
                    </section>

                    {/* Load Mode & Harmonics Controls */}
                    <section className="space-y-4 px-4 py-3.5">
                      <div>
                        <div className="mb-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                          Power Draw Profile
                        </div>
                        <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5">
                          <button
                            type="button"
                            onClick={() => setDeviceLoadMode(devInst.instanceId, 'typical')}
                            className={`min-h-[34px] cursor-pointer rounded-[8px] py-1.5 font-mono text-[11px] font-semibold tabular-nums ${
                              devInst.loadMode === 'typical'
                                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            Typical ({(devEval.spec.typicalWatts / 1000).toFixed(1)} kW)
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeviceLoadMode(devInst.instanceId, 'max')}
                            className={`min-h-[34px] cursor-pointer rounded-[8px] py-1.5 font-mono text-[11px] font-semibold tabular-nums ${
                              devInst.loadMode === 'max'
                                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                            }`}
                          >
                            Max ({(devEval.spec.maxWatts / 1000).toFixed(1)} kW)
                          </button>
                        </div>
                      </div>

                      <div className={evaluation.isDeltaTopology ? 'opacity-55' : ''}>
                        <div className="flex items-center justify-between text-[11px]">
                          <label
                            htmlFor="dev-h3"
                            className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]"
                          >
                            3rd Harmonic Ratio (SMPS)
                          </label>
                          <span className="font-mono font-semibold tabular-nums text-[var(--ink-primary)]">
                            {evaluation.isDeltaTopology
                              ? 'N/A — Delta'
                              : `${Math.round(
                                  (devInst.thirdHarmonicRatio ??
                                    devEval.spec.defaultThirdHarmonicRatio) * 100
                                )}%`}
                          </span>
                        </div>
                        <input
                          id="dev-h3"
                          type="range"
                          min={0}
                          max={50}
                          step={2}
                          disabled={evaluation.isDeltaTopology}
                          value={Math.round(
                            (devInst.thirdHarmonicRatio ??
                              devEval.spec.defaultThirdHarmonicRatio) * 100
                          )}
                          onChange={(e) =>
                            setDeviceThirdHarmonic(devInst.instanceId, Number(e.target.value) / 100)
                          }
                          className="mt-1.5 w-full cursor-pointer accent-[var(--ink-primary)] disabled:cursor-not-allowed"
                        />
                      </div>
                    </section>

                    {/* Move Server to Another Rack (Multi-Rack Row Relocation) */}
                    {otherRacks.length > 0 && (
                      <section className="px-4 py-3.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                            Move Server to Rack…
                          </span>
                          <button
                            type="button"
                            data-testid="btn-toggle-move-rack"
                            onClick={() => setShowMoveMenu((v) => !v)}
                            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 font-mono text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                          >
                            <ArrowRightLeft className="h-3 w-3" aria-hidden="true" />
                            {showMoveMenu ? 'Hide Racks' : `Select Rack (${otherRacks.length})`}
                          </button>
                        </div>
                        {showMoveMenu && (
                          <div className="mt-2 max-h-36 divide-y divide-[var(--border-hairline)] overflow-y-auto border border-[var(--border-strong)]">
                            {otherRacks.map((r) => (
                              <button
                                key={r.id}
                                type="button"
                                data-testid={`btn-move-to-${r.id}`}
                                onClick={() => {
                                  moveDeviceToRack(devInst.instanceId, r.id);
                                  setShowMoveMenu(false);
                                }}
                                className="flex w-full cursor-pointer items-center justify-between gap-2 bg-[var(--bg-surface)] px-2.5 py-1.5 text-left font-mono text-[10.5px] text-[var(--ink-primary)] transition-colors hover:bg-[var(--btn-solid-bg)] hover:text-[var(--btn-solid-ink)]"
                              >
                                <span className="truncate font-semibold">{r.name}</span>
                                <span className="shrink-0 text-[9.5px] opacity-75">
                                  {r.location} →
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </section>
                    )}

                    {/* Tactile Keyed Branch + Socket Matrix Picker */}
                    <section className="px-4 py-3.5">
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <h3 className="font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
                          Keyed Cord Patching ({devEval.spec.plug})
                        </h3>
                        <button
                          type="button"
                          onClick={() => autoPatchSelectedDevice(devInst.instanceId)}
                          className="cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                        >
                          Auto-Patch (O)
                        </button>
                      </div>

                      {devInst.feedA.length === 0 && devInst.feedB.length === 0 && (
                        <div className="mb-3 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] px-3 py-2 font-mono text-[10.5px] text-[var(--fault-surface-ink)]">
                          × Power cords detached (Move mode). Press <strong>O</strong> or click{' '}
                          <strong>Auto-Patch (O)</strong> above to re-route PSUs.
                        </div>
                      )}

                      {(['A', 'B'] as const).map((feed) => {
                        const spec = feed === 'A' ? pduASpec : pduBSpec;
                        const pduEval = feed === 'A' ? evaluation.pduA : evaluation.pduB;
                        const cords = feed === 'A' ? devInst.feedA : devInst.feedB;

                        return (
                          <div key={feed} className="mb-4 last:mb-0">
                            <div className="mb-1.5 font-mono text-[10px] font-semibold text-[var(--ink-muted)]">
                              Feed {feed} → PDU {feed} ({spec.model})
                            </div>
                            <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                              {cords.map((c, idx) => {
                                const br =
                                  spec.branches.find((b) => b.id === c.branchId) ??
                                  spec.branches[0];
                                const socket = br.outletTypes[c.outletIndex] ?? 'C13';
                                const compat = isPlugCompatible(devEval.spec.plug, socket);
                                const cordEval = devEval.cords.find(
                                  (ec) => ec.feed === feed && ec.cordIndex === idx
                                );
                                const collision = Boolean(cordEval?.outletCollision);
                                const selfToken = `${devInst.instanceId}:${feed}:${idx}`;

                                return (
                                  <div
                                    key={`${feed}-${idx}`}
                                    className={`py-2.5 ${
                                      !compat || collision
                                        ? '-mx-4 bg-[var(--fault-surface-bg)] px-4'
                                        : ''
                                    }`}
                                  >
                                    <div className="flex items-center justify-between gap-2 font-mono text-[10px]">
                                      <span className="inline-flex items-center gap-1.5 font-bold">
                                        <PhasePatternSwatch
                                          phase={br.phase}
                                          className="h-2 w-3 shrink-0"
                                        />
                                        Cord {feed}
                                        {idx + 1} · {br.id} ({br.phase}) #{c.outletIndex + 1}
                                      </span>
                                      <span className="tabular-nums opacity-85">
                                        {cordEval?.standbyColdRedundancy
                                          ? 'STBY 0A'
                                          : `${(cordEval?.amps ?? 0).toFixed(1)} A`}
                                      </span>
                                    </div>

                                    <div
                                      className="mt-1.5 grid grid-cols-6 gap-1"
                                      role="group"
                                      aria-label={`Feed ${feed} cord ${idx + 1} branch`}
                                    >
                                      {spec.branches.map((b) => {
                                        const isCurBr = b.id === c.branchId;
                                        const brEval = pduEval.branches.find(
                                          (be) => be.branchId === b.id
                                        );
                                        return (
                                          <button
                                            key={b.id}
                                            type="button"
                                            onClick={() => {
                                              const firstCompat = b.outletTypes.findIndex(
                                                (ot, oi) => {
                                                  if (!isPlugCompatible(devEval.spec.plug, ot))
                                                    return false;
                                                  const occ = occupiedBySocket.get(
                                                    `${feed}:${b.id}:${oi}`
                                                  );
                                                  return !occ || occ === selfToken;
                                                }
                                              );
                                              const nextOutlet =
                                                firstCompat >= 0
                                                  ? firstCompat
                                                  : Math.min(c.outletIndex, b.outletCount - 1);
                                              reassignCord(devInst.instanceId, feed, idx, {
                                                pduSide: feed,
                                                branchId: b.id,
                                                outletIndex: nextOutlet,
                                              });
                                            }}
                                            className={`flex cursor-pointer flex-col items-center rounded-[8px] border py-1 font-mono text-[9px] leading-tight transition-colors ${
                                              isCurBr
                                                ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] font-bold text-[var(--btn-solid-ink)]'
                                                : brEval?.tripped
                                                ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
                                                : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                                            }`}
                                          >
                                            <span>{b.id}</span>
                                            <span className="text-[7.5px] opacity-80">
                                              {b.phase}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    <div
                                      className="mt-1.5 grid gap-1"
                                      style={{
                                        gridTemplateColumns: `repeat(${br.outletTypes.length}, minmax(0, 1fr))`,
                                      }}
                                      role="group"
                                      aria-label={`Feed ${feed} cord ${idx + 1} outlet`}
                                    >
                                      {br.outletTypes.map((ot, oi) => {
                                        const isCurrent = oi === c.outletIndex;
                                        const otCompat = isPlugCompatible(devEval.spec.plug, ot);
                                        const occ = occupiedBySocket.get(
                                          `${feed}:${br.id}:${oi}`
                                        );
                                        const takenByOther = Boolean(occ && occ !== selfToken);

                                        return (
                                          <button
                                            key={oi}
                                            type="button"
                                            disabled={!otCompat && !isCurrent}
                                            onClick={() =>
                                              reassignCord(devInst.instanceId, feed, idx, {
                                                pduSide: feed,
                                                branchId: br.id,
                                                outletIndex: oi,
                                              })
                                            }
                                            title={
                                              !otCompat
                                                ? `Incompatible: ${devEval.spec.plug} plug rejected by #${oi + 1} ${ot}`
                                                : takenByOther
                                                ? `#${oi + 1} ${ot} currently occupied (clicking flags collision)`
                                                : `Patch to #${oi + 1} ${ot}`
                                            }
                                            className={`flex flex-col items-center justify-center rounded-[6px] border py-1 font-mono text-[7.5px] leading-none transition-colors ${
                                              isCurrent
                                                ? compat && !collision
                                                  ? 'cursor-pointer border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] font-bold text-[var(--btn-solid-ink)]'
                                                  : 'cursor-pointer border-[var(--fault-border)] bg-[var(--fault-badge-bg)] font-bold text-[var(--fault-badge-ink)]'
                                                : !otCompat
                                                ? 'cursor-not-allowed border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-subtle)] opacity-35'
                                                : takenByOther
                                                ? 'cursor-pointer border-[var(--warn-border)] border-dashed bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
                                                : 'cursor-pointer border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                                            }`}
                                          >
                                            <IecSocketGlyph
                                              socketType={ot}
                                              className="h-[10px] w-[14px]"
                                            />
                                            <span className="mt-0.5">
                                              #{oi + 1} {formatSocketShort(ot)}
                                            </span>
                                          </button>
                                        );
                                      })}
                                    </div>

                                    {(!compat || collision) && (
                                      <div className="mt-1.5 flex items-center gap-1.5 font-mono text-[10px] font-bold text-[var(--fault-ink)]">
                                        <span>×</span>
                                        <span>
                                          {!compat
                                            ? `Plug mismatch: ${devEval.spec.plug} rejected by ${socket}`
                                            : 'Outlet collision: socket shared with another cord'}
                                        </span>
                                      </div>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </section>

                    {/* Datasheet & Removal */}
                    <section className="space-y-3 px-4 py-3.5">
                      <p className="text-[11px] leading-relaxed text-[var(--ink-muted)] text-pretty">
                        {devEval.spec.notes}
                      </p>
                      {(() => {
                        const verifiedDatasheetUrl = getVerifiedDatasheetUrl(devEval.spec.id);
                        return (
                          verifiedDatasheetUrl && (
                            <a
                              href={verifiedDatasheetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-[var(--ink-primary)] underline underline-offset-2 hover:opacity-75"
                            >
                              Manufacturer Datasheet
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )
                        );
                      })()}
                      <button
                        type="button"
                        onClick={() => removeDevice(devInst.instanceId)}
                        className="inline-flex min-h-[36px] w-full cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-surface-bg)] py-2 font-mono text-[11px] font-semibold text-[var(--fault-surface-ink)] transition-colors hover:bg-[var(--fault-badge-bg)] hover:text-[var(--fault-badge-ink)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        Remove Chassis from Rack
                      </button>
                    </section>
                  </div>
                </>
              );
            })()}
      </aside>
    </>
  );
}
