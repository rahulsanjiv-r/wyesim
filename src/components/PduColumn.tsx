import React from 'react';
import { BreakerOpenIcon } from './icons/TechnicalIcons';
import {
  BranchEvaluation,
  isPlugCompatible,
  PduEvaluation,
  Phase,
  PlugType,
  OutletSocketType,
} from '../types/power';
import { PHASE_VISUAL } from '../utils/phaseStyle';

export interface ActiveCableDrag {
  deviceId: string;
  deviceLabel: string;
  feed: 'A' | 'B';
  cordIndex: number;
  plug: PlugType;
  cordAmps: number;
  originX: number;
  originY: number;
  pointerX: number;
  pointerY: number;
  hoveredSocketKey: string | null;
}

export interface SocketHoverValidation {
  socketKey: string;
  valid: boolean;
  reason: string;
  projectedAmps?: number;
  effectiveLimit?: number;
  branchId?: string;
  phase?: Phase;
  willTrip?: boolean;
}

export interface KeyboardPatchSource {
  deviceId: string;
  deviceLabel: string;
  feed: 'A' | 'B';
  cordIndex: number;
  plug: PlugType;
  cordAmps: number;
}

export const PHASE_COLOR: Record<Phase, string> = {
  L1: PHASE_VISUAL.L1.colorVar,
  L2: PHASE_VISUAL.L2.colorVar,
  L3: PHASE_VISUAL.L3.colorVar,
};

/**
 * Crisp inline SVG phase line-pattern swatch (Solid L1 · Dashed L2 · Dotted L3).
 */
export function PhasePatternSwatch({
  phase,
  className = 'h-2 w-4 shrink-0',
}: {
  phase: Phase;
  className?: string;
}) {
  const spec = PHASE_VISUAL[phase];
  return (
    <svg viewBox="0 0 18 6" className={className} aria-hidden="true">
      <line
        x1="0"
        y1="3"
        x2="18"
        y2="3"
        stroke={spec.colorVar}
        strokeWidth="2"
        strokeDasharray={spec.dashArray}
      />
    </svg>
  );
}

interface PduColumnProps {
  pdu: PduEvaluation;
  isSelected: boolean;
  occupiedSockets: Map<
    string,
    {
      deviceId: string;
      feed: 'A' | 'B';
      cordIndex: number;
      deviceLabel: string;
      plug: PlugType;
      phase: Phase;
      amps: number;
    }
  >;
  activeDrag: ActiveCableDrag | null;
  keyboardPatch: KeyboardPatchSource | null;
  hoverValidation: SocketHoverValidation | null;
  hoveredDeviceId: string | null;
  selectedDeviceId: string | null;
  onSelectPdu: () => void;
  onToggleBranchTrip: (branchId: string) => void;
  onStartDragFromSocket: (
    e: React.PointerEvent,
    deviceId: string,
    feed: 'A' | 'B',
    cordIndex: number
  ) => void;
  onKeyboardSocketActivate: (socketKey: string) => void;
  onStartKeyboardPatchFromSocket: (
    deviceId: string,
    feed: 'A' | 'B',
    cordIndex: number
  ) => void;
  onCancelKeyboardPatch: () => void;
}

export function formatSocketShort(socketType: string): string {
  if (socketType === 'C13/C15/C19/C21') return 'H+';
  if (socketType === 'C13/C15/C19') return 'Cx';
  if (socketType === 'C13/C15') return 'C15';
  return socketType;
}

/**
 * Keyed miniature IEC 60320 receptacle SVG glyphs:
 * - C13 / C15: chamfered-top trapezoid shell with 3 vertical slots
 * - C19 / Cx: wide rectangular shell with 3 horizontal-bar slots
 * - C21 / H+: chamfered-corner high-temp hybrid shell with notched center slot
 */
