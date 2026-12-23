import React from 'react';
import { useRackStore } from '../store/useRackStore';
import { buildRootCauseReport } from '../engine/rootCause';
import {
  BreakerClosedIcon,
  PhaseBalanceIcon,
  WyeTopologyIcon,
} from './icons/TechnicalIcons';

export function RootCauseCard() {
  const evaluation = useRackStore((s) => s.evaluation);
  const runAutoBalance = useRackStore((s) => s.runAutoBalance);
  const setTopologyMode = useRackStore((s) => s.setTopologyMode);
  const setFaultScenario = useRackStore((s) => s.setFaultScenario);
  const clearManualBranchTrips = useRackStore((s) => s.clearManualBranchTrips);

  const report = React.useMemo(() => buildRootCauseReport(evaluation), [evaluation]);

  if (!report) return null;

  const isCritical = report.severity === 'critical';

  const handleAction = () => {
    if (!report.recommendedAction) return;
    switch (report.recommendedAction.id) {
      case 'auto-balance':
        runAutoBalance();
        break;
      case 'switch-3feed':
        setTopologyMode('3-feed-N+1');
        break;
      case 'restore-normal':
        setFaultScenario('normal');
        clearManualBranchTrips();
        break;
      case 'cool-aisle':
        clearManualBranchTrips();
        break;
    }
  };

  return (
    <section
      aria-label="Fault Diagnosis"
      data-testid="root-cause-card"
      className={`flex flex-col justify-between gap-2.5 rounded-[12px] border px-3.5 py-2.5 surface-panel sm:flex-row sm:items-center ${
        isCritical
          ? 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
          : 'border-[var(--warn-border)] bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)]'
      }`}
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase tracking-wider ${
              isCritical
                ? 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                : 'border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] text-[var(--warn-badge-ink)]'
            }`}
          >
            <span aria-hidden="true">{isCritical ? '×' : '!'}</span>
            {isCritical ? 'Fault Active' : 'Limit Advisory'}
          </span>
          <h2 className="text-pretty text-xs font-bold tracking-tight sm:text-[13px]">
            {report.headline}
          </h2>
        </div>

        <p className="mt-1 text-[11.5px] leading-snug text-pretty">{report.explanation}</p>

        {report.evidence.length > 0 && (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono text-[10px] font-medium tabular-nums opacity-85">
            {report.evidence.map((item, i) => (
              <span key={i} className="inline-flex items-center gap-1">
                {i > 0 && <span aria-hidden="true">·</span>}
                {item}
              </span>
            ))}
          </div>
        )}
      </div>

      {report.recommendedAction && (
        <button
          type="button"
          onClick={handleAction}
          data-testid="root-cause-cta"
          className={`inline-flex min-h-[36px] shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] border px-3 py-1.5 font-mono text-[11px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
            isCritical
              ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]'
              : 'border-[var(--ink-primary)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:bg-[var(--btn-solid-bg)] hover:text-[var(--btn-solid-ink)]'
          }`}
        >
          {report.recommendedAction.id === 'auto-balance' ? (
            <PhaseBalanceIcon className="h-3.5 w-3.5" />
          ) : report.recommendedAction.id === 'switch-3feed' ? (
            <WyeTopologyIcon className="h-3.5 w-3.5" />
          ) : (
            <BreakerClosedIcon className="h-3.5 w-3.5" />
          )}
          {report.recommendedAction.label}
        </button>
      )}
    </section>
  );
}
