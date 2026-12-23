import React from 'react';
import { PduEvaluation } from '../../types/power';
import { PhasePatternSwatch } from '../PduColumn';
import { BreakerOpenIcon, WyeTopologyIcon } from '../icons/TechnicalIcons';

interface PduCStripProps {
  pduC: PduEvaluation;
  isSelected: boolean;
  onSelect: () => void;
}

/**
 * Compact live telemetry strip for the physical 3rd PDU (PDU C) when
 * 3-Feed N+1 (2+2+2) topology is active. Clicking opens PDU C in DetailInspector.
 */
export function PduCStrip({ pduC, isSelected, onSelect }: PduCStripProps) {
  const isOffline = !pduC.online;
  const hasTrips = pduC.trippedBranches.length > 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      data-testid="pdu-c-strip"
      aria-label="Inspect PDU C (3-Feed N+1)"
      className={`flex w-full cursor-pointer flex-wrap items-center justify-between gap-2 rounded-[12px] border px-3 py-1.5 surface-panel text-left font-mono text-[10.5px] tabular-nums transition-colors ${
        isOffline || hasTrips
          ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
          : isSelected
          ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
      }`}
    >
      <div className="flex items-center gap-2">
        {isOffline ? (
          <BreakerOpenIcon className="h-3.5 w-3.5 shrink-0" />
        ) : (
          <WyeTopologyIcon className="h-3.5 w-3.5 shrink-0" />
        )}
        <span className="font-bold">PDU C (3-FEED N+1 · 2+2+2)</span>
        <span className="opacity-70">{pduC.spec.model}</span>
        {isOffline || hasTrips ? (
          <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
            × {isOffline ? 'FEED C LOST' : `${pduC.trippedBranches.length} TRIPPED`}
          </span>
        ) : (
          <span className="font-semibold opacity-80">ONLINE</span>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {(['L1', 'L2', 'L3'] as const).map((ph) => (
          <span key={ph} className="inline-flex items-center gap-1">
            {!isSelected && <PhasePatternSwatch phase={ph} className="h-2 w-3 shrink-0" />}
            <span className="font-semibold">{ph}</span> {pduC.phaseAmps[ph].toFixed(1)}A
          </span>
        ))}
        <span className="opacity-50">·</span>
        <span>{pduC.apparentKva.toFixed(1)} kVA</span>
        <span className="opacity-50">·</span>
        <span>UNBAL {pduC.currentUnbalancePct.toFixed(1)}%</span>
        <span className="opacity-50">·</span>
        <span>
          {pduC.isDeltaTopology
            ? 'I_N N/A (Δ)'
            : `I_N ${pduC.totalNeutralAmps.toFixed(1)}A`}
        </span>
      </div>
    </button>
  );
}