export function IecSocketGlyph({
  socketType,
  className = 'h-3 w-3.5 shrink-0',
}: {
  socketType: OutletSocketType | string;
  className?: string;
}) {
  if (socketType === 'C13/C15/C19/C21') {
    return (
      <svg viewBox="0 0 18 13" className={className} aria-hidden="true">
        <polygon
          points="3,1 15,1 17,3.5 17,12 1,12 1,3.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <rect x="7.5" y="3" width="3" height="2.2" fill="currentColor" />
        <rect x="3.2" y="7" width="3.8" height="2" fill="currentColor" />
        <rect x="11" y="7" width="3.8" height="2" fill="currentColor" />
        <path d="M8,10.5 L10,10.5" stroke="currentColor" strokeWidth="1.3" />
      </svg>
    );
  }

  if (socketType === 'C19' || socketType === 'C13/C15/C19') {
    return (
      <svg viewBox="0 0 18 13" className={className} aria-hidden="true">
        <rect
          x="1"
          y="1.5"
          width="16"
          height="10"
          rx="1"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.2"
        />
        <rect x="7" y="3.5" width="4" height="1.8" fill="currentColor" />
        <rect x="3" y="7.2" width="4" height="1.8" fill="currentColor" />
        <rect x="11" y="7.2" width="4" height="1.8" fill="currentColor" />
      </svg>
    );
  }

  return (
    <svg viewBox="0 0 18 13" className={className} aria-hidden="true">
      <polygon
        points="4,1.2 14,1.2 17,4.2 17,11.8 1,11.8 1,4.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect x="8.2" y="3" width="1.6" height="3.2" fill="currentColor" />
      <rect x="4.5" y="6.2" width="1.6" height="3.4" fill="currentColor" />
      <rect x="11.9" y="6.2" width="1.6" height="3.4" fill="currentColor" />
    </svg>
  );
}

/**
 * Tactile 2-position physical circuit breaker rocker switch (Austere Monochrome):
 * - ON (I): inverted contrast paddle resting right
 * - TRIPPED (O): pivoted left with high-contrast inverted fault paddle and × mark
 */
