import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  FileJson,
  Printer,
  X,
} from 'lucide-react';
import { useRackStore } from '../store/useRackStore';
import { evaluateRack, getDeviceSpec } from '../engine/powerEngine';
import { exportToNetboxYaml } from '../engine/netboxBridge';
import { buildDiagnosticZipBytes } from '../utils/diagnosticZip';
import { formatDeviceStatusShort } from '../utils/statusCopy';
import { getLineToNeutralVoltage } from '../types/power';
import { DiagnosticZipIcon, NetboxRackIcon } from './icons/TechnicalIcons';

function triggerDownload(filename: string, content: BlobPart, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function CommissioningSheetModal() {
  const open = useRackStore((s) => s.commissioningSheetOpen);
  const setOpen = useRackStore((s) => s.setCommissioningSheetOpen);
  const config = useRackStore((s) => s.config);
  const devices = useRackStore((s) => s.devices);
  const evaluation = useRackStore((s) => s.evaluation);

  const [copiedNetbox, setCopiedNetbox] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, setOpen]);

  if (!open) return null;

  const is3Feed = config.topologyMode === '3-feed-N+1';

  const evalNormal = evaluateRack(devices, {
    ...config,
    feedAOnline: true,
    feedBOnline: true,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const evalLossA = evaluateRack(devices, {
    ...config,
    feedAOnline: false,
    feedBOnline: true,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const evalLossB = evaluateRack(devices, {
    ...config,
    feedAOnline: true,
    feedBOnline: false,
    feedCOnline: true,
    trippedBranchOverrides: [],
  });
  const evalLossC = is3Feed
    ? evaluateRack(devices, {
        ...config,
        feedAOnline: true,
        feedBOnline: true,
        feedCOnline: false,
        trippedBranchOverrides: [],
      })
    : null;

  const n1Pass =
    evalNormal.trippedBranchCount === 0 &&
    evalLossA.trippedBranchCount === 0 &&
    evalLossB.trippedBranchCount === 0 &&
    (evalLossC ? evalLossC.trippedBranchCount === 0 : true) &&
    evalLossA.hardShutdownCount === 0 &&
    evalLossB.hardShutdownCount === 0 &&
    (evalLossC ? evalLossC.hardShutdownCount === 0 : true) &&
    evalNormal.plugMismatchCount === 0 &&
    evalNormal.outletCollisionCount === 0;

  const vLN = getLineToNeutralVoltage(config.voltageStandard);
  const voltageLabel =
    config.voltageStandard === '208V-DELTA'
      ? '208V 3-Phase Delta (208V L-L, No Neutral)'
      : config.voltageStandard === '415V-NA'
      ? `415V NA (${vLN}V L-N)`
      : `400V IEC (${vLN}V L-N)`;

  const handleDownloadCsv = () => {
    const header = [
      'U_Range',
      'Label',
      'Model',
      'LoadMode',
      'Active_kW',
      'Plug',
      'FeedA_Patch',
      'FeedB_Patch',
      ...(is3Feed ? ['FeedC_Patch'] : []),
      'N1_Status',
    ];
    const rows = devices.map((d) => {
      const spec = getDeviceSpec(d.catalogId);
      const ev = evaluation.devices.find((x) => x.instanceId === d.instanceId);
      const evLossA = evalLossA.devices.find((x) => x.instanceId === d.instanceId);
      const feedAStr = d.feedA.map((c) => `${c.branchId}#${c.outletIndex + 1}`).join(';');
      const feedBStr = d.feedB.map((c) => `${c.branchId}#${c.outletIndex + 1}`).join(';');
      const feedCStr = (d.feedC ?? []).map((c) => `${c.branchId}#${c.outletIndex + 1}`).join(';');
      return [
        `U${d.uStart}-U${d.uStart + spec.uHeight - 1}`,
        `"${d.label.replace(/"/g, '""')}"`,
        `"${spec.model.replace(/"/g, '""')}"`,
        d.loadMode,
        ((ev?.activeWatts ?? 0) / 1000).toFixed(2),
        spec.plug,
        feedAStr,
        feedBStr,
        ...(is3Feed ? [feedCStr] : []),
        evLossA ? formatDeviceStatusShort(evLossA.status) : 'ENERGIZED',
      ].join(',');
    });
    triggerDownload(
      'wyesim-commissioning-sheet.csv',
      [header.join(','), ...rows].join('\n'),
      'text/csv;charset=utf-8'
    );
  };

  const handleDownloadJson = () => {
    const payload = {
      schemaVersion: '1.0',
      generatedBy: 'wyesim',
      generatedAt: new Date().toISOString(),
      n1Verified: n1Pass,
      config,
      summary: {
        activeKw: Number((evalNormal.totalActiveWatts / 1000).toFixed(2)),
        pduAPhases: evalNormal.pduA.phaseAmps,
        pduBPhases: evalNormal.pduB.phaseAmps,
        ...(evalNormal.pduC ? { pduCPhases: evalNormal.pduC.phaseAmps } : {}),
        pduANeutralAmps: Number(evalNormal.pduA.totalNeutralAmps.toFixed(2)),
        pduBNeutralAmps: Number(evalNormal.pduB.totalNeutralAmps.toFixed(2)),
        ...(evalNormal.pduC
          ? { pduCNeutralAmps: Number(evalNormal.pduC.totalNeutralAmps.toFixed(2)) }
          : {}),
        feedALossTrips: evalLossA.trippedBranchCount,
        feedBLossTrips: evalLossB.trippedBranchCount,
        ...(evalLossC ? { feedCLossTrips: evalLossC.trippedBranchCount } : {}),
      },
      devices,
    };
    triggerDownload(
      'wyesim-rack-config.json',
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleDownloadNetboxYaml = () => {
    const yaml = exportToNetboxYaml(devices, config);
    triggerDownload('wyesim-netbox-rack.yaml', yaml, 'text/yaml;charset=utf-8');
  };

  const handleCopyNetboxYaml = async () => {
    const yaml = exportToNetboxYaml(devices, config);
    try {
      await navigator.clipboard.writeText(yaml);
      setCopiedNetbox(true);
      setTimeout(() => setCopiedNetbox(false), 1800);
    } catch {
      handleDownloadNetboxYaml();
    }
  };

  const handleDownloadDiagnosticZip = () => {
    const zipBytes = buildDiagnosticZipBytes(devices, config);
    const arrayBuffer = zipBytes.buffer.slice(
      zipBytes.byteOffset,
      zipBytes.byteOffset + zipBytes.byteLength
    ) as ArrayBuffer;
    triggerDownload('wyesim-commissioning-bundle.zip', arrayBuffer, 'application/zip');
  };

  const pdusToDisplay = evalNormal.pduC
    ? [evalNormal.pduA, evalNormal.pduB, evalNormal.pduC]
    : [evalNormal.pduA, evalNormal.pduB];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="commissioning-sheet-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center sm:p-4"
      onClick={() => setOpen(false)}
    >
      <div
        data-testid="commissioning-sheet-modal"
        className="flex max-h-[92dvh] w-full max-w-4xl flex-col rounded-t-[12px] border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] overflow-hidden surface-panel sm:max-h-[88vh] sm:rounded-[12px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-5 py-3">
          <div>
            <h2 id="commissioning-sheet-title" className="text-sm font-bold tracking-tight">
              wyesim Commissioning &amp; Patching Sheet
            </h2>
            <p className="font-mono text-[10px] text-[var(--ink-muted)]">
              {voltageLabel} · {config.ambientTempC}°C Hot Aisle · Topology{' '}
              {config.topologyMode ?? '2N'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close commissioning sheet"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          <div
            className={`flex flex-wrap items-center justify-between gap-3 rounded-[8px] border px-3.5 py-2.5 ${
              n1Pass
                ? 'border-[var(--ok-border)] bg-[var(--ok-surface-bg)] text-[var(--ok-surface-ink)]'
                : 'border-[var(--fault-border)] bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)]'
            }`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[6px] font-mono text-[11px] font-bold ${
                  n1Pass
                    ? 'border border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)]'
                    : 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                }`}
              >
                {n1Pass ? '✓' : '×'}
              </span>
              <span className="font-mono text-xs font-bold">
                {n1Pass
                  ? `N-1 Failover Verified — 0 branch trips, 0 offline chassis across ${is3Feed ? 'A/B/C' : 'A/B'} loss`
                  : `Failover Action Required — Loss A: ${evalLossA.trippedBranchCount} trip(s), ${evalLossA.hardShutdownCount} offline · Loss B: ${evalLossB.trippedBranchCount} trip(s)${evalLossC ? ` · Loss C: ${evalLossC.trippedBranchCount} trip(s)` : ''}`}
              </span>
            </div>
            <span className="font-mono text-[11px] font-semibold tabular-nums">
              {(evalNormal.totalActiveWatts / 1000).toFixed(2)} kW Active
            </span>
          </div>

          <div
            className={`grid grid-cols-1 gap-3 font-mono text-xs tabular-nums ${
              pdusToDisplay.length === 3 ? 'sm:grid-cols-3' : 'sm:grid-cols-2'
            }`}
          >
            {pdusToDisplay.map((pdu) => (
              <div
                key={pdu.side}
                className="rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] p-3"
              >
                <div className="flex items-center justify-between font-bold">
                  <span>
                    PDU {pdu.side} · {pdu.spec.model}
                  </span>
                  <span>{pdu.apparentKva.toFixed(1)} kVA</span>
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-[var(--ink-muted)]">
                  <span>
                    L1 {pdu.phaseAmps.L1.toFixed(1)}A · L2 {pdu.phaseAmps.L2.toFixed(1)}A · L3{' '}
                    {pdu.phaseAmps.L3.toFixed(1)}A
                  </span>
                  <span>
                    Unbal {pdu.currentUnbalancePct.toFixed(1)}% ·{' '}
                    {pdu.isDeltaTopology
                      ? 'I_N N/A (Δ)'
                      : `I_N ${pdu.totalNeutralAmps.toFixed(1)}A`}
                  </span>
                </div>
              </div>
            ))}
          </div>

          <div className="overflow-x-auto rounded-[8px] border border-[var(--border-hairline)]">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="border-b border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] font-mono text-[10px] uppercase text-[var(--ink-muted)]">
                <tr>
                  <th className="px-3 py-2 font-semibold">U-Slot</th>
                  <th className="px-3 py-2 font-semibold">Equipment</th>
                  <th className="px-3 py-2 text-right font-semibold">Load</th>
                  <th className="px-3 py-2 font-semibold">Plug</th>
                  <th className="px-3 py-2 font-semibold">Feed A Patch</th>
                  <th className="px-3 py-2 font-semibold">Feed B Patch</th>
                  {is3Feed && <th className="px-3 py-2 font-semibold">Feed C Patch</th>}
                  <th className="px-3 py-2 text-right font-semibold">N-1 Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] font-mono text-[11px] tabular-nums">
                {[...devices]
                  .sort((a, b) => b.uStart - a.uStart)
                  .map((dev) => {
                    const spec = getDeviceSpec(dev.catalogId);
                    const ev = evalNormal.devices.find((d) => d.instanceId === dev.instanceId);
                    const evFail = evalLossA.devices.find((d) => d.instanceId === dev.instanceId);
                    const topU = dev.uStart + spec.uHeight - 1;
                    return (
                      <tr key={dev.instanceId}>
                        <td className="px-3 py-2 text-[var(--ink-muted)]">
                          U{dev.uStart}–{topU}
                        </td>
                        <td className="px-3 py-2 font-sans font-semibold text-[var(--ink-primary)]">
                          {dev.label}
                        </td>
                        <td className="px-3 py-2 text-right font-semibold">
                          {((ev?.activeWatts ?? 0) / 1000).toFixed(2)} kW
                        </td>
                        <td className="px-3 py-2">{spec.plug}</td>
                        <td className="px-3 py-2 text-[var(--ink-muted)]">
                          {dev.feedA.map((c) => `${c.branchId}#${c.outletIndex + 1}`).join(', ') || '—'}
                        </td>
                        <td className="px-3 py-2 text-[var(--ink-muted)]">
                          {dev.feedB.map((c) => `${c.branchId}#${c.outletIndex + 1}`).join(', ') || '—'}
                        </td>
                        {is3Feed && (
                          <td className="px-3 py-2 text-[var(--ink-muted)]">
                            {(dev.feedC ?? [])
                              .map((c) => `${c.branchId}#${c.outletIndex + 1}`)
                              .join(', ') || '—'}
                          </td>
                        )}
                        <td className="px-3 py-2 text-right font-semibold">
                          <span
                            className={
                              evFail?.status === 'HARD_SHUTDOWN'
                                ? 'rounded-[8px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 font-bold text-[var(--fault-badge-ink)]'
                                : evFail?.status === 'THROTTLED'
                                ? 'rounded-[8px] border border-[var(--warn-border)] px-1.5 py-0.5 font-bold text-[var(--warn-ink)]'
                                : 'text-[var(--ink-primary)]'
                            }
                          >
                            {evFail?.status === 'HARD_SHUTDOWN'
                              ? '× '
                              : evFail?.status === 'THROTTLED'
                              ? '! '
                              : '✓ '}
                            {evFail ? formatDeviceStatusShort(evFail.status) : 'ENERGIZED'}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
            <strong className="font-semibold text-[var(--ink-primary)]">
              Engineering Disclaimer:
            </strong>{' '}
            wyesim is a deterministic pre-commissioning planning simulator and does not replace a
            licensed Professional Engineer (PE) electrical design review, NEC/IEC
            authority-having-jurisdiction sign-off, or live load-bank testing.
          </p>
        </div>

        <div className="no-print flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-5 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              data-testid="btn-download-zip"
              onClick={handleDownloadDiagnosticZip}
              title="Download fflate Diagnostic ZIP bundle (CSV + JSON + NetBox YAML + N-1 Report)"
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 font-mono text-[11px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
            >
              <DiagnosticZipIcon className="h-3.5 w-3.5" />
              Diagnostic ZIP
            </button>
            <button
              type="button"
              data-testid="btn-copy-netbox-yaml"
              onClick={() => void handleCopyNetboxYaml()}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              {copiedNetbox ? (
                <Check className="h-3.5 w-3.5 text-[var(--ink-primary)]" />
              ) : (
                <NetboxRackIcon className="h-3.5 w-3.5" />
              )}
              {copiedNetbox ? 'Copied YAML' : 'NetBox YAML'}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
              CSV
            </button>
            <button
              type="button"
              onClick={handleDownloadJson}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              <FileJson className="h-3.5 w-3.5" />
              JSON
            </button>
            <button
              type="button"
              onClick={handleDownloadNetboxYaml}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 font-mono text-[11px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
            >
              <Copy className="h-3.5 w-3.5" />
              .YAML
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex min-h-[36px] cursor-pointer items-center gap-1.5 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3.5 font-mono text-[11px] font-semibold text-[var(--btn-solid-ink)] hover:bg-[var(--btn-solid-hover)]"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / PDF
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
