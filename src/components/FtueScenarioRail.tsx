import React from 'react';
import { Check, ChevronRight, X } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';

export function FtueScenarioRail() {
  const ftueDismissed = useRackStore((s) => s.ftueDismissed);
  const ftueStep = useRackStore((s) => s.ftueStep);
  const evaluation = useRackStore((s) => s.evaluation);
  const dismissFtue = useRackStore((s) => s.dismissFtue);
  const selectEntity = useRackStore((s) => s.selectEntity);
  const setFaultScenario = useRackStore((s) => s.setFaultScenario);
  const runAutoBalance = useRackStore((s) => s.runAutoBalance);

  if (ftueDismissed) return null;

  const isCleanlyVerified =
    ftueStep === 'done' &&
    evaluation.trippedBranchCount === 0 &&
    evaluation.hardShutdownCount === 0;

  const steps = [
    {
      num: 1 as const,
      code: '01',
      title: 'Inspect Unbalanced Rack',
      detail: 'Check PDU B headroom',
      done: ftueStep === 2 || ftueStep === 3 || ftueStep === 'done',
      active: ftueStep === 1,
      onClick: () => selectEntity({ kind: 'pdu', side: 'B' }),
    },
    {
      num: 2 as const,
      code: '02',
      title: 'Kill Feed A',
      detail: 'Inject N-1 outage',
      done: ftueStep === 3 || ftueStep === 'done',
      active: ftueStep === 2,
      onClick: () => setFaultScenario('feed-a-loss'),
    },
    {
      num: 3 as const,
      code: '03',
      title: 'Auto-Balance (CSP)',
      detail: 'Solve trips in <50ms',
      done: ftueStep === 'done',
      active: ftueStep === 3,
      onClick: () => runAutoBalance(),
    },
  ];

  return (
    <div
      data-testid="ftue-rail"
      aria-label="Guided commissioning workflow"
      className="no-print hidden shrink-0 items-center justify-between gap-3 border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-1 text-xs md:flex lg:px-5"
    >
      <div className="flex min-w-0 items-center gap-1.5 overflow-x-auto">
        <span className="mr-1 shrink-0 font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)]">
          Workflow
        </span>

        {steps.map((step, i) => (
          <React.Fragment key={step.code}>
            <button
              type="button"
              onClick={step.onClick}
              className={`inline-flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2 py-0.5 transition-colors ${
                step.active
                  ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                  : step.done
                  ? 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-muted)] hover:border-[var(--ink-primary)] hover:text-[var(--ink-primary)]'
                  : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
              }`}
            >
              <span className="font-mono text-[10px] font-bold opacity-85">
                {step.done ? <Check className="h-3 w-3" aria-hidden="true" /> : step.code}
              </span>
              <span className="font-semibold">{step.title}</span>
              <span
                className={`hidden text-[11px] xl:inline ${
                  step.active ? 'opacity-80' : 'text-[var(--ink-muted)]'
                }`}
              >
                — {step.detail}
              </span>
            </button>
            {i < steps.length - 1 && (
              <ChevronRight className="h-3 w-3 shrink-0 text-[var(--ink-subtle)]" aria-hidden="true" />
            )}
          </React.Fragment>
        ))}

        {isCleanlyVerified && (
          <span className="ml-2 whitespace-nowrap rounded-[8px] border border-[var(--ink-primary)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--ink-primary)]">
            ✓ N-1 Verified · 0 Trips
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={dismissFtue}
        aria-label="Dismiss workflow guide"
        className="flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
