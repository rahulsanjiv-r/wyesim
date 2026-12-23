import React, { useMemo, useState, useTransition } from 'react';
import {
  Copy,
  Layers,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { getDeviceSpec } from '../engine/powerEngine';
import { formatTemperature } from '../engine/rowEngine';
import { RackEvaluation, RackRecord, RackRole } from '../types/power';
import { PHASE_VISUAL } from '../utils/phaseStyle';
import { PhasePatternSwatch } from './PduColumn';
import {
  BreakerClosedIcon,
  BreakerOpenIcon,
  PhaseBalanceIcon,
} from './icons/TechnicalIcons';

type GroupByMode = 'location' | 'role' | 'flat';

const RACK_ROLES: RackRole[] = ['AI Compute', 'Storage', 'Network', 'Mixed'];

interface LodRackCardProps {
  rack: RackRecord;
  ev: RackEvaluation;
  isActive: boolean;
  uNumbering: 'bottom-up' | 'top-down';
  tempUnit: 'C' | 'F';
  canDelete: boolean;
  onSelect: () => void;
  onDuplicate: () => void;
  onDelete: () => void;
}

/**
 * Ultra-lightweight LOD Bird's-Eye Rack Tile:
 * Mounts ZERO SVG patch cables and ZERO interactive faceplates—pure positioned <div> bars
 * so 50+ racks render and pan effortlessly at 60fps.
 */
const LodRackCard = React.memo(function LodRackCard({
  rack,
  ev,
  isActive,
  uNumbering,
  tempUnit,
  canDelete,
  onSelect,
  onDuplicate,
  onDelete,
}: LodRackCardProps) {
  const hasFault =
    ev.trippedBranchCount > 0 ||
    ev.hardShutdownCount > 0 ||
    ev.plugMismatchCount > 0 ||
    ev.outletCollisionCount > 0;
  const hasWarn = !hasFault && (ev.throttledCount > 0 || ev.overallStatus === 'warning');
  const maxUnbal = Math.max(
    ev.pduA.currentUnbalancePct,
    ev.pduB.currentUnbalancePct,
    ev.pduC?.currentUnbalancePct ?? 0
  );
  const usedU = rack.devices.reduce(
    (sum, d) => sum + getDeviceSpec(d.catalogId).uHeight,
    0
  );
  const maxPhase = Math.max(
    ev.pduA.phaseAmps.L1 + ev.pduB.phaseAmps.L1,
    ev.pduA.phaseAmps.L2 + ev.pduB.phaseAmps.L2,
    ev.pduA.phaseAmps.L3 + ev.pduB.phaseAmps.L3,
    1
  );

  const devEvalMap = useMemo(() => {
    const m = new Map<string, RackEvaluation['devices'][number]>();
    for (const d of ev.devices) m.set(d.instanceId, d);
    return m;
  }, [ev.devices]);

  return (
    <article
      data-testid={`lod-rack-${rack.id}`}
      className={`group flex flex-col rounded-[12px] surface-panel border transition-colors ${
        hasFault
          ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)]'
          : isActive
          ? 'border-[var(--ink-primary)] bg-[var(--bg-surface)]'
          : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] hover:border-[var(--ink-primary)]'
      }`}
    >
      {/* Top Tile Bar */}
      <div
        className={`flex items-center justify-between gap-1.5 border-b px-2.5 py-1.5 ${
          isActive && !hasFault
            ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            : hasFault
            ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
        }`}
      >
        <button
          type="button"
          onClick={onSelect}
          className="min-w-0 flex-1 cursor-pointer text-left focus-visible:outline-none"
        >
          <div className="truncate font-mono text-[11px] font-bold tracking-tight">
            {rack.name}
          </div>
          <div className="truncate font-mono text-[9px] opacity-75">
            {rack.role} · {rack.location}
          </div>
        </button>

        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDuplicate();
            }}
            data-testid={`btn-duplicate-${rack.id}`}
            title={`Duplicate ${rack.name}`}
            aria-label={`Duplicate ${rack.name}`}
            className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[8px] opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
          >
            <Copy className="h-3 w-3" aria-hidden="true" />
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete();
              }}
              data-testid={`btn-delete-${rack.id}`}
              title={`Delete ${rack.name}`}
              aria-label={`Delete ${rack.name}`}
              className="flex h-6 w-6 cursor-pointer items-center justify-center rounded-[8px] opacity-70 hover:bg-black/10 hover:opacity-100 dark:hover:bg-white/10"
            >
              <Trash2 className="h-3 w-3" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Clickable LOD Body: Tall Vertical 42U Cabinet Silhouette (Left) + Uncramped Phase Stack (Right) */}
      <button
        type="button"
        onClick={onSelect}
        className="flex flex-1 cursor-pointer items-stretch gap-3 p-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ink-primary)]"
      >
        {/* Left: Authentic Tall Vertical 42U Cabinet Elevation + Flank Busbars A & B (Pure DIVs, 0 SVGs) */}
        <div
          aria-hidden="true"
          className="flex shrink-0 items-stretch gap-1"
        >
          {/* Vertical Busbar A Status Rail */}
          <div
            className={`w-[3px] rounded-[8px] ${
              !ev.feedAOnline || ev.pduA.trippedBranches.length > 0
                ? 'bg-[var(--fault-badge-bg)]'
                : 'bg-[var(--ink-primary)]'
            }`}
          />

          {/* True Vertical 42U Cabinet Frame (~1:2.85 aspect ratio matching 600x2000mm EIA-310) */}
          <div className="relative h-[168px] w-[58px] overflow-hidden rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)]">
            {/* Subtle U31 / U21 / U11 elevation hairlines */}
            <div className="pointer-events-none absolute inset-x-0 top-1/4 h-px bg-[var(--border-hairline)] opacity-60" />
            <div className="pointer-events-none absolute inset-x-0 top-1/2 h-px bg-[var(--border-hairline)]" />
            <div className="pointer-events-none absolute inset-x-0 top-3/4 h-px bg-[var(--border-hairline)] opacity-60" />

            {rack.devices.map((dev) => {
              const spec = getDeviceSpec(dev.catalogId);
              const devEv = devEvalMap.get(dev.instanceId);
              const heightPct = (spec.uHeight / 42) * 100;
              const bottomPct = ((dev.uStart - 1) / 42) * 100;
              const topPct =
                uNumbering === 'top-down'
                  ? bottomPct
                  : 100 - bottomPct - heightPct;

              const isDevFault =
                devEv?.status === 'HARD_SHUTDOWN' ||
                devEv?.hasPlugMismatch ||
                devEv?.hasOutletCollision;
              const isDevWarn = devEv?.status === 'THROTTLED';

              const fillClass = isDevFault
                ? 'bg-[var(--fault-badge-bg)]'
                : isDevWarn
                ? 'bg-[var(--ink-secondary)] opacity-75'
                : spec.category === 'compute'
                ? 'bg-[var(--ink-primary)]'
                : spec.category === 'storage'
                ? 'bg-[var(--ink-secondary)]'
                : 'bg-[var(--ink-muted)]';

              return (
                <div
                  key={dev.instanceId}
                  style={{
                    top: `${topPct}%`,
                    height: `calc(${heightPct}% - 1px)`,
                  }}
                  className={`absolute inset-x-[2px] rounded-[8px] ${fillClass}`}
                />
              );
            })}
          </div>

          {/* Vertical Busbar B Status Rail */}
          <div
            className={`w-[3px] rounded-[8px] ${
              !ev.feedBOnline || ev.pduB.trippedBranches.length > 0
                ? 'bg-[var(--fault-badge-bg)]'
                : 'bg-[var(--ink-secondary)]'
            }`}
          />
        </div>

        {/* Right: Uncramped Status, Vertical L1/L2/L3 Load Stack & Footer Metrics */}
        <div className="flex min-w-0 flex-1 flex-col justify-between">
          {/* Status & Feed Chips */}
          <div className="flex items-center justify-between gap-1 font-mono text-[9.5px] tabular-nums">
            <div className="flex items-center gap-1">
              <span
                className={`rounded-[6px] border px-1 py-0.5 text-[8.5px] font-bold leading-none ${
                  ev.feedAOnline
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
                    : 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                }`}
              >
                A{ev.feedAOnline ? '' : '×'}
              </span>
              <span
                className={`rounded-[6px] border px-1 py-0.5 text-[8.5px] font-bold leading-none ${
                  ev.feedBOnline
                    ? 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
                    : 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                }`}
              >
                B{ev.feedBOnline ? '' : '×'}
              </span>
            </div>

            {hasFault ? (
              <span className="truncate rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[8.5px] font-bold text-[var(--fault-badge-ink)]">
                × {ev.trippedBranchCount > 0 ? `${ev.trippedBranchCount} TRIP` : ''}
                {ev.trippedBranchCount > 0 && ev.hardShutdownCount > 0 ? ' · ' : ''}
                {ev.hardShutdownCount > 0 ? `${ev.hardShutdownCount} OFF` : ''}
                {ev.trippedBranchCount === 0 && ev.hardShutdownCount === 0 ? 'FAULT' : ''}
              </span>
            ) : hasWarn ? (
              <span className="rounded-[6px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 text-[8.5px] font-bold text-[var(--warn-badge-ink)]">
                ! {ev.throttledCount > 0 ? `${ev.throttledCount} CAP` : 'WARN'}
              </span>
            ) : (
              <span className="text-[9px] font-semibold text-[var(--ink-muted)]">
                NOMINAL
              </span>
            )}
          </div>

          {/* Spacious Vertical 3-Phase Load Stack (Pure DIVs, Zero Cramping) */}
          <div className="my-2.5 space-y-2.5 font-mono text-[9.5px] tabular-nums">
            {(['L1', 'L2', 'L3'] as const).map((ph) => {
              const phAmps = ev.pduA.phaseAmps[ph] + ev.pduB.phaseAmps[ph];
              const pct = Math.min(100, (phAmps / Math.max(maxPhase, 20)) * 100);
              return (
                <div key={ph}>
                  <div className="mb-1 flex items-center justify-between leading-none">
                    <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
                      <span
                        aria-hidden="true"
                        className="inline-block h-1.5 w-1.5 rounded-[8px]"
                        style={{ backgroundColor: PHASE_VISUAL[ph].colorVar }}
                      />
                      <span className="font-semibold">{ph}</span>
                    </span>
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {phAmps.toFixed(0)}A
                    </span>
                  </div>
                  <div className="h-1.5 w-full border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                    <div
                      className="h-full"
                      style={{
                        width: `${pct}%`,
                        backgroundColor: PHASE_VISUAL[ph].colorVar,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom Summary Metrics */}
          <div className="border-t border-[var(--border-hairline)] pt-2 font-mono tabular-nums">
            <div className="flex items-baseline justify-between gap-1">
              <span className="text-[11.5px] font-bold leading-none text-[var(--ink-primary)]">
                {(ev.totalActiveWatts / 1000).toFixed(1)} kW
              </span>
              <span
                className={`text-[9.5px] leading-none ${
                  maxUnbal > 20
                    ? 'font-bold text-[var(--ink-primary)]'
                    : maxUnbal > 15
                    ? 'font-bold text-[var(--warn-ink)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {maxUnbal > 20 ? '× ' : maxUnbal > 15 ? '! ' : ''}Unb {maxUnbal.toFixed(0)}%
              </span>
            </div>
            <div className="mt-1 text-[9.5px] leading-none text-[var(--ink-muted)]">
              {usedU}/42U · {formatTemperature(rack.config.ambientTempC, tempUnit)}
            </div>
          </div>
        </div>
      </button>
    </article>
  );
});

export function RowOverview() {
  const racks = useRackStore((s) => s.racks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const buswayAOnline = useRackStore((s) => s.buswayAOnline);
  const buswayBOnline = useRackStore((s) => s.buswayBOnline);
  const rowEvaluation = useRackStore((s) => s.rowEvaluation);
  const settings = useRackStore((s) => s.settings);

  const setActiveRack = useRackStore((s) => s.setActiveRack);
  const addRack = useRackStore((s) => s.addRack);
  const addBulkRacks = useRackStore((s) => s.addBulkRacks);
  const duplicateRack = useRackStore((s) => s.duplicateRack);
  const deleteRack = useRackStore((s) => s.deleteRack);
  const toggleBuswayA = useRackStore((s) => s.toggleBuswayA);
  const toggleBuswayB = useRackStore((s) => s.toggleBuswayB);
  const runRowAutoBalance = useRackStore((s) => s.runRowAutoBalance);

  const [isPending, startTransition] = useTransition();
  const [groupBy, setGroupBy] = useState<GroupByMode>('location');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RackRole | 'All'>('All');
  const [newRackOpen, setNewRackOpen] = useState(false);
  const [newRackName, setNewRackName] = useState('');
  const [newRackRole, setNewRackRole] = useState<RackRole>('AI Compute');
  const [newRackLocation, setNewRackLocation] = useState('Row A · Pod 1');

  const filteredRacks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return racks.filter((r) => {
      if (roleFilter !== 'All' && r.role !== roleFilter) return false;
      if (!q) return true;
      return (
        r.name.toLowerCase().includes(q) ||
        r.role.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q)
      );
    });
  }, [racks, roleFilter, search]);

  const groupedRacks = useMemo(() => {
    if (groupBy === 'flat') {
      return [{ label: `All Racks (${filteredRacks.length})`, items: filteredRacks }];
    }
    const map = new Map<string, RackRecord[]>();
    for (const r of filteredRacks) {
      const key = groupBy === 'role' ? r.role : r.location;
      const list = map.get(key) ?? [];
      list.push(r);
      map.set(key, list);
    }
    return Array.from(map.entries()).map(([label, items]) => ({ label, items }));
  }, [filteredRacks, groupBy]);

  const handleCreateRack = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(() => {
      addRack({
        name: newRackName.trim() || undefined,
        role: newRackRole,
        location: newRackLocation.trim() || 'Row A · Pod 1',
      });
    });
    setNewRackName('');
    setNewRackOpen(false);
  };

  return (
    <div
      data-testid="row-overview"
      className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--bg-canvas)] text-[var(--ink-primary)]"
    >
      {/* Shared Upstream RPP / Busway Telemetry Header */}
      <section
        aria-label="Shared Upstream Busway and RPP Telemetry"
        data-testid="upstream-busway-bar"
        className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-3 lg:px-6"
      >
        <div className="mx-auto max-w-[1440px] space-y-3">
          {/* Top Summary Line + Row-Wide Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-[var(--ink-primary)]" aria-hidden="true" />
                <h1 className="font-mono text-xs font-bold uppercase tracking-wider text-[var(--ink-primary)]">
                  Upstream RPP / Shared Busway
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className="font-bold text-[var(--ink-primary)]">
                  {rowEvaluation.rackCount} Racks
                </span>
                <span className="text-[var(--border-strong)]">/</span>
                <span className="font-bold text-[var(--ink-primary)]">
                  {(rowEvaluation.totalActiveWatts / 1000).toFixed(1)} kW
                </span>
                <span className="text-[var(--ink-muted)]">
                  ({rowEvaluation.totalApparentKva.toFixed(1)} kVA)
                </span>
                <span className="text-[var(--border-strong)]">/</span>
                <span
                  data-testid="row-unbalance-readout"
                  className={
                    rowEvaluation.rowUnbalancePct > 20
                      ? 'rounded-[8px] bg-[var(--btn-solid-bg)] px-1.5 py-0.5 font-bold text-[var(--btn-solid-ink)]'
                      : rowEvaluation.rowUnbalancePct > 15
                      ? 'font-bold text-[var(--warn-ink)]'
                      : 'text-[var(--ink-primary)]'
                  }
                >
                  {rowEvaluation.rowUnbalancePct > 20
                    ? '× '
                    : rowEvaluation.rowUnbalancePct > 15
                    ? '! '
                    : ''}
                  Row Unbal {rowEvaluation.rowUnbalancePct.toFixed(1)}%
                </span>
                <span className="text-[var(--border-strong)]">/</span>
                <span className="text-[var(--ink-muted)]">
                  Row I_N{' '}
                  <strong className="text-[var(--ink-primary)]">
                    {rowEvaluation.rowNeutralAmps.toFixed(1)}A
                  </strong>
                </span>
                {rowEvaluation.totalTrippedBranches > 0 || rowEvaluation.totalHardShutdowns > 0 ? (
                  <>
                    <span className="text-[var(--border-strong)]">/</span>
                    <span
                      data-testid="row-fault-badge"
                      className="rounded-[8px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 font-bold text-[var(--fault-badge-ink)]"
                    >
                      × {rowEvaluation.totalTrippedBranches} tripped ·{' '}
                      {rowEvaluation.totalHardShutdowns} offline ({rowEvaluation.affectedRackCount}{' '}
                      racks)
                    </span>
                  </>
                ) : null}
              </div>
            </div>

            {/* Row-Wide Busway Fault Toggles & Row Auto-Balance */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="btn-busway-a-toggle"
                onClick={() => startTransition(() => toggleBuswayA())}
                aria-pressed={!buswayAOnline}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 font-mono text-[10.5px] font-semibold transition-colors ${
                  !buswayAOnline
                    ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                }`}
              >
                {buswayAOnline ? (
                  <BreakerClosedIcon className="h-3.5 w-3.5" />
                ) : (
                  <BreakerOpenIcon className="h-3.5 w-3.5" />
                )}
                {buswayAOnline ? 'Busway A Online' : '× Busway A Offline'}
              </button>

              <button
                type="button"
                data-testid="btn-busway-b-toggle"
                onClick={() => startTransition(() => toggleBuswayB())}
                aria-pressed={!buswayBOnline}
                className={`inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border px-2.5 font-mono text-[10.5px] font-semibold transition-colors ${
                  !buswayBOnline
                    ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                    : 'border-[var(--border-strong)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                }`}
              >
                {buswayBOnline ? (
                  <BreakerClosedIcon className="h-3.5 w-3.5" />
                ) : (
                  <BreakerOpenIcon className="h-3.5 w-3.5" />
                )}
                {buswayBOnline ? 'Busway B Online' : '× Busway B Offline'}
              </button>

              <button
                type="button"
                data-testid="btn-row-auto-balance"
                disabled={isPending}
                onClick={() => startTransition(() => runRowAutoBalance())}
                className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 font-mono text-[10.5px] font-semibold text-[var(--btn-solid-ink)] transition-colors hover:bg-[var(--btn-solid-hover)] disabled:opacity-60"
              >
                <PhaseBalanceIcon className="h-3.5 w-3.5" />
                {isPending ? 'Balancing Row…' : 'Row Auto-Balance'}
              </button>
            </div>
          </div>

          {/* Busway A & Busway B Dual-Feeder Phase Rails */}
          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {[rowEvaluation.buswayA, rowEvaluation.buswayB].map((bw) => (
              <div
                key={bw.side}
                data-testid={`busway-rail-${bw.side}`}
                className={`rounded-[8px] border px-3 py-2 font-mono text-[10.5px] tabular-nums ${
                  !bw.online || bw.overloaded
                    ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-bold">
                      BUSWAY {bw.side} ({bw.ratedAmps}A RPP)
                    </span>
                    {!bw.online ? (
                      <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--fault-badge-ink)]">
                        × DE-ENERGIZED
                      </span>
                    ) : bw.overloaded ? (
                      <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--fault-badge-ink)]">
                        × OVER 80%
                      </span>
                    ) : (
                      <span className="text-[9.5px] text-[var(--ink-muted)]">ENERGIZED</span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-[10px]">
                    <span className="font-semibold">{bw.apparentKva.toFixed(1)} kVA</span>
                    <span className="text-[var(--ink-muted)]">·</span>
                    <span>I_N {bw.totalNeutralAmps.toFixed(1)}A</span>
                    <span className="text-[var(--ink-muted)]">·</span>
                    <span
                      className={
                        bw.currentUnbalancePct > 20
                          ? 'font-bold text-[var(--ink-primary)]'
                          : bw.currentUnbalancePct > 15
                          ? 'font-bold text-[var(--warn-ink)]'
                          : 'text-[var(--ink-muted)]'
                      }
                    >
                      Unb {bw.currentUnbalancePct.toFixed(1)}%
                    </span>
                  </div>
                </div>

                <div className="mt-1.5 grid grid-cols-3 gap-2">
                  {(['L1', 'L2', 'L3'] as const).map((ph) => {
                    const amps = bw.phaseAmps[ph];
                    const pct = Math.min(100, (amps / bw.ratedAmps) * 100);
                    return (
                      <div key={ph} className="flex items-center gap-1.5">
                        <PhasePatternSwatch phase={ph} className="h-2 w-3 shrink-0" />
                        <span className="text-[9.5px] font-semibold">{ph}</span>
                        <div className="relative h-1.5 flex-1 border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                          <div
                            className="h-full"
                            style={{
                              width: `${pct}%`,
                              backgroundColor:
                                amps > bw.ratedAmps * 0.8
                                  ? 'var(--fault-stroke)'
                                  : PHASE_VISUAL[ph].colorVar,
                            }}
                          />
                          <div
                            className="absolute inset-y-0 w-px bg-[var(--ink-primary)]/40"
                            style={{ left: '80%' }}
                          />
                        </div>
                        <span className="w-11 text-right text-[9.5px] font-semibold">
                          {amps.toFixed(1)}A
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Row Fleet Controls: Grouping, Search, Add Rack, Bulk Stress Test */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2 lg:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {/* Group By Switcher */}
            <div
              role="group"
              aria-label="Group racks by"
              className="inline-flex rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5 font-mono text-[10px]"
            >
              {(
                [
                  { id: 'location', label: 'By Location' },
                  { id: 'role', label: 'By Role' },
                  { id: 'flat', label: 'Flat Row' },
                ] as const
              ).map((g) => (
                <button
                  key={g.id}
                  type="button"
                  data-testid={`group-by-${g.id}`}
                  onClick={() => setGroupBy(g.id)}
                  className={`cursor-pointer rounded-[8px] px-2 py-1 font-semibold transition-colors ${
                    groupBy === g.id
                      ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  {g.label}
                </button>
              ))}
            </div>

            {/* Role Filter */}
            <select
              aria-label="Filter racks by role"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value as RackRole | 'All')}
              className="h-7 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 font-mono text-[10.5px] text-[var(--ink-primary)]"
            >
              <option value="All">All Roles</option>
              {RACK_ROLES.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>

            {/* Search */}
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-2 h-3 w-3 text-[var(--ink-muted)]"
                aria-hidden="true"
              />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter racks…"
                aria-label="Filter racks by name, role, or location"
                className="h-7 w-40 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-6 pr-2 font-mono text-[10.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-subtle)] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--ink-primary)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <span className="hidden font-mono text-[10px] text-[var(--ink-muted)] xl:inline">
              LOD Mode: 0 SVG cables mounted · Click any rack to inspect 42U bay
            </span>

            <button
              type="button"
              data-testid="btn-add-bulk-racks"
              onClick={() => startTransition(() => addBulkRacks(10))}
              title="Add 10 template racks to test multi-rack LOD performance"
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              +10 Racks
            </button>

            <button
              type="button"
              data-testid="btn-open-add-rack"
              onClick={() => setNewRackOpen((v) => !v)}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-2.5 font-mono text-[10.5px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
            >
              <Plus className="h-3 w-3" aria-hidden="true" />
              Add Rack
            </button>
          </div>
        </div>

        {/* Inline Monochrome Add Rack Form */}
        {newRackOpen && (
          <form
            onSubmit={handleCreateRack}
            className="mx-auto mt-2 flex max-w-[1440px] flex-wrap items-end gap-2 border-t border-[var(--border-hairline)] pt-2 font-mono text-[10.5px]"
          >
            <div>
              <label
                htmlFor="new-rack-name"
                className="block text-[9.5px] uppercase text-[var(--ink-muted)]"
              >
                Rack Name
              </label>
              <input
                id="new-rack-name"
                type="text"
                value={newRackName}
                onChange={(e) => setNewRackName(e.target.value)}
                placeholder={`R${String(racks.length + 1).padStart(2, '0')} · ${newRackRole}`}
                className="mt-0.5 h-7 w-44 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[var(--ink-primary)]"
              />
            </div>

            <div>
              <label
                htmlFor="new-rack-role"
                className="block text-[9.5px] uppercase text-[var(--ink-muted)]"
              >
                Role
              </label>
              <select
                id="new-rack-role"
                value={newRackRole}
                onChange={(e) => setNewRackRole(e.target.value as RackRole)}
                className="mt-0.5 h-7 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[var(--ink-primary)]"
              >
                {RACK_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="new-rack-location"
                className="block text-[9.5px] uppercase text-[var(--ink-muted)]"
              >
                Location / Row
              </label>
              <input
                id="new-rack-location"
                type="text"
                value={newRackLocation}
                onChange={(e) => setNewRackLocation(e.target.value)}
                className="mt-0.5 h-7 w-40 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-[var(--ink-primary)]"
              />
            </div>

            <button
              type="submit"
              data-testid="btn-confirm-add-rack"
              className="h-7 cursor-pointer rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 font-semibold text-[var(--btn-solid-ink)]"
            >
              Create Rack
            </button>
            <button
              type="button"
              onClick={() => setNewRackOpen(false)}
              className="h-7 cursor-pointer rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2.5 text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              Cancel
            </button>
          </form>
        )}
      </div>

      {/* Grouped LOD Row Elevation Grid */}
      <div className="mx-auto w-full max-w-[1440px] flex-1 space-y-5 px-4 py-4 lg:px-6">
        {groupedRacks.length === 0 ? (
          <div className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-8 text-center font-mono text-xs text-[var(--ink-muted)]">
            No racks match the current filter.
          </div>
        ) : (
          groupedRacks.map((group) => {
            const groupWatts = group.items.reduce(
              (sum, r) => sum + (rowEvaluation.rackEvaluations[r.id]?.totalActiveWatts ?? 0),
              0
            );
            const groupTrips = group.items.reduce(
              (sum, r) => sum + (rowEvaluation.rackEvaluations[r.id]?.trippedBranchCount ?? 0),
              0
            );
            return (
              <section key={group.label} aria-label={group.label}>
                <div className="mb-2 flex items-center justify-between border-b border-[var(--border-hairline)] pb-1 font-mono text-[10.5px] tabular-nums">
                  <div className="flex items-center gap-2">
                    <span className="font-bold uppercase tracking-wider text-[var(--ink-primary)]">
                      {group.label}
                    </span>
                    <span className="text-[var(--ink-muted)]">
                      {group.items.length} rack{group.items.length === 1 ? '' : 's'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[var(--ink-primary)]">
                      {(groupWatts / 1000).toFixed(1)} kW
                    </span>
                    {groupTrips > 0 && (
                      <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
                        × {groupTrips} trip{groupTrips === 1 ? '' : 's'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {group.items.map((rack) => {
                    const ev = rowEvaluation.rackEvaluations[rack.id];
                    if (!ev) return null;
                    return (
                      <LodRackCard
                        key={rack.id}
                        rack={rack}
                        ev={ev}
                        isActive={rack.id === activeRackId}
                        uNumbering={settings.uNumbering}
                        tempUnit={settings.tempUnit}
                        canDelete={racks.length > 1}
                        onSelect={() => startTransition(() => setActiveRack(rack.id, true))}
                        onDuplicate={() => startTransition(() => duplicateRack(rack.id))}
                        onDelete={() => startTransition(() => deleteRack(rack.id))}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })
        )}
      </div>
    </div>
  );
}
