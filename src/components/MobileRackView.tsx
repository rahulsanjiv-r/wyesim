import React from 'react';
import {
  ChevronRight,
  Cpu,
  HardDrive,
  Network,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { DeviceEvaluation, PduEvaluation } from '../types/power';
import { RootCauseCard } from './RootCauseCard';
import { PhasePatternSwatch } from './PduColumn';
import { PHASE_VISUAL } from '../utils/phaseStyle';

function PduSummaryCard({
  pdu,
  onSelect,
}: {
  pdu: PduEvaluation;
  onSelect: () => void;
}) {
  const isTripped = pdu.trippedBranches.length > 0;
  const isOffline = !pdu.online;
  const isDerated = pdu.deratingFactor < 0.999;

  const statusText = isOffline
    ? '× FEED LOST'
    : isTripped
    ? `× ${pdu.trippedBranches.length} TRIPPED`
    : pdu.neutralWarning
    ? '! NEUTRAL WARN'
    : 'NOMINAL';

  const borderClass = isOffline
    ? 'border-[var(--fault-border)] border-dashed bg-[var(--fault-surface-bg)]'
    : isTripped
    ? 'border-[var(--fault-border)] bg-[var(--bg-surface)]'
    : pdu.neutralWarning
    ? 'border-[var(--warn-border)] bg-[var(--bg-surface)]'
    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]';

  const mainLimit = pdu.mainEffectiveLimitAmps;

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full cursor-pointer rounded-[8px] border p-3.5 text-left transition-colors hover:border-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${borderClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 font-mono text-[10.5px] text-[var(--ink-muted)]">
            <span className="font-bold text-[var(--ink-primary)]">PDU {pdu.side}</span>
            <span aria-hidden="true">/</span>
            {isOffline || isTripped ? (
              <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
                {statusText}
              </span>
            ) : pdu.neutralWarning ? (
              <span className="rounded-[6px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--warn-badge-ink)]">
                {statusText}
              </span>
            ) : (
              <span className="font-semibold text-[var(--ink-muted)]">{statusText}</span>
            )}
          </div>
          <div className="mt-0.5 truncate text-sm font-bold text-[var(--ink-primary)]">
            {pdu.spec.model}
          </div>
          <div className="mt-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
            {pdu.spec.capacityKva} kVA · {pdu.spec.breakerTech}
            {isDerated ? ` (×${pdu.deratingFactor.toFixed(2)})` : ''}
          </div>
        </div>
        <ChevronRight className="mt-1 h-4 w-4 shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
      </div>

      {/* Key metrics */}
      <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--border-hairline)] pt-2.5 font-mono tabular-nums">
        <div>
          <div className="text-[9.5px] uppercase text-[var(--ink-muted)]">Load</div>
          <div className="mt-0.5 text-sm font-bold text-[var(--ink-primary)]">
            {pdu.apparentKva.toFixed(1)}
            <span className="ml-0.5 text-[10px] font-normal text-[var(--ink-muted)]">kVA</span>
          </div>
        </div>
        <div>
          <div className="text-[9.5px] uppercase text-[var(--ink-muted)]">Unbal</div>
          <div
            className={`mt-0.5 text-sm font-bold ${
              pdu.unbalanceSeverity === 'critical'
                ? 'text-[var(--ink-primary)]'
                : pdu.unbalanceSeverity === 'warning'
                ? 'text-[var(--warn-ink)]'
                : 'text-[var(--ink-primary)]'
            }`}
          >
            {pdu.unbalanceSeverity === 'critical' || pdu.unbalanceSeverity === 'warning'
              ? '! '
              : ''}
            {pdu.currentUnbalancePct.toFixed(1)}%
          </div>
        </div>
        <div>
          <div className="text-[9.5px] uppercase text-[var(--ink-muted)]">Neutral I_N</div>
          <div
            className={`mt-0.5 text-sm font-bold ${
              pdu.isDeltaTopology
                ? 'text-[var(--ink-subtle)]'
                : pdu.neutralWarning
                ? 'text-[var(--warn-ink)]'
                : 'text-[var(--ink-primary)]'
            }`}
          >
            {pdu.isDeltaTopology
              ? 'N/A (Δ)'
              : `${pdu.neutralWarning ? '! ' : ''}${pdu.totalNeutralAmps.toFixed(1)}A`}
          </div>
        </div>
      </div>

      {/* Compact L1/L2/L3 phase bars */}
      <div className="mt-3 space-y-1.5">
        {(['L1', 'L2', 'L3'] as const).map((ph) => {
          const amps = pdu.phaseAmps[ph];
          const pct = Math.min(100, (amps / pdu.spec.ratedAmps) * 100);
          const overMain = amps > mainLimit;
          const color = overMain ? 'var(--fault-stroke)' : PHASE_VISUAL[ph].colorVar;
          return (
            <div key={ph} className="flex items-center gap-2 font-mono text-[10.5px] tabular-nums">
              <PhasePatternSwatch phase={ph} className="h-2 w-3.5 shrink-0" />
              <span className="w-5 font-semibold text-[var(--ink-primary)]">
                {ph}
              </span>
              <div className="relative h-2 flex-1 overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                <div className="h-full" style={{ width: `${pct}%`, backgroundColor: color }} />
                <div
                  className="absolute inset-y-0 w-px bg-[var(--ink-primary)]/50"
                  style={{ left: '80%' }}
                />
              </div>
              <span
                className={`w-12 text-right ${
                  overMain
                    ? 'font-bold text-[var(--fault-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {overMain ? '×' : ''}
                {amps.toFixed(1)}A
              </span>
            </div>
          );
        })}
      </div>

      {/* Compact 6-branch health strip */}
      <div className="mt-3 grid grid-cols-6 gap-1 font-mono text-[9.5px] tabular-nums">
        {pdu.branches.map((br) => {
          const pct = Math.min(100, (br.totalAmps / br.effectiveTripAmps) * 100);
          const chipColor = br.tripped
            ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
            : br.severity === 'warning'
            ? 'border-[var(--warn-border)] bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
            : 'border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] text-[var(--ink-primary)]';
          const barColor = br.tripped
            ? 'var(--fault-stroke)'
            : PHASE_VISUAL[br.phase].colorVar;
          return (
            <div key={br.branchId} className={`rounded-[8px] border px-1 py-1 ${chipColor}`}>
              <div className="flex items-center justify-between text-[8.5px] opacity-85">
                <span>{br.branchId}</span>
                <span>{br.tripped ? '×' : br.phase}</span>
              </div>
              <div className="mt-1 font-bold leading-none">{br.totalAmps.toFixed(1)}</div>
              <div className="mt-1 h-1 w-full overflow-hidden bg-[var(--bg-inset)]">
                <div className="h-full" style={{ width: `${pct}%`, backgroundColor: barColor }} />
              </div>
            </div>
          );
        })}
      </div>

      {pdu.neutralWarning && (
        <div className="mt-2.5 font-mono text-[10.5px] font-bold text-[var(--warn-ink)]">
          ! Neutral at {pdu.neutralPct.toFixed(0)}% rated (I_3N{' '}
          {pdu.triplenHarmonicNeutralAmps.toFixed(1)}A)
        </div>
      )}
    </button>
  );
}

function DeviceSummaryCard({
  device,
  onSelect,
}: {
  device: DeviceEvaluation;
  onSelect: () => void;
}) {
  const Icon =
    device.spec.category === 'storage'
      ? HardDrive
      : device.spec.category === 'network'
      ? Network
      : Cpu;

  const isShutdown = device.status === 'HARD_SHUTDOWN';
  const isThrottled = device.status === 'THROTTLED';
  const isStandby = device.status === 'STANDBY';
  const hasIssue = device.hasPlugMismatch || device.hasOutletCollision;
  const isAlert = isShutdown || hasIssue || isThrottled;

  const borderClass = isShutdown || hasIssue
    ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
    : isThrottled
    ? 'border-[var(--warn-border)] bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)]';

  const badge = isShutdown
    ? { text: '× Offline · Under-PSU', kind: 'fault' as const }
    : device.hasOutletCollision
    ? { text: '× Outlet Collision', kind: 'fault' as const }
    : device.hasPlugMismatch
    ? { text: '× Plug Mismatch', kind: 'fault' as const }
    : isThrottled
    ? { text: '! Throttled · 35%', kind: 'warn' as const }
    : isStandby
    ? { text: 'Standby (<100 µs)', kind: 'muted' as const }
    : { text: 'Energized', kind: 'muted' as const };

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`w-full cursor-pointer rounded-[8px] border p-3.5 text-left transition-colors hover:border-[var(--ink-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${borderClass}`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div
            className={`flex items-center gap-1.5 font-mono text-[10.5px] tabular-nums ${
              isAlert ? 'opacity-85' : 'text-[var(--ink-muted)]'
            }`}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              U{device.uStart}–U{device.uStart + device.uHeight - 1} · {device.uHeight}U
            </span>
            <span aria-hidden="true">·</span>
            <span>
              {device.spec.psusPerFeed}+{device.spec.psusPerFeed} {device.spec.plug}
            </span>
          </div>
          <div className="mt-1 truncate text-sm font-bold">{device.label}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-sm font-bold tabular-nums">
            {(device.activeWatts / 1000).toFixed(2)} kW
          </span>
          <ChevronRight className="h-4 w-4 opacity-60" aria-hidden="true" />
        </div>
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[var(--border-hairline)] pt-2 font-mono text-xs tabular-nums">
        <div className="flex items-center gap-3">
          <span className={isAlert ? 'opacity-85' : 'text-[var(--ink-muted)]'}>
            A: <strong className="font-bold">{device.feedAAmps.toFixed(1)}A</strong>
          </span>
          <span className={isAlert ? 'opacity-85' : 'text-[var(--ink-muted)]'}>
            B: <strong className="font-bold">{device.feedBAmps.toFixed(1)}A</strong>
          </span>
          <span
            className={`hidden text-[10.5px] min-[420px]:inline ${
              isAlert ? 'opacity-80' : 'text-[var(--ink-muted)]'
            }`}
          >
            PSUs {device.energizedPsus}/{device.spec.psuCount}
          </span>
        </div>

        <span
          className={`inline-flex items-center font-mono text-[10px] font-bold ${
            badge.kind === 'fault'
              ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[var(--fault-badge-ink)]'
              : badge.kind === 'warn'
              ? 'rounded-[8px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 text-[var(--warn-badge-ink)]'
              : 'text-[var(--ink-muted)]'
          }`}
        >
          <span className="truncate">{badge.text}</span>
        </span>
      </div>
    </button>
  );
}

export function MobileRackView() {
  const evaluation = useRackStore((s) => s.evaluation);
  const selectEntity = useRackStore((s) => s.selectEntity);

  return (
    <div
      data-testid="mobile-rack-view"
      className="h-full w-full flex-1 overflow-y-auto overscroll-contain bg-[var(--bg-canvas)] px-3.5 pb-6 pt-3 sm:px-5 sm:pt-4"
    >
      <div className="mb-3">
        <RootCauseCard />
      </div>

      {/* PDU Section */}
      <section aria-label="PDU Feeds">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            Power Distribution Units ({evaluation.topologyMode})
          </h2>
          <span className="font-mono text-[10px] text-[var(--ink-subtle)]">Tap to inspect</span>
        </div>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <PduSummaryCard
            pdu={evaluation.pduA}
            onSelect={() => selectEntity({ kind: 'pdu', side: 'A' })}
          />
          <PduSummaryCard
            pdu={evaluation.pduB}
            onSelect={() => selectEntity({ kind: 'pdu', side: 'B' })}
          />
          {evaluation.pduC && (
            <PduSummaryCard
              pdu={evaluation.pduC}
              onSelect={() => selectEntity({ kind: 'pdu', side: 'C' })}
            />
          )}
        </div>
      </section>

      {/* Rack Equipment Stack */}
      <section aria-label="Rack Equipment" className="mt-5">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="font-mono text-[11px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
            42U Rack Chassis ({evaluation.devices.length})
          </h2>
          <span className="font-mono text-[10.5px] font-semibold tabular-nums text-[var(--ink-primary)]">
            {(evaluation.totalActiveWatts / 1000).toFixed(1)} kW active
          </span>
        </div>
        <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {evaluation.devices.map((dev) => (
            <DeviceSummaryCard
              key={dev.instanceId}
              device={dev}
              onSelect={() => selectEntity({ kind: 'device', instanceId: dev.instanceId })}
            />
          ))}
        </div>
      </section>
    </div>
  );
}