function BreakerRockerSwitch({
  tripped,
  manuallyTripped,
  label,
  title,
  onClick,
  testId,
}: {
  tripped: boolean;
  manuallyTripped: boolean;
  label: string;
  title: string;
  onClick: (e: React.MouseEvent) => void;
  testId: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      aria-label={label}
      aria-pressed={tripped}
      title={title}
      className={`group relative flex h-[18px] w-[34px] shrink-0 cursor-pointer items-center rounded-[8px] border p-[1.5px] font-mono text-[7px] font-bold tracking-tight transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
        tripped
          ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-inset)] hover:border-[var(--ink-primary)]'
      }`}
    >
      <span
        aria-hidden="true"
        className={`flex flex-1 items-center justify-center leading-none ${
          tripped ? 'text-[var(--fault-ink)]' : 'text-[var(--ink-subtle)]'
        }`}
      >
        <svg aria-hidden="true" viewBox="0 0 8 8" className="mx-auto h-[6px] w-[6px]">
          <circle cx="4" cy="4" r="2.5" fill="none" stroke="currentColor" strokeWidth="1.2" />
        </svg>
      </span>
      <span
        aria-hidden="true"
        className={`flex flex-1 items-center justify-center leading-none ${
          !tripped ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-subtle)]'
        }`}
      >
        <svg aria-hidden="true" viewBox="0 0 8 8" className="mx-auto h-[6px] w-[6px]">
          <line x1="4" y1="1.2" x2="4" y2="6.8" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      </span>

      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-[1.5px] bottom-[1.5px] flex w-[15px] items-center justify-center rounded-[8px] border transition-transform duration-150 ${
          tripped
            ? 'translate-x-0 border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
            : 'translate-x-[14px] border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
        }`}
      >
        {tripped ? (
          <span className="text-[8px] font-bold leading-none">{manuallyTripped ? '×' : '!'}</span>
        ) : (
          <span className="h-2 w-[1.5px] bg-current" />
        )}
      </span>
    </button>
  );
}

export function PduColumn({
  pdu,
  isSelected,
  occupiedSockets,
  activeDrag,
  keyboardPatch,
  hoverValidation,
  hoveredDeviceId,
  selectedDeviceId,
  onSelectPdu,
  onToggleBranchTrip,
  onStartDragFromSocket,
  onKeyboardSocketActivate,
  onStartKeyboardPatchFromSocket,
  onCancelKeyboardPatch,
}: PduColumnProps) {
  const colRef = React.useRef<HTMLElement | null>(null);
  const isOffline = !pdu.online;
  const hasTrips = pdu.trippedBranches.length > 0;
  const isDerated = pdu.deratingFactor < 0.999;

  const borderClass = isOffline
    ? 'border-[var(--fault-border)] border-dashed bg-[var(--fault-surface-bg)]'
    : hasTrips
    ? 'border-[var(--fault-border)] bg-[var(--bg-surface)]'
    : isSelected
    ? 'border-[var(--ink-primary)] bg-[var(--bg-surface)]'
    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)]';

  const statusText = isOffline
    ? '× FEED LOST'
    : hasTrips
    ? `× ${pdu.trippedBranches.length} TRIPPED`
    : pdu.neutralWarning
    ? '! NEUTRAL'
    : 'ONLINE';

  const focusDeviceId = hoveredDeviceId ?? selectedDeviceId;

  return (
    <section
      ref={colRef}
      aria-label={`PDU ${pdu.side} Vertical Busbar`}
      data-testid={`pdu-column-${pdu.side}`}
      className={`flex h-full min-h-0 flex-col overflow-hidden rounded-[12px] border surface-panel transition-colors ${borderClass}`}
    >
      {/* Top PDU Header (Click to Inspect PDU) */}
      <button
        type="button"
        onClick={onSelectPdu}
        className={`w-full shrink-0 cursor-pointer border-b border-[var(--border-hairline)] px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--ink-primary)] ${
          isSelected
            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            : isOffline
            ? 'bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)] hover:bg-[var(--bg-surface-alt)]'
            : 'bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] hover:bg-[var(--bg-inset)]'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5">
            <span
              className="inline-block h-2 w-2 bg-current"
              aria-hidden="true"
            />
            <span className="font-mono text-[11px] font-bold tracking-tight">
              PDU {pdu.side}
            </span>
            <span className="font-mono text-[10px] opacity-75">
              · {pdu.spec.capacityKva} kVA
            </span>
          </div>
          {isOffline || hasTrips ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[var(--fault-badge-ink)]">
              {isOffline && <BreakerOpenIcon className="h-2.5 w-2.5" />}
              {statusText}
            </span>
          ) : pdu.neutralWarning ? (
            <span className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold tracking-tight text-[var(--warn-badge-ink)]">
              {statusText}
            </span>
          ) : (
            <span className="font-mono text-[10px] font-medium tracking-tight opacity-70">
              {statusText}
            </span>
          )}
        </div>

        <div className="mt-0.5 truncate text-[11px] font-medium">
          {pdu.spec.model}
        </div>
        <div className="mt-0.5 flex items-center justify-between font-mono text-[9.5px] tabular-nums opacity-75">
          <span className="truncate">
            {pdu.spec.breakerTech === 'thermal-magnetic' ? 'Thermal-Mag' : 'Hydr-Mag'}
            {isDerated ? ` (×${pdu.deratingFactor.toFixed(2)})` : ''}
          </span>
          <span className="shrink-0 font-semibold opacity-100">
            {pdu.apparentKva.toFixed(1)} kVA
          </span>
        </div>
      </button>

      {/* Compact L1/L2/L3 + Neutral Telemetry Block */}
      <div className="shrink-0 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1.5">
        <div className="space-y-1">
          {(['L1', 'L2', 'L3'] as const).map((ph) => {
            const amps = pdu.phaseAmps[ph];
            const pct = Math.min(100, (amps / pdu.spec.ratedAmps) * 100);
            const overMain = amps > pdu.mainEffectiveLimitAmps + 0.01;
            return (
              <div
                key={ph}
                className="flex items-center gap-1.5 font-mono text-[10px] tabular-nums"
              >
                <PhasePatternSwatch phase={ph} className="h-2 w-3.5 shrink-0" />
                <span className="w-4 font-semibold text-[var(--ink-primary)]">
                  {ph}
                </span>
                <div className="relative h-1.5 flex-1 overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                  <div
                    className="h-full transition-all duration-200"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: overMain
                        ? 'var(--fault-stroke)'
                        : PHASE_VISUAL[ph].colorVar,
                    }}
                  />
                  {/* 80% continuous rating hairline tick */}
                  <div
                    className="absolute inset-y-0 w-px bg-[var(--ink-primary)]/50"
                    style={{ left: '80%' }}
                  />
                </div>
                <span
                  className={`w-10 text-right ${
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

        {/* Unbalance & Neutral I_N Summary Row */}
        <div className="mt-1.5 flex items-center justify-between border-t border-[var(--border-hairline)] pt-1 font-mono text-[9.5px] tabular-nums">
          <span
            className={
              pdu.unbalanceSeverity === 'critical'
                ? 'rounded-[8px] bg-[var(--btn-solid-bg)] px-1 font-bold text-[var(--btn-solid-ink)]'
                : pdu.unbalanceSeverity === 'warning'
                ? 'font-bold text-[var(--warn-ink)]'
                : 'text-[var(--ink-muted)]'
            }
          >
            {pdu.unbalanceSeverity === 'critical' || pdu.unbalanceSeverity === 'warning'
              ? '! '
              : ''}
            UNBAL {pdu.currentUnbalancePct.toFixed(1)}%
          </span>
          {pdu.isDeltaTopology ? (
            <span
              data-testid={`pdu-${pdu.side}-delta-neutral`}
              className="text-[var(--ink-subtle)]"
              title="208V 3-Phase Delta has no neutral conductor (I_N = 0A)"
            >
              I_N N/A (Δ)
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 ${
                pdu.neutralWarning
                  ? 'rounded-[8px] border border-[var(--warn-border)] px-1 font-bold text-[var(--warn-ink)]'
                  : 'text-[var(--ink-muted)]'
              }`}
              title={`Fundamental I_F ${pdu.fundamentalNeutralAmps.toFixed(1)}A + 3rd Harmonic I_3N ${pdu.triplenHarmonicNeutralAmps.toFixed(1)}A`}
            >
              {pdu.neutralWarning ? '! ' : ''}
              I_N {pdu.totalNeutralAmps.toFixed(1)}A
            </span>
          )}
        </div>
      </div>

      {/* 6 Stacked Branch Breaker Modules with Physical Rocker Switches & Keyed IEC Sockets */}
      <div className="flex min-h-0 flex-1 flex-col justify-between divide-y divide-[var(--border-hairline)] overflow-y-auto">
        {pdu.branches.map((br: BranchEvaluation) => {
          const brSpec = pdu.spec.branches.find((b) => b.id === br.branchId)!;
          const pct =
            br.effectiveTripAmps > 0
              ? Math.min(100, (br.totalAmps / br.effectiveTripAmps) * 100)
              : 0;
          const ceilingPct =
            br.effectiveTripAmps > 0
              ? Math.min(100, (br.twoNCeilingAmps / br.effectiveTripAmps) * 100)
              : 50;

          const barColor = br.tripped
            ? 'var(--fault-stroke)'
            : PHASE_VISUAL[br.phase].colorVar;

          const isTargetBranch =
            hoverValidation?.branchId === br.branchId &&
            hoverValidation.socketKey.startsWith(`${pdu.side}:`);

          return (
            <div
              key={br.branchId}
              data-testid={`pdu-${pdu.side}-branch-${br.branchId}`}
              className={`flex flex-1 flex-col justify-center px-2 py-1 transition-colors ${
                br.tripped
                  ? 'bg-[var(--fault-surface-bg)]'
                  : isTargetBranch && hoverValidation?.valid
                  ? 'bg-[var(--bg-surface-alt)]'
                  : isTargetBranch && !hoverValidation?.valid
                  ? 'bg-[var(--fault-surface-bg)]'
                  : 'bg-[var(--bg-surface)]'
              }`}
            >
              {/* Branch Header: ID · Phase | Amperage / Exact Derated Limit | Tactile Breaker Rocker */}
              <div className="flex items-center justify-between gap-1 font-mono text-[10px] tabular-nums">
                <div className="flex items-center gap-1">
                  <PhasePatternSwatch phase={br.phase} className="h-2 w-2.5 shrink-0" />
                  <span
                    className={`font-bold ${
                      br.tripped ? 'text-[var(--fault-surface-ink)]' : 'text-[var(--ink-primary)]'
                    }`}
                  >
                    {br.branchId}
                  </span>
                  <span className="font-semibold text-[var(--ink-muted)]">
                    {br.phase}
                  </span>
                  {br.tripped && (
                    <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1 text-[8px] font-bold text-[var(--fault-badge-ink)]">
                      ×
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-semibold ${
                      br.tripped
                        ? 'font-bold text-[var(--fault-ink)]'
                        : br.severity === 'warning'
                        ? 'font-bold text-[var(--warn-ink)]'
                        : 'text-[var(--ink-primary)]'
                    }`}
                    title={
                      isDerated
                        ? `Derated from ${br.ratedAmps}A breaker (NEC 80% × ${pdu.deratingFactor.toFixed(2)} thermal factor)`
                        : `NEC 210.20(A) 80% continuous limit on ${br.ratedAmps}A breaker`
                    }
                  >
                    {!br.tripped && br.severity === 'warning' ? '! ' : ''}
                    {br.totalAmps.toFixed(1)}/{br.effectiveTripAmps.toFixed(1)}A
                  </span>

                  <BreakerRockerSwitch
                    testId={`breaker-${pdu.side}-${br.branchId}`}
                    tripped={br.tripped}
                    manuallyTripped={br.manuallyTripped}
                    label={
                      br.manuallyTripped
                        ? `Close ${pdu.side}:${br.branchId} breaker`
                        : `Trip ${pdu.side}:${br.branchId} breaker`
                    }
                    title={
                      br.manuallyTripped
                        ? 'Manually tripped — click rocker to reset breaker'
                        : br.tripped
                        ? 'Overload tripped — reduce load or click to toggle manual lock'
                        : 'Physical breaker rocker ON — click to trip branch'
                    }
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleBranchTrip(br.branchId);
                    }}
                  />
                </div>
              </div>

              {/* Exact derated breaker notice when thermal-magnetic derates */}
              {isDerated && (
                <div
                  className={`mt-0.5 flex items-center justify-between font-mono text-[8.5px] font-semibold tabular-nums ${
                    br.tripped
                      ? 'text-[var(--fault-ink)]'
                      : 'text-[var(--warn-ink)]'
                  }`}
                >
                  <span>! DERATED LIMIT</span>
                  <span>
                    {br.effectiveTripAmps.toFixed(1)}A / {br.ratedAmps}A
                  </span>
                </div>
              )}

              {/* Utilization Bar with 40% 2N Ceiling Hairline Tick */}
              <div className="relative mt-1 h-1.5 w-full overflow-hidden border border-[var(--border-hairline)] bg-[var(--bg-inset)]">
                <div
                  className="h-full transition-all duration-200"
                  style={{ width: `${pct}%`, backgroundColor: barColor }}
                />
                <div
                  className="absolute inset-y-0 w-px bg-[var(--ink-primary)]"
                  style={{ left: `${ceilingPct}%` }}
                  title={`2N 40% ceiling: ${br.twoNCeilingAmps.toFixed(1)}A`}
                />
              </div>

              {/* Keyed Physical IEC Outlet Sockets — Single Crisp Row */}
              <div
                className="mt-1 grid gap-1"
                style={{
                  gridTemplateColumns: `repeat(${brSpec.outletTypes.length}, minmax(0, 1fr))`,
                }}
              >
                {brSpec.outletTypes.map((socketType, oi) => {
                  const socketKey = `${pdu.side}:${br.branchId}:${oi}`;
                  const occupant = occupiedSockets.get(socketKey);
                  const cordEval = br.cords.find((c) => c.outletIndex === oi);
                  const isMismatch = cordEval ? !cordEval.plugCompatible : false;
                  const isCollision = Boolean(cordEval?.outletCollision);
                  const isFocused =
                    occupant !== undefined &&
                    focusDeviceId !== null &&
                    occupant.deviceId === focusDeviceId;

                  let dragState:
                    | 'none'
                    | 'compat'
                    | 'incompat'
                    | 'hovered-ok'
                    | 'hovered-err' = 'none';
                  const activeSource = activeDrag ?? keyboardPatch;
                  if (activeSource) {
                    const sameSide = activeSource.feed === pdu.side;
                    const isSelfSocket =
                      occupant?.deviceId === activeSource.deviceId &&
                      occupant.feed === activeSource.feed &&
                      occupant.cordIndex === activeSource.cordIndex;
                    const plugOk = isPlugCompatible(activeSource.plug, socketType);
                    const freeOk = !occupant || isSelfSocket;
                    const isHovered = activeDrag && hoverValidation?.socketKey === socketKey;

                    if (isHovered) {
                      dragState = hoverValidation?.valid
                        ? 'hovered-ok'
                        : 'hovered-err';
                    } else if (sameSide && plugOk && freeOk) {
                      dragState = 'compat';
                    } else {
                      dragState = 'incompat';
                    }
                  }

                  const socketClass =
                    dragState === 'hovered-ok'
                      ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)] scale-110 z-10'
                      : dragState === 'hovered-err'
                      ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)] scale-110 z-10'
                      : dragState === 'compat'
                      ? 'border-[var(--ink-primary)] border-dashed bg-[var(--bg-surface)] text-[var(--ink-primary)] ring-1 ring-[var(--ink-primary)]/40'
                      : dragState === 'incompat'
                      ? 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-subtle)] opacity-25'
                      : isMismatch || isCollision
                      ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                      : occupant
                      ? isFocused
                        ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                        : 'border-[var(--ink-secondary)] bg-[var(--ink-secondary)] text-[var(--bg-surface)]'
                      : 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-muted)]';

                  const handleSocketKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
                    if (e.key === 'Escape' && keyboardPatch) {
                      e.preventDefault();
                      onCancelKeyboardPatch();
                      return;
                    }
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (keyboardPatch) {
                        onKeyboardSocketActivate(socketKey);
                      } else if (occupant) {
                        onStartKeyboardPatchFromSocket(
                          occupant.deviceId,
                          occupant.feed,
                          occupant.cordIndex
                        );
                      }
                      return;
                    }
                    if (
                      e.key === 'ArrowLeft' ||
                      e.key === 'ArrowRight' ||
                      e.key === 'ArrowUp' ||
                      e.key === 'ArrowDown'
                    ) {
                      const container = colRef.current;
                      if (!container) return;
                      const allSockets = Array.from(
                        container.querySelectorAll<HTMLElement>('[data-socket-id]')
                      );
                      const curIdx = allSockets.indexOf(e.currentTarget);
                      if (curIdx < 0) return;
                      e.preventDefault();
                      const rowLen = brSpec.outletTypes.length;
                      let nextIdx = curIdx;
                      if (e.key === 'ArrowRight') nextIdx = Math.min(allSockets.length - 1, curIdx + 1);
                      if (e.key === 'ArrowLeft') nextIdx = Math.max(0, curIdx - 1);
                      if (e.key === 'ArrowDown') nextIdx = Math.min(allSockets.length - 1, curIdx + rowLen);
                      if (e.key === 'ArrowUp') nextIdx = Math.max(0, curIdx - rowLen);
                      allSockets[nextIdx]?.focus();
                    }
                  };

                  return (
                    <div
                      key={socketKey}
                      role="button"
                      tabIndex={0}
                      data-socket-id={socketKey}
                      aria-label={
                        occupant
                          ? `PDU ${pdu.side} ${br.branchId} outlet ${oi + 1} ${formatSocketShort(socketType)} (${socketType}), occupied by ${occupant.deviceLabel}`
                          : `PDU ${pdu.side} ${br.branchId} outlet ${oi + 1} ${formatSocketShort(socketType)} (${socketType}), free`
                      }
                      onKeyDown={handleSocketKeyDown}
                      onClick={(e) => {
                        if (keyboardPatch) {
                          e.stopPropagation();
                          onKeyboardSocketActivate(socketKey);
                        }
                      }}
                      onPointerDown={(e) => {
                        if (keyboardPatch) return;
                        if (occupant) {
                          onStartDragFromSocket(
                            e,
                            occupant.deviceId,
                            occupant.feed,
                            occupant.cordIndex
                          );
                        }
                      }}
                      title={
                        keyboardPatch
                          ? `Press Enter or click to patch ${keyboardPatch.deviceLabel} ${keyboardPatch.feed}${keyboardPatch.cordIndex + 1} to #${oi + 1} ${socketType}`
                          : occupant
                          ? `#${oi + 1} ${socketType} — ${occupant.deviceLabel} (${occupant.plug}, ${occupant.amps.toFixed(1)}A). Drag or press Enter to re-patch.`
                          : `#${oi + 1} ${socketType} — Free keyed receptacle`
                      }
                      className={`relative flex h-[24px] select-none flex-col items-center justify-center rounded-[6px] border px-0.5 font-mono text-[7px] font-semibold leading-none transition-transform focus-visible:z-20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
                        keyboardPatch
                          ? 'cursor-pointer'
                          : occupant
                          ? 'cursor-grab active:cursor-grabbing'
                          : 'cursor-default'
                      } ${socketClass}`}
                    >
                      <IecSocketGlyph socketType={socketType} className="h-[10px] w-[14px]" />
                      <span className="mt-[1px] truncate text-[6.5px] tracking-tight">
                        {formatSocketShort(socketType)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
