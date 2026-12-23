import React, { useState } from 'react';
import { Flame, Shield } from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { formatTemperature } from '../engine/rowEngine';
import {
  BreakerClosedIcon,
  BreakerOpenIcon,
  HarmonicWaveIcon,
  RockerSwitchIcon,
} from './icons/TechnicalIcons';

export function FaultInjectionBar() {
  const config = useRackStore((s) => s.config);
  const tempUnit = useRackStore((s) => s.settings.tempUnit);
  const evaluation = useRackStore((s) => s.evaluation);
  const setFaultScenario = useRackStore((s) => s.setFaultScenario);
  const toggleManualBranchTrip = useRackStore((s) => s.toggleManualBranchTrip);
  const clearManualBranchTrips = useRackStore((s) => s.clearManualBranchTrips);
  const setAmbientTempC = useRackStore((s) => s.setAmbientTempC);
  const setThirdHarmonicOverride = useRackStore((s) => s.setThirdHarmonicOverride);
  const setTopologyMode = useRackStore((s) => s.setTopologyMode);

  const [branchMenuOpen, setBranchMenuOpen] = useState(false);

  const topology = config.topologyMode ?? '2N';
  const isThreeFeed = topology === '3-feed-N+1';

  const activeScenario = !evaluation.feedAOnline
    ? 'feed-a-loss'
    : !evaluation.feedBOnline
    ? 'feed-b-loss'
    : isThreeFeed && !evaluation.feedCOnline
    ? 'feed-c-loss'
    : 'normal';

  const manualTrips = config.trippedBranchOverrides ?? [];

  const minEffectiveBranchLimit = Math.min(
    ...evaluation.pduA.branches.map((b) => b.effectiveTripAmps),
    ...evaluation.pduB.branches.map((b) => b.effectiveTripAmps),
    ...(evaluation.pduC?.branches.map((b) => b.effectiveTripAmps) ?? [])
  );
  const anyThermalDerated =
    evaluation.pduA.deratingFactor < 0.999 ||
    evaluation.pduB.deratingFactor < 0.999 ||
    (evaluation.pduC ? evaluation.pduC.deratingFactor < 0.999 : false);

  const maxNeutralAmps = Math.max(
    evaluation.pduA.totalNeutralAmps,
    evaluation.pduB.totalNeutralAmps,
    evaluation.pduC?.totalNeutralAmps ?? 0
  );
  const anyNeutralWarn =
    evaluation.pduA.neutralWarning ||
    evaluation.pduB.neutralWarning ||
    Boolean(evaluation.pduC?.neutralWarning);

  return (
    <footer
      aria-label="Fault Injection Studio"
      data-testid="fault-injection-bar"
      className="no-print relative hidden shrink-0 items-center justify-between gap-3 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-4 py-2 text-[var(--ink-primary)] md:flex lg:px-5"
    >
      {/* Left Zone: Feed Fault Modes + Single-Branch Trip Matrix */}
      <div className="flex items-center gap-2.5">
        <span className="hidden font-mono text-[10px] font-bold uppercase tracking-wider text-[var(--ink-muted)] xl:inline">
          Fault Studio
        </span>

        <div
          role="group"
          aria-label="Feed fault mode"
          className="inline-flex rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setFaultScenario('normal')}
            aria-pressed={activeScenario === 'normal'}
            className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:px-2.5 lg:text-[11px] ${
              activeScenario === 'normal'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <BreakerClosedIcon className="h-3 w-3 shrink-0" />
            {isThreeFeed ? 'Normal A+B+C' : 'Normal A+B'}
          </button>

          <button
            type="button"
            onClick={() => setFaultScenario('feed-a-loss')}
            aria-pressed={activeScenario === 'feed-a-loss'}
            data-testid="fault-feed-a-loss"
            className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:px-2.5 lg:text-[11px] ${
              activeScenario === 'feed-a-loss'
                ? 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <BreakerOpenIcon className="h-3 w-3 shrink-0" />
            Feed A Loss
          </button>

          <button
            type="button"
            onClick={() => setFaultScenario('feed-b-loss')}
            aria-pressed={activeScenario === 'feed-b-loss'}
            data-testid="fault-feed-b-loss"
            className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:px-2.5 lg:text-[11px] ${
              activeScenario === 'feed-b-loss'
                ? 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            <BreakerOpenIcon className="h-3 w-3 shrink-0" />
            Feed B Loss
          </button>

          {isThreeFeed && (
            <button
              type="button"
              onClick={() => setFaultScenario('feed-c-loss')}
              aria-pressed={activeScenario === 'feed-c-loss'}
              data-testid="fault-feed-c-loss"
              className={`inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:px-2.5 lg:text-[11px] ${
                activeScenario === 'feed-c-loss'
                  ? 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
              }`}
            >
              <BreakerOpenIcon className="h-3 w-3 shrink-0" />
              Feed C Loss
            </button>
          )}
        </div>

        {/* Single-Branch Breaker Trip Popover */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setBranchMenuOpen((v) => !v)}
            aria-expanded={branchMenuOpen}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-[8px] border px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors lg:px-2.5 lg:text-[11px] ${
              manualTrips.length > 0
                ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                : branchMenuOpen
                ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
            }`}
          >
            <RockerSwitchIcon className="h-3 w-3 shrink-0" />
            <span>Branch Trip</span>
            {manualTrips.length > 0 && <span className="font-bold">({manualTrips.length})</span>}
          </button>

          {branchMenuOpen && (
            <div
              role="dialog"
              aria-label="Single-branch breaker trip selector"
              className="absolute bottom-full left-0 z-40 mb-2 w-[310px] rounded-[8px] border border-[var(--ink-primary)] bg-[var(--bg-surface)] p-3 text-[var(--ink-primary)]"
            >
              <div className="flex items-center justify-between border-b border-[var(--border-hairline)] pb-1.5">
                <span className="font-mono text-[10px] font-bold uppercase tracking-wider">
                  Manual Branch Breaker Fault
                </span>
                {manualTrips.length > 0 && (
                  <button
                    type="button"
                    onClick={clearManualBranchTrips}
                    className="cursor-pointer font-mono text-[10px] font-semibold text-[var(--ink-primary)] underline hover:opacity-75"
                  >
                    Reset All
                  </button>
                )}
              </div>

              <div className="mt-2.5 space-y-2.5">
                {(evaluation.pduC ? (['A', 'B', 'C'] as const) : (['A', 'B'] as const)).map(
                  (side) => {
                    const pdu =
                      side === 'A'
                        ? evaluation.pduA
                        : side === 'B'
                        ? evaluation.pduB
                        : evaluation.pduC!;
                    return (
                      <div key={side}>
                        <div className="mb-1 font-mono text-[10px] font-semibold text-[var(--ink-muted)]">
                          PDU {side} Breakers
                        </div>
                        <div className="grid grid-cols-6 gap-1">
                          {pdu.branches.map((br) => (
                            <button
                              key={`${side}:${br.branchId}`}
                              type="button"
                              onClick={() => toggleManualBranchTrip(side, br.branchId)}
                              className={`cursor-pointer rounded-[8px] border py-1 font-mono text-[10px] font-semibold transition-colors ${
                                br.manuallyTripped
                                  ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                                  : br.tripped
                                  ? 'border-[var(--fault-border)] border-dashed bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
                                  : 'border-[var(--border-hairline)] bg-[var(--bg-inset)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                              }`}
                            >
                              {br.branchId}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  }
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Center Zone: Thermal Ramp + Harmonic Surge */}
      <div className="flex items-center gap-4">
        <div className="flex items-center gap-2">
          <Flame
            className={`h-3.5 w-3.5 shrink-0 ${
              anyThermalDerated ? 'text-[var(--ink-primary)]' : 'text-[var(--ink-muted)]'
            }`}
            aria-hidden="true"
          />
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
              <label htmlFor="fault-thermal-ramp" className="text-[var(--ink-muted)]">
                Hot Aisle
              </label>
              <span
                className={`font-semibold ${
                  anyThermalDerated
                    ? 'font-bold text-[var(--warn-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {anyThermalDerated ? '! ' : ''}
                {formatTemperature(config.ambientTempC, tempUnit)}
                {anyThermalDerated && ` · ${minEffectiveBranchLimit.toFixed(1)}A/20A`}
              </span>
            </div>
            <input
              id="fault-thermal-ramp"
              type="range"
              min={20}
              max={65}
              step={1}
              value={config.ambientTempC}
              onChange={(e) => setAmbientTempC(Number(e.target.value))}
              className="h-2.5 w-24 cursor-pointer accent-[var(--ink-primary)] lg:w-28"
            />
          </div>
        </div>

        <div
          className={`hidden items-center gap-2 border-l border-[var(--border-hairline)] pl-4 lg:flex ${
            evaluation.isDeltaTopology ? 'opacity-50' : ''
          }`}
          title={
            evaluation.isDeltaTopology
              ? '208V 3-Phase Delta has no neutral conductor — H3 neutral return is N/A'
              : 'Inject triplen 3rd harmonic surge into Wye neutral conductor'
          }
        >
          <HarmonicWaveIcon
            className={`h-3.5 w-3.5 shrink-0 ${
              !evaluation.isDeltaTopology && anyNeutralWarn
                ? 'text-[var(--ink-primary)]'
                : 'text-[var(--ink-muted)]'
            }`}
          />
          <div className="flex flex-col">
            <div className="flex items-center justify-between gap-2 font-mono text-[10px] tabular-nums">
              <label htmlFor="fault-harmonic-surge" className="text-[var(--ink-muted)]">
                H3 Surge
              </label>
              <span
                data-testid="fault-bar-neutral-readout"
                className={`font-semibold ${
                  !evaluation.isDeltaTopology && anyNeutralWarn
                    ? 'font-bold text-[var(--warn-ink)]'
                    : 'text-[var(--ink-primary)]'
                }`}
              >
                {!evaluation.isDeltaTopology && anyNeutralWarn ? '! ' : ''}
                {evaluation.isDeltaTopology
                  ? 'N/A · Delta'
                  : config.thirdHarmonicOverride === null
                  ? `Auto · I_N ${maxNeutralAmps.toFixed(0)}A`
                  : `${Math.round(config.thirdHarmonicOverride * 100)}% · I_N ${maxNeutralAmps.toFixed(0)}A`}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <input
                id="fault-harmonic-surge"
                type="range"
                min={0}
                max={60}
                step={5}
                disabled={evaluation.isDeltaTopology}
                value={
                  config.thirdHarmonicOverride === null
                    ? 15
                    : Math.round(config.thirdHarmonicOverride * 100)
                }
                onChange={(e) => setThirdHarmonicOverride(Number(e.target.value) / 100)}
                className="h-2.5 w-20 cursor-pointer accent-[var(--ink-primary)] disabled:cursor-not-allowed xl:w-24"
              />
              {!evaluation.isDeltaTopology && config.thirdHarmonicOverride !== null && (
                <button
                  type="button"
                  onClick={() => setThirdHarmonicOverride(null)}
                  className="cursor-pointer font-mono text-[9px] font-semibold text-[var(--ink-primary)] underline hover:opacity-75"
                >
                  Auto
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Right Zone: Topology Switch (2N vs 3-Feed N+1) */}
      <div className="flex items-center gap-2 border-l border-[var(--border-hairline)] pl-3">
        <Shield className="hidden h-3.5 w-3.5 text-[var(--ink-muted)] xl:block" aria-hidden="true" />
        <div
          role="group"
          aria-label="Rack power topology"
          className="inline-flex rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5"
        >
          <button
            type="button"
            onClick={() => setTopologyMode('2N')}
            aria-pressed={topology === '2N'}
            className={`cursor-pointer whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
              topology === '2N'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            2N
          </button>
          <button
            type="button"
            onClick={() => setTopologyMode('3-feed-N+1')}
            aria-pressed={topology === '3-feed-N+1'}
            data-testid="topology-3feed"
            title="3-Feed N+1: 6-PSU GPU servers retain 4/6 energized PSUs during single feed loss"
            className={`cursor-pointer whitespace-nowrap rounded-[8px] px-2 py-1 font-mono text-[10.5px] font-semibold transition-colors ${
              topology === '3-feed-N+1'
                ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
            }`}
          >
            3-Feed N+1
          </button>
        </div>
      </div>
    </footer>
  );
}
