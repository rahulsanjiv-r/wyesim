import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  autoBalanceIntermediateTopology,
  buildChangeTicketPdfBytes,
  buildJsonAuditLog,
  buildRollupSummary,
  buildTechnicianCsvDiffPlan,
  ComplianceProfile,
  evaluateCoolingCdus,
  evaluateIntermediateTopology,
  evaluateOrv3Busbars,
  evaluatePreChangeValidation,
  evaluateTelemetryDrift,
  IntermediateBalanceResult,
  IntermediateDevice,
  IntermediateEvaluation,
  IntermediateTopology,
  PE_ENGINEERING_DISCLAIMER,
} from '@wyesim/core';
import { fetchRackTopology, isRollupResponse, RollupTopologyResponse } from './apiClient';

interface Props {
  apiUrl: string;
  rackId: string;
  initialIncludePlanned: boolean;
  defaultComplianceProfile: ComplianceProfile;
  netboxBranch?: string;
}

type FeedTopoChoice = 'auto' | '3P_WYE' | '3P_DELTA' | '1P_AC';

function triggerDownload(filename: string, content: string | Uint8Array, mime: string): void {
  const part = typeof content === 'string' ? content : (content as BlobPart);
  const blob = new Blob([part], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SvgLoadBar({
  amps,
  limitAmps,
  ratedAmps,
  color,
}: {
  amps: number;
  limitAmps: number;
  ratedAmps: number;
  color: string;
}) {
  const maxScale = Math.max(ratedAmps, amps, 1);
  const fillW = Math.min(100, Math.max(0, (amps / maxScale) * 100));
  const limitX = Math.min(100, Math.max(0, (limitAmps / maxScale) * 100));
  const isOver = amps > limitAmps + 1e-4;
  return (
    <svg
      className="ws-svg-bar"
      viewBox="0 0 100 10"
      preserveAspectRatio="none"
      role="img"
      aria-label={`${amps.toFixed(1)}A of ${ratedAmps.toFixed(0)}A (limit ${limitAmps.toFixed(1)}A)`}
    >
      <rect x="0" y="1" width="100" height="8" rx="3.5" fill="var(--ws-bar-track)" />
      <rect
        x="0"
        y="1"
        width={fillW}
        height="8"
        rx="3.5"
        fill={isOver ? 'var(--ws-fail-border)' : color}
      />
      <line
        x1={limitX}
        y1="0"
        x2={limitX}
        y2="10"
        stroke="var(--ws-ink)"
        strokeWidth="1"
        strokeDasharray="1.5 1"
      />
    </svg>
  );
}

function RackElevationHeatmap({
  topology,
  evaluation,
}: {
  topology: IntermediateTopology;
  evaluation: IntermediateEvaluation;
}) {
  const maxU = 42;
  const rowH = 8;
  const devStatusMap = new Map(evaluation.devices.map((d) => [d.id, d]));
  const racked = topology.devices.filter((d) => d.u_position !== null && d.u_position !== undefined && d.u_height > 0);
  const zeroU = topology.pdus.filter((p) => p.status !== 'offline');

  return (
    <svg
      className="ws-elevation-svg"
      viewBox={`0 0 240 ${maxU * rowH + 16}`}
      role="img"
      aria-label="42U rack elevation power and failover heatmap"
    >
      <rect x="24" y="4" width="150" height={maxU * rowH} rx="5" fill="var(--ws-bg-alt)" stroke="var(--ws-border)" strokeWidth="1" />
      {Array.from({ length: maxU }).map((_, idx) => {
        const uNum = maxU - idx;
        const y = 4 + idx * rowH;
        return (
          <g key={uNum}>
            <line x1="24" y1={y} x2="174" y2={y} stroke="var(--ws-border)" strokeWidth="0.3" />
            {(uNum === 42 || uNum === 1 || uNum % 5 === 0) && (
              <text x="20" y={y + 6.2} fontSize="5.5" textAnchor="end" fill="var(--ws-muted)">
                U{uNum}
              </text>
            )}
          </g>
        );
      })}
      {racked.map((dev) => {
        const uPos = dev.u_position ?? 1;
        const uH = Math.max(1, dev.u_height);
        const y = 4 + (maxU - (uPos + uH - 1)) * rowH;
        const h = uH * rowH;
        const ev = devStatusMap.get(dev.id);
        let fill = 'var(--ws-pass-bg)';
        let stroke = 'var(--ws-pass-border)';
        if (ev?.status === 'HARD_SHUTDOWN') {
          fill = 'var(--ws-fail-bg)';
          stroke = 'var(--ws-fail-border)';
        } else if (ev?.status === 'THROTTLED' || ev?.spofReason) {
          fill = 'var(--ws-warn-bg)';
          stroke = 'var(--ws-warn-border)';
        }
        return (
          <g key={dev.id}>
            <rect x="26" y={y + 0.5} width="146" height={Math.max(5, h - 1)} rx="2.5" fill={fill} stroke={stroke} strokeWidth="0.8" />
            <text x="30" y={y + Math.min(h - 1.5, 6.2)} fontSize="5.2" fill="var(--ws-ink)">
              {dev.name.slice(0, 26)} ({ev ? `${(ev.activeWatts / 1000).toFixed(1)}kW` : '0kW'})
            </text>
          </g>
        );
      })}
      <text x="204" y="10" fontSize="5.5" textAnchor="middle" fill="var(--ws-muted)">
        0U PDUs
      </text>
      {zeroU.slice(0, 4).map((pdu, i) => {
        const pe = evaluation.pdus.find((x) => x.id === pdu.id);
        const x = 180 + i * 14;
        const fill = !pe?.online
          ? 'var(--ws-bar-track)'
          : pe.trippedBreakerIds.length > 0 || pe.mainOverloaded
          ? 'var(--ws-fail-bg)'
          : pe.neutralWarning
          ? 'var(--ws-warn-bg)'
          : 'var(--ws-pass-bg)';
        const stroke = pe?.trippedBreakerIds.length ? 'var(--ws-fail-border)' : 'var(--ws-border)';
        return (
          <g key={pdu.id}>
            <rect x={x} y="14" width="11" height={maxU * rowH - 12} rx="3" fill={fill} stroke={stroke} strokeWidth="0.8" />
            <text
              x={x + 5.5}
              y={14 + (maxU * rowH - 12) / 2}
              fontSize="4.6"
              textAnchor="middle"
              fill="var(--ws-ink)"
              transform={`rotate(-90 ${x + 5.5} ${14 + (maxU * rowH - 12) / 2})`}
            >
              {pdu.name.slice(0, 18)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function NetboxWyesimApp({
  apiUrl,
  rackId,
  initialIncludePlanned,
  defaultComplianceProfile,
  netboxBranch,
}: Props) {
  const [baseTopology, setBaseTopology] = useState<IntermediateTopology | null>(null);
  const [rollup, setRollup] = useState<RollupTopologyResponse | null>(null);
  const [includePlanned, setIncludePlanned] = useState(initialIncludePlanned);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [complianceProfile, setComplianceProfile] = useState<ComplianceProfile>(defaultComplianceProfile);
  const [topologyOverride, setTopologyOverride] = useState<FeedTopoChoice>('auto');
  const [ambientTempC, setAmbientTempC] = useState(35);
  const [thdPct, setThdPct] = useState(15);
  const [cableDerating, setCableDerating] = useState(1.0);
  const [selectedScenario, setSelectedScenario] = useState<string>('WORST');
  const [failedBreakers, setFailedBreakers] = useState<string[]>([]);
  const [failedFeeds, setFailedFeeds] = useState<string[]>([]);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const [whatIfDevices, setWhatIfDevices] = useState<IntermediateDevice[]>([]);
  const [virtualFeedAttached, setVirtualFeedAttached] = useState(false);
  const [showWhatIf, setShowWhatIf] = useState(false);
  const [newDevName, setNewDevName] = useState('whatif-gpu-node-1');
  const [newDevWatts, setNewDevWatts] = useState(3600);
  const [newDevU, setNewDevU] = useState(20);
  const [newDevDual, setNewDevDual] = useState(true);

  const [previewBalance, setPreviewBalance] = useState(false);
  const [balanceResult, setBalanceResult] = useState<IntermediateBalanceResult | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const loadData = useCallback(
    async (planned: boolean, signal?: AbortSignal) => {
      if (!apiUrl) {
        setError('Missing data-api-url attribute on #wyesim-root.');
        setLoading(false);
        return;
      }
      setLoading(true);
      setError(null);
      try {
        const data = await fetchRackTopology(apiUrl, planned, signal, undefined, netboxBranch);
        if (isRollupResponse(data)) {
          setRollup(data);
          setBaseTopology(null);
        } else {
          setRollup(null);
          setBaseTopology(data);
          setAmbientTempC(data.ambient_temp_c);
          setCableDerating(data.cable_derating_factor);
          setComplianceProfile(data.compliance_profile);
        }
        setBalanceResult(null);
        setPreviewBalance(false);
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [apiUrl, netboxBranch]
  );

  const handleLoadMoreRacks = useCallback(async () => {
    if (!rollup || !rollup.has_more || rollup.next_cursor == null || loadingMore) return;
    setLoadingMore(true);
    try {
      const next = await fetchRackTopology(
        apiUrl,
        includePlanned,
        undefined,
        rollup.next_cursor,
        netboxBranch
      );
      if (isRollupResponse(next)) {
        setRollup((prev) => {
          if (!prev) return next;
          const existingIds = new Set(prev.racks.map((r) => String(r.source.rack_id ?? r.source.rack_name)));
          const added = next.racks.filter((r) => !existingIds.has(String(r.source.rack_id ?? r.source.rack_name)));
          return {
            ...next,
            racks: [...prev.racks, ...added],
          };
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingMore(false);
    }
  }, [apiUrl, includePlanned, loadingMore, netboxBranch, rollup]);

  useEffect(() => {
    const ctrl = new AbortController();
    void loadData(includePlanned, ctrl.signal);
    return () => ctrl.abort();
  }, [includePlanned, loadData]);

  const effectiveTopology = useMemo<IntermediateTopology | null>(() => {
    if (!baseTopology) return null;
    const cloned: IntermediateTopology = JSON.parse(JSON.stringify(baseTopology));
    cloned.compliance_profile = complianceProfile;
    cloned.ambient_temp_c = ambientTempC;
    cloned.cable_derating_factor = cableDerating;

    if (topologyOverride !== 'auto') {
      cloned.feeds = cloned.feeds.map((f) =>
        f.supply === 'AC' ? { ...f, topology: topologyOverride, topology_source: 'override' } : f
      );
    }

    if (virtualFeedAttached) {
      const hasVirtual = cloned.feeds.some((f) => f.id === 'virtual-feed-sandbox');
      if (!hasVirtual) {
        cloned.feeds.push({
          id: 'virtual-feed-sandbox',
          name: 'Virtual Sandbox Feed (60A 415V Wye)',
          supply: 'AC',
          topology: topologyOverride === 'auto' ? '3P_WYE' : topologyOverride,
          topology_source: 'override',
          voltage_v: 415,
          amperage_a: 60,
          neutral_rating_a: 60,
          max_utilization_pct: 80,
          feed_group: 'V',
          status: 'planned',
        });
      }
      cloned.pdus = cloned.pdus.map((p) =>
        !p.upstream_id ? { ...p, upstream_type: 'feed', upstream_id: 'virtual-feed-sandbox' } : p
      );
    }

    if (whatIfDevices.length > 0) {
      cloned.devices = [...cloned.devices, ...whatIfDevices];
    }
    return cloned;
  }, [baseTopology, complianceProfile, ambientTempC, cableDerating, topologyOverride, whatIfDevices, virtualFeedAttached]);

  const validation = useMemo(() => {
    if (!effectiveTopology) return null;
    return evaluatePreChangeValidation(effectiveTopology, {
      complianceProfile,
      ambientTempC,
      cableDeratingFactor: cableDerating,
      thirdHarmonicOverride: thdPct / 100,
      includePlanned,
      failedBreakerKeys: failedBreakers,
    });
  }, [effectiveTopology, complianceProfile, ambientTempC, cableDerating, thdPct, includePlanned, failedBreakers]);

  const displayTopology = previewBalance && balanceResult ? balanceResult.balancedTopology : effectiveTopology;

  const activeEval = useMemo<IntermediateEvaluation | null>(() => {
    if (!displayTopology || !validation) return null;
    if (failedFeeds.length > 0) {
      return evaluateIntermediateTopology(displayTopology, {
        complianceProfile,
        ambientTempC,
        cableDeratingFactor: cableDerating,
        thirdHarmonicOverride: thdPct / 100,
        includePlanned,
        failedFeedIds: failedFeeds,
        failedBreakerKeys: failedBreakers,
      });
    }
    const val = previewBalance && balanceResult ? balanceResult.afterValidation : validation;
    if (selectedScenario === 'STEADY_STATE') return val.steadyState;
    if (selectedScenario === 'WORST') {
      return val.worstScenarioKey === 'STEADY_STATE'
        ? val.steadyState
        : val.n1Scenarios[val.worstScenarioKey] ?? val.steadyState;
    }
    return val.n1Scenarios[selectedScenario] ?? val.steadyState;
  }, [
    displayTopology,
    validation,
    previewBalance,
    balanceResult,
    selectedScenario,
    failedFeeds,
    failedBreakers,
    complianceProfile,
    ambientTempC,
    cableDerating,
    thdPct,
    includePlanned,
  ]);

  const handleRunBalance = () => {
    if (!effectiveTopology) return;
    const res = autoBalanceIntermediateTopology(effectiveTopology, {
      complianceProfile,
      ambientTempC,
      cableDeratingFactor: cableDerating,
      thirdHarmonicOverride: thdPct / 100,
      includePlanned,
    });
    setBalanceResult(res);
    setPreviewBalance(true);
  };

  const handleAddWhatIf = () => {
    if (!effectiveTopology || effectiveTopology.pdus.length === 0) return;
    const pduA = effectiveTopology.pdus[0];
    const pduB = effectiveTopology.pdus[1] ?? pduA;
    const pick = (pdu: typeof pduA) => {
      const out = pdu.outlets[0];
      const br = pdu.breakers[0];
      return {
        pdu_id: pdu.id,
        outlet_name: out?.name ?? null,
        leg: out?.leg ?? br?.leg ?? ('L1' as const),
        breaker_id: out?.breaker_id ?? br?.id ?? null,
      };
    };
    const psus = newDevDual
      ? [
          { port_id: 'WI-PS1', ...pick(pduA), draw_w: newDevWatts / 2, power_factor: 0.95, third_harmonic_ratio: thdPct / 100, draw_source: 'virtual' as const },
          { port_id: 'WI-PS2', ...pick(pduB), draw_w: newDevWatts / 2, power_factor: 0.95, third_harmonic_ratio: thdPct / 100, draw_source: 'virtual' as const },
        ]
      : [
          { port_id: 'WI-PS1', ...pick(pduA), draw_w: newDevWatts, power_factor: 0.95, third_harmonic_ratio: thdPct / 100, draw_source: 'virtual' as const },
        ];

    setWhatIfDevices((prev) => [
      ...prev,
      {
        id: `whatif-${Date.now()}`,
        name: newDevName.trim() || `whatif-srv-${prev.length + 1}`,
        status: 'planned',
        u_position: Math.max(1, Math.min(42, Math.round(newDevU))),
        u_height: 2,
        failover_behavior: 'seamless',
        min_psus_required: 1,
        failover_load_factor: 1.0,
        plug_type: null,
        psus,
      },
    ]);
    setBalanceResult(null);
    setPreviewBalance(false);
  };

  const handleToggleBreaker = (key: string) => {
    setFailedBreakers((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleToggleFeed = (id: string) => {
    setFailedFeeds((prev) =>
      prev.includes(id) ? prev.filter((k) => k !== id) : [...prev, id]
    );
  };

  const handleExportCsv = () => {
    const moves = balanceResult?.moves ?? [];
    triggerDownload(
      `wyesim-rack-${rackId || 'export'}-diff-plan.csv`,
      buildTechnicianCsvDiffPlan(moves),
      'text/csv;charset=utf-8'
    );
  };

  const handleExportJson = () => {
    if (!effectiveTopology || !validation) return;
    const log = buildJsonAuditLog(effectiveTopology, validation, balanceResult?.moves ?? []);
    triggerDownload(
      `wyesim-rack-${rackId || 'export'}-audit.json`,
      JSON.stringify(log, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleExportPdf = () => {
    if (!effectiveTopology || !validation) return;
    const targetTopo = previewBalance && balanceResult ? balanceResult.balancedTopology : effectiveTopology;
    const targetVal = previewBalance && balanceResult ? balanceResult.afterValidation : validation;
    const pdfBytes = buildChangeTicketPdfBytes(targetTopo, targetVal, balanceResult?.moves ?? []);
    triggerDownload(
      `wyesim-rack-${rackId || effectiveTopology.source.rack_name}-change-ticket.pdf`,
      pdfBytes,
      'application/pdf'
    );
  };

  if (loading) {
    return <div className="ws-card"><div className="ws-card-body">Loading power topology…</div></div>;
  }

  if (error) {
    return (
      <div className="ws-error">
        <strong>wyesim Power Failover error:</strong> {error}
      </div>
    );
  }

  if (rollup && !baseTopology) {
    const summary = buildRollupSummary(rollup.racks, { complianceProfile, ambientTempC, cableDeratingFactor: cableDerating, includePlanned });
    const badgeClassFor = (v: string) =>
      v === 'PASS' ? 'ws-badge ws-badge-pass' : v === 'WARNING' ? 'ws-badge ws-badge-warning' : 'ws-badge ws-badge-fail';
    const rollupBanner =
      summary.overallVerdict === 'PASS'
        ? 'ws-banner ws-banner-pass'
        : summary.overallVerdict === 'WARNING'
        ? 'ws-banner ws-banner-warning'
        : 'ws-banner ws-banner-fail';
    return (
      <div className="ws-shell">
        <div className={rollupBanner} role="status" aria-live="polite">
          <div>
            <span className={badgeClassFor(summary.overallVerdict)}>{summary.overallVerdict}</span>{' '}
            <strong>
              {rollup.scope === 'power_panel' ? 'PowerPanel' : 'Site'} Roll-Up: {rollup.scope_name} (
              {rollup.total_racks && rollup.total_racks > rollup.racks.length
                ? `showing ${rollup.racks.length} of ${rollup.total_racks} racks`
                : `${summary.rackCount} rack(s)`}
              )
            </strong>
            <div className="ws-muted">
              PASS: {summary.passCount} · WARNING: {summary.warningCount} · FAIL: {summary.failCount}
            </div>
          </div>
          <div className="ws-kpis">
            <div className="ws-kpi-item">
              <span className="ws-kpi-label">Total Active</span>
              <span className="ws-kpi-val">{summary.totalActiveKw.toFixed(2)} kW</span>
            </div>
            <div className="ws-kpi-item">
              <span className="ws-kpi-label">Total Apparent</span>
              <span className="ws-kpi-val">{summary.totalApparentKva.toFixed(2)} kVA</span>
            </div>
          </div>
        </div>

        <div className="ws-card">
          <div className="ws-card-header">
            <span>Rack Validation Roll-Up</span>
            <label htmlFor="ws-rollup-planned">
              <input
                id="ws-rollup-planned"
                type="checkbox"
                checked={includePlanned}
                onChange={(e) => setIncludePlanned(e.target.checked)}
              />{' '}
              Include Planned
            </label>
          </div>
          <div className="ws-card-body">
            <table className="ws-table">
              <thead>
                <tr>
                  <th>Rack</th>
                  <th>Verdict</th>
                  <th>Active kW</th>
                  <th>Apparent kVA</th>
                  <th>Trips</th>
                  <th>Shutdowns</th>
                  <th>SPOFs</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rollup.racks.map((rTopo, idx) => {
                  const row = summary.racks[idx];
                  return (
                    <tr key={row.rackId}>
                      <td>{row.rackName}</td>
                      <td><span className={badgeClassFor(row.verdict)}>{row.verdict}</span></td>
                      <td>{row.activeKw.toFixed(2)}</td>
                      <td>{row.apparentKva.toFixed(2)}</td>
                      <td>{row.trippedBreakers}</td>
                      <td>{row.hardShutdowns}</td>
                      <td>{row.spofCount}</td>
                      <td>
                        <button
                          type="button"
                          className="ws-btn"
                          onClick={() => {
                            setBaseTopology(rTopo);
                            setAmbientTempC(rTopo.ambient_temp_c);
                            setCableDerating(rTopo.cable_derating_factor);
                            setComplianceProfile(rTopo.compliance_profile);
                            setBalanceResult(null);
                            setPreviewBalance(false);
                          }}
                        >
                          Inspect Rack
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {summary.racks.length === 0 && (
                  <tr><td colSpan={8} className="ws-muted">No accessible racks associated with this {rollup.scope}.</td></tr>
                )}
              </tbody>
            </table>
            {rollup.has_more && rollup.next_cursor != null && (
              <div className="ws-actions ws-mt-12">
                <button
                  type="button"
                  className="ws-btn"
                  disabled={loadingMore}
                  onClick={() => void handleLoadMoreRacks()}
                >
                  {loadingMore ? 'Loading…' : 'Load More Racks'}
                </button>
              </div>
            )}
          </div>
        </div>
        <div className="ws-disclaimer">
          <strong>Engineering Disclaimer:</strong> {PE_ENGINEERING_DISCLAIMER}
        </div>
      </div>
    );
  }

  if (!baseTopology || !effectiveTopology || !validation || !activeEval) {
    return (
      <div className="ws-error">
        <strong>wyesim Power Failover error:</strong> Unable to evaluate rack topology.
      </div>
    );
  }

  const shownValidation = previewBalance && balanceResult ? balanceResult.afterValidation : validation;
  const verdictBadgeClass =
    shownValidation.overallVerdict === 'PASS'
      ? 'ws-badge ws-badge-pass'
      : shownValidation.overallVerdict === 'WARNING'
      ? 'ws-badge ws-badge-warning'
      : 'ws-badge ws-badge-fail';
  const bannerClass =
    shownValidation.overallVerdict === 'PASS'
      ? 'ws-banner ws-banner-pass'
      : shownValidation.overallVerdict === 'WARNING'
      ? 'ws-banner ws-banner-warning'
      : 'ws-banner ws-banner-fail';

  const orphanedPdus = baseTopology.pdus.filter((p) => !p.upstream_id);

  return (
    <div className="ws-shell">
      <div className={bannerClass} role="status" aria-live="polite">
        <div>
          <span className={verdictBadgeClass}>{shownValidation.overallVerdict}</span>{' '}
          <strong>{shownValidation.headline}</strong>
          {previewBalance && balanceResult && (
            <div className="ws-muted">
              Previewing Auto-Balance ({balanceResult.moves.length} move(s), {balanceResult.solveTimeMs.toFixed(1)} ms) — read-only, no NetBox changes made.
            </div>
          )}
        </div>
        <div className="ws-kpis">
          <div className="ws-kpi-item">
            <span className="ws-kpi-label">Active Power</span>
            <span className="ws-kpi-val">{activeEval.totalActiveKw.toFixed(2)} kW</span>
          </div>
          <div className="ws-kpi-item">
            <span className="ws-kpi-label">Apparent Power</span>
            <span className="ws-kpi-val">{activeEval.totalApparentKva.toFixed(2)} kVA</span>
          </div>
          <div className="ws-kpi-item">
            <span className="ws-kpi-label">Trips / Shutdowns</span>
            <span className="ws-kpi-val">
              {activeEval.trippedBreakerCount} / {activeEval.hardShutdownCount}
            </span>
          </div>
        </div>
      </div>

      <div className="ws-card">
        <div className="ws-card-header">
          <span>
            {rollup && (
              <button
                type="button"
                className="ws-btn"
                onClick={() => {
                  setBaseTopology(null);
                  setBalanceResult(null);
                  setPreviewBalance(false);
                }}
              >
                ← Back to Roll-Up
              </button>
            )}{' '}
            Pre-Change Validation Controls — {baseTopology.source.rack_name}
          </span>
          <div className="ws-actions">
            <button type="button" className="ws-btn ws-btn-primary" onClick={handleRunBalance}>
              Auto-Balance Preview
            </button>
            {balanceResult && (
              <button
                type="button"
                className={previewBalance ? 'ws-btn ws-active' : 'ws-btn'}
                aria-pressed={previewBalance}
                onClick={() => setPreviewBalance((p) => !p)}
              >
                {previewBalance ? 'Show Original' : 'Show Balanced'}
              </button>
            )}
            <button
              type="button"
              className={showWhatIf ? 'ws-btn ws-active' : 'ws-btn'}
              aria-pressed={showWhatIf}
              onClick={() => setShowWhatIf((v) => !v)}
            >
              {showWhatIf ? 'Hide What-If' : 'What-If: Add Server'}
            </button>
            <button type="button" className="ws-btn" onClick={handleExportCsv}>
              Export CSV Diff
            </button>
            <button type="button" className="ws-btn" onClick={handleExportJson}>
              Export JSON Audit
            </button>
            <button type="button" className="ws-btn" onClick={handleExportPdf}>
              Export PDF Ticket
            </button>
          </div>
        </div>
        <div className="ws-card-body">
          <div className="ws-controls">
            <div className="ws-field">
              <label htmlFor="ws-profile">Compliance Profile</label>
              <select
                id="ws-profile"
                className="ws-select"
                value={complianceProfile}
                onChange={(e) => setComplianceProfile(e.target.value as ComplianceProfile)}
              >
                <option value="NEC_80">NEC 80% Continuous (US)</option>
                <option value="IEC_100">IEC 60364 100% (Intl)</option>
                <option value="BS7671">BS 7671 100% (UK)</option>
                <option value="IS732">IS 732 + Harmonic Neutral (IN)</option>
              </select>
            </div>
            <div className="ws-field">
              <label htmlFor="ws-scenario">Failover Scenario</label>
              <select
                id="ws-scenario"
                className="ws-select"
                value={selectedScenario}
                onChange={(e) => {
                  setFailedFeeds([]);
                  setSelectedScenario(e.target.value);
                }}
              >
                <option value="WORST">Worst-Case ({shownValidation.worstScenarioKey})</option>
                <option value="STEADY_STATE">Steady-State (All Feeds Online)</option>
                {Object.keys(shownValidation.n1Scenarios).map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="ws-field">
              <label htmlFor="ws-topo">Topology Override</label>
              <select
                id="ws-topo"
                className="ws-select"
                value={topologyOverride}
                onChange={(e) => setTopologyOverride(e.target.value as FeedTopoChoice)}
              >
                <option value="auto">Auto (From NetBox)</option>
                <option value="3P_WYE">Force 3-Phase Wye</option>
                <option value="3P_DELTA">Force 3-Phase Delta</option>
                <option value="1P_AC">Force Single-Phase AC</option>
              </select>
            </div>
            <div className="ws-field">
              <label htmlFor="ws-thd">SMPS 3rd Harmonic THD: {thdPct}%</label>
              <input
                id="ws-thd"
                type="range"
                min={0}
                max={40}
                value={thdPct}
                onChange={(e) => setThdPct(Number(e.target.value))}
              />
            </div>
            <div className="ws-field">
              <label htmlFor="ws-temp">Ambient Temp: {ambientTempC}°C</label>
              <input
                id="ws-temp"
                type="range"
                min={20}
                max={60}
                value={ambientTempC}
                onChange={(e) => setAmbientTempC(Number(e.target.value))}
              />
            </div>
            {complianceProfile !== 'NEC_80' && (
              <div className="ws-field">
                <label htmlFor="ws-cable">Cable Derating: {cableDerating.toFixed(2)}</label>
                <input
                  id="ws-cable"
                  type="range"
                  min={0.5}
                  max={1.0}
                  step={0.05}
                  value={cableDerating}
                  onChange={(e) => setCableDerating(Number(e.target.value))}
                />
              </div>
            )}
            <div className="ws-field">
              <label htmlFor="ws-planned">
                <input
                  id="ws-planned"
                  type="checkbox"
                  checked={includePlanned}
                  onChange={(e) => setIncludePlanned(e.target.checked)}
                />{' '}
                Include Planned Devices
              </label>
              {(failedBreakers.length > 0 || failedFeeds.length > 0 || whatIfDevices.length > 0 || virtualFeedAttached) && (
                <button
                  type="button"
                  className="ws-btn"
                  onClick={() => {
                    setFailedBreakers([]);
                    setFailedFeeds([]);
                    setWhatIfDevices([]);
                    setVirtualFeedAttached(false);
                    setPreviewBalance(false);
                    setBalanceResult(null);
                  }}
                >
                  Reset Sandbox
                </button>
              )}
            </div>
          </div>

          {showWhatIf && (
            <div className="ws-drawer">
              <div className="ws-controls">
                <div className="ws-field">
                  <label htmlFor="wi-name">Server Name</label>
                  <input
                    id="wi-name"
                    className="ws-input"
                    value={newDevName}
                    onChange={(e) => setNewDevName(e.target.value)}
                  />
                </div>
                <div className="ws-field">
                  <label htmlFor="wi-watts">Total Draw (W)</label>
                  <input
                    id="wi-watts"
                    className="ws-input"
                    type="number"
                    min={50}
                    max={60000}
                    value={newDevWatts}
                    onChange={(e) => setNewDevWatts(Number(e.target.value))}
                  />
                </div>
                <div className="ws-field">
                  <label htmlFor="wi-u">U Position</label>
                  <input
                    id="wi-u"
                    className="ws-input"
                    type="number"
                    min={1}
                    max={42}
                    value={newDevU}
                    onChange={(e) => setNewDevU(Number(e.target.value))}
                  />
                </div>
                <div className="ws-field">
                  <label htmlFor="wi-dual">
                    <input
                      id="wi-dual"
                      type="checkbox"
                      checked={newDevDual}
                      onChange={(e) => setNewDevDual(e.target.checked)}
                    />{' '}
                    Dual-Corded (A/B)
                  </label>
                  <button type="button" className="ws-btn ws-btn-primary" onClick={handleAddWhatIf}>
                    Add to Sandbox
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      <div className="ws-grid">
        <div className="ws-pdu-list">
          <div className="ws-card">
            <div className="ws-card-header">
              <span>Upstream Feeds &amp; PDUs ({selectedScenario})</span>
              <span className="ws-muted">Click feed/breaker pill to inject fault</span>
            </div>
            <div className="ws-card-body ws-pdu-list">
              {activeEval.feeds.map((feed) => {
                const nodeKey = `feed:${feed.id}`;
                const isSelected = selectedNodeId === nodeKey;
                return (
                <div
                  key={feed.id}
                  className={isSelected ? 'ws-pdu-box ws-active' : 'ws-pdu-box'}
                  aria-selected={isSelected}
                  onClick={() => setSelectedNodeId((prev) => (prev === nodeKey ? null : nodeKey))}
                >
                  <div className="ws-pdu-title">
                    <span>
                      {feed.name} ({feed.topology}, {feed.voltageV}V {feed.ratedAmps}A)
                    </span>
                    <button
                      type="button"
                      className={feed.online ? 'ws-btn' : 'ws-btn ws-btn-danger'}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleFeed(feed.id);
                      }}
                    >
                      {feed.online ? 'Online' : 'Offline'}
                    </button>
                  </div>
                  <div className="ws-phase-row">
                    <span>L1</span>
                    <SvgLoadBar amps={feed.phaseAmps.L1} limitAmps={feed.effectiveLimitAmps} ratedAmps={feed.ratedAmps} color="var(--ws-l1)" />
                    <span>{feed.phaseAmps.L1.toFixed(1)}A / {feed.effectiveLimitAmps.toFixed(1)}A</span>
                  </div>
                  {feed.topology !== '1P_AC' && feed.topology !== 'DC' && (
                    <>
                      <div className="ws-phase-row">
                        <span>L2</span>
                        <SvgLoadBar amps={feed.phaseAmps.L2} limitAmps={feed.effectiveLimitAmps} ratedAmps={feed.ratedAmps} color="var(--ws-l2)" />
                        <span>{feed.phaseAmps.L2.toFixed(1)}A / {feed.effectiveLimitAmps.toFixed(1)}A</span>
                      </div>
                      <div className="ws-phase-row">
                        <span>L3</span>
                        <SvgLoadBar amps={feed.phaseAmps.L3} limitAmps={feed.effectiveLimitAmps} ratedAmps={feed.ratedAmps} color="var(--ws-l3)" />
                        <span>{feed.phaseAmps.L3.toFixed(1)}A / {feed.effectiveLimitAmps.toFixed(1)}A</span>
                      </div>
                    </>
                  )}
                  {feed.topology === '3P_WYE' && (
                    <div className="ws-phase-row">
                      <span>Neutral</span>
                      <SvgLoadBar amps={feed.neutralAmps} limitAmps={feed.effectiveLimitAmps} ratedAmps={feed.ratedAmps} color="var(--ws-neutral)" />
                      <span>{feed.neutralAmps.toFixed(1)}A ({feed.unbalancePct.toFixed(1)}% unb)</span>
                    </div>
                  )}
                </div>
                );
              })}

              {activeEval.pdus.map((pdu) => {
                const nodeKey = `pdu:${pdu.id}`;
                const isSelected = selectedNodeId === nodeKey;
                return (
                <div
                  key={pdu.id}
                  className={isSelected ? 'ws-pdu-box ws-active' : 'ws-pdu-box'}
                  aria-selected={isSelected}
                  onClick={() => setSelectedNodeId((prev) => (prev === nodeKey ? null : nodeKey))}
                >
                  <div className="ws-pdu-title">
                    <span>
                      {pdu.name} {pdu.depth > 0 ? `(Cascaded depth ${pdu.depth})` : ''}
                    </span>
                    <span className="ws-muted ws-pdu-metrics">
                      {(pdu.activeWatts / 1000).toFixed(2)} kW / {pdu.apparentKva.toFixed(2)} kVA
                    </span>
                  </div>
                  <div className="ws-phase-row">
                    <span>L1</span>
                    <SvgLoadBar amps={pdu.phaseAmps.L1} limitAmps={pdu.effectiveMainLimitAmps} ratedAmps={pdu.ratedAmps} color="var(--ws-l1)" />
                    <span>{pdu.phaseAmps.L1.toFixed(1)}A</span>
                  </div>
                  {pdu.topology !== '1P_AC' && pdu.topology !== 'DC' && (
                    <>
                      <div className="ws-phase-row">
                        <span>L2</span>
                        <SvgLoadBar amps={pdu.phaseAmps.L2} limitAmps={pdu.effectiveMainLimitAmps} ratedAmps={pdu.ratedAmps} color="var(--ws-l2)" />
                        <span>{pdu.phaseAmps.L2.toFixed(1)}A</span>
                      </div>
                      <div className="ws-phase-row">
                        <span>L3</span>
                        <SvgLoadBar amps={pdu.phaseAmps.L3} limitAmps={pdu.effectiveMainLimitAmps} ratedAmps={pdu.ratedAmps} color="var(--ws-l3)" />
                        <span>{pdu.phaseAmps.L3.toFixed(1)}A</span>
                      </div>
                    </>
                  )}
                  {pdu.topology === '3P_WYE' && (
                    <div className="ws-phase-row">
                      <span>Neutral</span>
                      <SvgLoadBar amps={pdu.neutralAmps} limitAmps={pdu.effectiveMainLimitAmps} ratedAmps={pdu.ratedAmps} color="var(--ws-neutral)" />
                      <span>{pdu.neutralAmps.toFixed(1)}A ({pdu.neutralPct.toFixed(0)}%)</span>
                    </div>
                  )}
                  <div className="ws-breakers">
                    {pdu.breakers.map((b) => {
                      const key = `${pdu.id}:${b.id}`;
                      const isForcedFault = failedBreakers.includes(key);
                      const pillClass = [
                        'ws-breaker-pill',
                        isForcedFault ? 'ws-active' : '',
                        b.tripped ? 'ws-breaker-pill-trip' : '',
                      ]
                        .filter(Boolean)
                        .join(' ');
                      return (
                        <button
                          key={key}
                          type="button"
                          className={pillClass}
                          aria-pressed={isForcedFault}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleBreaker(key);
                          }}
                        >
                          {b.id} ({b.leg}): {b.amps.toFixed(1)}/{b.effectiveLimitAmps.toFixed(1)}A
                          {b.tripped ? ' TRIP' : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </div>
          </div>

          {balanceResult && balanceResult.moves.length > 0 && (
            <div className="ws-card">
              <div className="ws-card-header">
                <span>Proposed Patching Diff ({balanceResult.moves.length} moves)</span>
              </div>
              <div className="ws-card-body">
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Device</th>
                      <th>PSU</th>
                      <th>From</th>
                      <th>To</th>
                      <th>Amps</th>
                    </tr>
                  </thead>
                  <tbody>
                    {balanceResult.moves.map((m, idx) => (
                      <tr key={`${m.device}-${m.psu_port}-${idx}`}>
                        <td>{m.device}</td>
                        <td>{m.psu_port}</td>
                        <td>{m.current_pdu} / {m.current_outlet} ({m.current_leg})</td>
                        <td>{m.target_pdu} / {m.target_outlet} ({m.target_leg})</td>
                        <td>{m.delta_amps.toFixed(2)}A</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="ws-pdu-list">
          <div className="ws-card">
            <div className="ws-card-header">
              <span>42U Elevation &amp; 0U PDU Heatmap</span>
            </div>
            <div className="ws-card-body">
              <RackElevationHeatmap topology={displayTopology!} evaluation={activeEval} />
            </div>
          </div>

          {(baseTopology.unmodeled_nodes.length > 0 || orphanedPdus.length > 0) && (
            <div className="ws-card">
              <div className="ws-card-header">
                <span>Unmodeled Nodes ({baseTopology.unmodeled_nodes.length})</span>
                {orphanedPdus.length > 0 && !virtualFeedAttached && (
                  <button
                    type="button"
                    className="ws-btn"
                    onClick={() => setVirtualFeedAttached(true)}
                  >
                    Attach Virtual Feed
                  </button>
                )}
              </div>
              <div className="ws-card-body">
                <ul className="ws-list">
                  {baseTopology.unmodeled_nodes.map((n) => (
                    <li key={n.id}>
                      <strong>{n.name}</strong> ({n.kind}): {n.reason}
                      {n.remediation_hint ? ` — ${n.remediation_hint}` : ''}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}

          {(activeEval.warnings.length > 0 || activeEval.advisories.length > 0) && (
            <div className="ws-card">
              <div className="ws-card-header">
                <span>Warnings &amp; Engineering Advisories</span>
              </div>
              <div className="ws-card-body">
                <ul className="ws-list">
                  {activeEval.warnings.map((w, i) => (
                    <li key={`w-${w.code}-${i}`}>
                      <strong>[{w.code}]</strong> {w.message}
                    </li>
                  ))}
                  {activeEval.advisories.map((a, i) => (
                    <li key={`a-${a.code}-${i}`}>
                      <strong>[{a.code}]</strong> {a.message}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
        </div>
      </div>

      {(baseTopology.telemetry?.length ?? 0) > 0 && (() => {
        const drift = evaluateTelemetryDrift(effectiveTopology, shownValidation.steadyState);
        if (drift.reports.length === 0) return null;
        return (
          <div className="ws-card">
            <div className="ws-card-header">
              <span>Live Telemetry Drift &amp; Stranded Power (Diode / Assurance)</span>
              <span className="ws-muted ws-pdu-metrics">
                Ghost: {drift.ghostLoadCount} · Leg Drift: {drift.phaseLegDriftCount} · Stranded: {drift.totalStrandedRecoverableKw.toFixed(2)} kW
              </span>
            </div>
            <div className="ws-card-body">
              <table className="ws-table">
                <thead>
                  <tr>
                    <th>PDU</th>
                    <th>Source</th>
                    <th>Modeled W</th>
                    <th>Measured W</th>
                    <th>Delta W</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {drift.reports.map((r) => (
                    <tr key={r.pduId}>
                      <td>{r.pduName}</td>
                      <td>{r.source}</td>
                      <td>{r.modeledWatts.toFixed(0)}</td>
                      <td>{r.measuredWatts.toFixed(0)}</td>
                      <td>{r.deltaWatts >= 0 ? '+' : ''}{r.deltaWatts.toFixed(0)}</td>
                      <td>
                        {r.ghostLoadDetected ? (
                          <span className="ws-badge ws-badge-fail">
                            {r.ghostLoadBreachesHeadroom ? 'GHOST OVERLOAD' : 'GHOST LOAD'}
                          </span>
                        ) : r.phaseLegDriftDetected ? (
                          <span className="ws-badge ws-badge-warning">LEG DRIFT</span>
                        ) : r.strandedPowerDetected ? (
                          <span className="ws-badge ws-badge-warning">
                            STRANDED {r.strandedRecoverableKw.toFixed(2)} kW
                          </span>
                        ) : (
                          <span className="ws-badge ws-badge-pass">RECONCILED</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {((baseTopology.orv3_busbars?.length ?? 0) > 0 || (baseTopology.cooling_cdus?.length ?? 0) > 0) && (() => {
        const failedGroupSet = new Set(
          activeEval.feeds.filter((f) => !f.online).map((f) => f.feedGroup.toUpperCase())
        );
        const bars = evaluateOrv3Busbars(effectiveTopology, failedGroupSet, complianceProfile);
        const cdus = evaluateCoolingCdus(
          effectiveTopology,
          activeEval.totalActiveKw + bars.reduce((s, b) => s + b.totalItLoadKw, 0),
          failedGroupSet
        );
        return (
          <div className="ws-card">
            <div className="ws-card-header">
              <span>OCP ORv3 48V DC Busbars &amp; Liquid-Cooling CDUs</span>
            </div>
            <div className="ws-card-body">
              {bars.length > 0 && (
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>Busbar</th>
                      <th>DC Load</th>
                      <th>Shelves Online</th>
                      <th>AC Input</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {bars.map((b) => (
                      <tr key={b.id}>
                        <td>{b.name}</td>
                        <td>{b.busbarCurrentAmps.toFixed(1)}A / {b.ratedAmps}A ({b.nominalVoltageV}V)</td>
                        <td>{b.onlineShelfCount}/{b.totalShelfCount} ({b.onlineShelfCapacityKw.toFixed(1)} kW)</td>
                        <td>{b.totalAcInputKw.toFixed(2)} kW</td>
                        <td>
                          <span className={b.redundancyStatus === 'OK' && !b.overloaded ? 'ws-badge ws-badge-pass' : b.redundancyStatus === 'DEGRADED' && !b.overloaded ? 'ws-badge ws-badge-warning' : 'ws-badge ws-badge-fail'}>
                            {b.overloaded ? 'OVERLOAD' : b.redundancyStatus}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {cdus.length > 0 && (
                <table className="ws-table">
                  <thead>
                    <tr>
                      <th>CDU</th>
                      <th>Thermal Load</th>
                      <th>Redundancy</th>
                      <th>Ride-Through</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {cdus.map((c) => (
                      <tr key={c.id}>
                        <td>{c.name}</td>
                        <td>{c.servedRackLoadKw.toFixed(2)} / {c.ratedCoolingKw.toFixed(2)} kW</td>
                        <td>{c.dualFed ? 'Dual-Fed' : c.upsBacked ? 'UPS-Backed' : 'Single-Fed'}</td>
                        <td>{c.thermalRideThroughSec}s</td>
                        <td>
                          <span className={c.capacityExceeded ? 'ws-badge ws-badge-fail' : c.rideThroughRisk ? 'ws-badge ws-badge-warning' : 'ws-badge ws-badge-pass'}>
                            {c.capacityExceeded ? 'OVER CAPACITY' : c.rideThroughRisk ? 'RIDE-THROUGH RISK' : 'OK'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        );
      })()}

      <div className="ws-disclaimer">
        <strong>Engineering Disclaimer:</strong> {PE_ENGINEERING_DISCLAIMER}
      </div>
    </div>
  );
}
