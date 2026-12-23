import React from 'react';
import {
  Cpu,
  GripVertical,
  HardDrive,
  Network,
} from 'lucide-react';
import { getDeviceSpec } from '../../engine/powerEngine';
import {
  DeviceEvaluation,
  RackDeviceInstance,
  RackEvaluation,
} from '../../types/power';
import { ActiveCableDrag, KeyboardPatchSource } from '../PduColumn';
import { PHASE_VISUAL } from '../../utils/phaseStyle';
import { DraggingRackItem } from './HardwareCatalogDock';

interface Cabinet42UProps {
  devices: RackDeviceInstance[];
  evaluation: RackEvaluation;
  occupiedU: Set<number>;
  devEvalById: Map<string, DeviceEvaluation>;
  selectedDeviceId: string | null;
  hoveredDeviceId: string | null;
  activeDrag: ActiveCableDrag | null;
  keyboardPatch: KeyboardPatchSource | null;
  draggingRackItem: DraggingRackItem | null;
  hoverUSlot: number | null;
  slotDropValid: boolean;
  uNumbering?: 'bottom-up' | 'top-down';
  onSetHoverUSlot: (u: number | null) => void;
  onDropOnUSlot: (u: number) => void;
  onStartMoveDevice: (instanceId: string, uHeight: number) => void;
  onEndDrag: () => void;
  onHoverDevice: (id: string | null) => void;
  onSelectDevice: (instanceId: string) => void;
  onStartCableDrag: (
    e: React.PointerEvent,
    deviceId: string,
    feed: 'A' | 'B',
    cordIndex: number
  ) => void;
  onStartKeyboardPatch: (
    deviceId: string,
    feed: 'A' | 'B',
    cordIndex: number
  ) => void;
}

export function Cabinet42U({
  devices,
  evaluation,
  occupiedU,
  devEvalById,
  selectedDeviceId,
  hoveredDeviceId,
  activeDrag,
  keyboardPatch,
  draggingRackItem,
  hoverUSlot,
  slotDropValid,
  uNumbering = 'bottom-up',
  onSetHoverUSlot,
  onDropOnUSlot,
  onStartMoveDevice,
  onEndDrag,
  onHoverDevice,
  onSelectDevice,
  onStartCableDrag,
  onStartKeyboardPatch,
}: Cabinet42UProps) {
  return (
    <section
      aria-label="42U Server Cabinet"
      data-testid="cabinet-42u"
      className="relative flex flex-col rounded-[12px] border border-[var(--border-strong)] bg-[var(--bg-inset)] overflow-hidden surface-panel"
    >
      {/* Cabinet Top Rail Header */}
      <div className="flex items-center justify-between border-b border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2.5 py-1.5 font-mono text-[9.5px] font-semibold tabular-nums text-[var(--ink-muted)]">
        <span>EIA-310 · 42U ({uNumbering === 'top-down' ? 'TOP-DOWN' : 'BOTTOM-UP'})</span>
        <span className="text-[var(--ink-primary)]">
          {devices.reduce((acc, d) => acc + getDeviceSpec(d.catalogId).uHeight, 0)}/42U USED ·{' '}
          {(evaluation.totalActiveWatts / 1000).toFixed(1)} kW
        </span>
      </div>

      {/* True 42-Row Proportional CSS Grid */}
      <div
        className="relative grid w-full gap-y-px bg-[var(--border-hairline)]"
        style={{
          gridTemplateRows: 'repeat(42, var(--u-row-h))',
        }}
      >
        {/* Background 42 Machined Recessed U-Slots with Crisp Silkscreened Rulers */}
        {Array.from({ length: 42 }, (_, idx) => {
          const uNum = uNumbering === 'top-down' ? idx + 1 : 42 - idx;
          const isOccupied = occupiedU.has(uNum);
          const inDragPreview =
            draggingRackItem !== null &&
            hoverUSlot !== null &&
            uNum >= Math.max(1, Math.min(42 - draggingRackItem.uHeight + 1, hoverUSlot)) &&
            uNum <
              Math.max(1, Math.min(42 - draggingRackItem.uHeight + 1, hoverUSlot)) +
                draggingRackItem.uHeight;

          return (
            <div
              key={uNum}
              data-u-slot={uNum}
              style={{ gridRow: `${idx + 1} / span 1`, gridColumn: '1 / -1' }}
              onDragOver={(e) => {
                if (!draggingRackItem) return;
                e.preventDefault();
                if (hoverUSlot !== uNum) onSetHoverUSlot(uNum);
              }}
              onDrop={(e) => {
                e.preventDefault();
                onDropOnUSlot(uNum);
              }}
              className={`flex items-center justify-between px-1.5 font-mono text-[8.5px] leading-none tabular-nums transition-colors ${
                inDragPreview
                  ? slotDropValid
                    ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                  : isOccupied
                  ? 'bg-[var(--bg-inset)] text-transparent'
                  : 'bg-[var(--bg-inset)] text-[var(--ink-subtle)]'
              }`}
            >
              <span>U{String(uNum).padStart(2, '0')}</span>
              {!isOccupied && uNum % 6 === 0 && (
                <span className="text-[7px] tracking-[0.25em] opacity-45">· · · · · ·</span>
              )}
              <span>U{String(uNum).padStart(2, '0')}</span>
            </div>
          );
        })}

        {/* Mounted Flush Server Faceplates */}
        {devices.map((dev: RackDeviceInstance) => {
          const ev = devEvalById.get(dev.instanceId);
          if (!ev) return null;
          const topU = dev.uStart + ev.uHeight - 1;
          const gridRowStart =
            uNumbering === 'top-down' ? dev.uStart : 43 - topU;
          const isSelectedDev = selectedDeviceId === dev.instanceId;
          const isHoveredDev = hoveredDeviceId === dev.instanceId;
          const isUnpatched = dev.feedA.length === 0 && dev.feedB.length === 0;

          const isShutdown = ev.status === 'HARD_SHUTDOWN';
          const isThrottled = ev.status === 'THROTTLED';
          const isStandby = ev.status === 'STANDBY';
          const hasIssue = ev.hasPlugMismatch || ev.hasOutletCollision;

          const chassisTone = isShutdown || hasIssue
            ? 'bg-[var(--fault-surface-bg)] text-[var(--fault-surface-ink)] ring-1 ring-inset ring-[var(--fault-border)]'
            : isThrottled
            ? 'bg-[var(--warn-surface-bg)] text-[var(--warn-surface-ink)] ring-1 ring-inset ring-[var(--warn-border)]'
            : isSelectedDev
            ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
            : isHoveredDev
            ? 'bg-[var(--bg-surface-alt)] text-[var(--ink-primary)] ring-1 ring-inset ring-[var(--ink-primary)]'
            : 'bg-[var(--bg-surface)] text-[var(--ink-primary)]';

          const isInverted = isSelectedDev && !isShutdown && !hasIssue && !isThrottled;
          const subInkClass = isInverted
            ? 'opacity-75'
            : isShutdown || hasIssue || isThrottled
            ? 'opacity-85'
            : 'text-[var(--ink-muted)]';

          const Icon =
            ev.spec.category === 'storage'
              ? HardDrive
              : ev.spec.category === 'network'
              ? Network
              : Cpu;

          const isCompact1U = ev.uHeight === 1;
          const isCompact2U = ev.uHeight === 2;
          const usesFeedC = evaluation.topologyMode === '3-feed-N+1' && ev.spec.psuCount >= 6;

          return (
            <div
              key={dev.instanceId}
              data-testid={`chassis-${dev.instanceId}`}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.effectAllowed = 'move';
                onStartMoveDevice(dev.instanceId, ev.uHeight);
              }}
              onDragEnd={onEndDrag}
              onMouseEnter={() => onHoverDevice(dev.instanceId)}
              onMouseLeave={() => onHoverDevice(null)}
              onClick={() => onSelectDevice(dev.instanceId)}
              style={{
                gridRow: `${gridRowStart} / span ${ev.uHeight}`,
                gridColumn: '1 / -1',
              }}
              className={`group relative z-10 flex cursor-pointer items-stretch justify-between transition-colors ${chassisTone}`}
            >
              {/* Left Edge: Feed A Eurorack Patch Jacks */}
              <div className="flex shrink-0 flex-col justify-evenly border-r border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-0.5 text-[var(--ink-primary)]">
                {dev.feedA.map((c, idx) => {
                  const jackKey = `${dev.instanceId}:A:${idx}`;
                  const cordEval = ev.cords.find((x) => x.feed === 'A' && x.cordIndex === idx);
                  const ph = cordEval?.phase ?? 'L1';
                  const isDraggingThis =
                    (activeDrag?.deviceId === dev.instanceId &&
                      activeDrag.feed === 'A' &&
                      activeDrag.cordIndex === idx) ||
                    (keyboardPatch?.deviceId === dev.instanceId &&
                      keyboardPatch.feed === 'A' &&
                      keyboardPatch.cordIndex === idx);
                  return (
                    <button
                      key={jackKey}
                      type="button"
                      data-jack-id={jackKey}
                      aria-label={`A${idx + 1} — ${dev.label} Feed A cord ${idx + 1} (${ph}), patched to PDU A ${c.branchId} outlet ${c.outletIndex + 1}. Press Enter to re-patch.`}
                      onPointerDown={(e) => onStartCableDrag(e, dev.instanceId, 'A', idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onStartKeyboardPatch(dev.instanceId, 'A', idx);
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      title={`Feed A Cord ${idx + 1} → PDU A ${c.branchId} #${c.outletIndex + 1} (${ph} · ${PHASE_VISUAL[ph].patternLabel}). Drag or press Enter to re-patch.`}
                      className={`flex cursor-grab items-center justify-center rounded-[6px] border font-mono text-[7.5px] font-bold leading-none transition-transform active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
                        isCompact1U ? 'h-3 w-4' : 'h-6 w-6'
                      } ${
                        isDraggingThis
                          ? 'scale-110 border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : !evaluation.feedAOnline
                          ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                      }`}
                    >
                      <span
                        className="mr-0.5 inline-block h-1.5 w-1.5"
                        style={{
                          backgroundColor: isDraggingThis
                            ? 'currentColor'
                            : !evaluation.feedAOnline
                            ? 'var(--fault-badge-ink)'
                            : PHASE_VISUAL[ph].colorVar,
                        }}
                      />
                      {!isCompact1U && `A${idx + 1}`}
                    </button>
                  );
                })}
              </div>

              {/* Center Faceplate Telemetry */}
              {isCompact1U ? (
                <div className="flex min-w-0 flex-1 items-center justify-between gap-1.5 px-1.5 font-mono text-[9.5px] leading-none tabular-nums">
                  <div className="flex min-w-0 items-center gap-1">
                    <span className={`shrink-0 ${subInkClass}`}>
                      U{String(dev.uStart).padStart(2, '0')}
                    </span>
                    <span className="truncate font-sans font-semibold">{dev.label}</span>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="font-semibold">{(ev.activeWatts / 1000).toFixed(2)}kW</span>
                    <span className={subInkClass}>
                      A:{ev.feedAAmps.toFixed(1)} B:{ev.feedBAmps.toFixed(1)}
                    </span>
                    {isShutdown ? (
                      <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1 text-[8px] font-bold text-[var(--fault-badge-ink)]">
                        × OFF
                      </span>
                    ) : isStandby ? (
                      <span className="rounded-[6px] border border-current px-1 text-[8px] font-bold">
                        STBY
                      </span>
                    ) : null}
                  </div>
                </div>
              ) : isCompact2U ? (
                <div className="flex min-w-0 flex-1 items-center justify-between gap-2 px-2 font-mono text-[10px] leading-tight tabular-nums">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Icon className={`h-3 w-3 shrink-0 ${subInkClass}`} aria-hidden="true" />
                    <span className={`shrink-0 ${subInkClass}`}>
                      U{dev.uStart}–{topU}
                    </span>
                    <span className="truncate font-sans text-[11px] font-semibold">
                      {dev.label}
                    </span>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-semibold">{(ev.activeWatts / 1000).toFixed(2)} kW</span>
                    <span className={subInkClass}>
                      A:{ev.feedAAmps.toFixed(1)}A · B:{ev.feedBAmps.toFixed(1)}A
                    </span>
                    {isShutdown && (
                      <span className="rounded-[6px] bg-[var(--fault-badge-bg)] px-1 py-0.5 text-[8.5px] font-bold text-[var(--fault-badge-ink)]">
                        × OFFLINE
                      </span>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col justify-between px-2.5 py-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`flex items-center gap-1.5 font-mono text-[9.5px] tabular-nums ${subInkClass}`}
                      >
                        <GripVertical
                          className="h-3 w-3 shrink-0 opacity-60 group-hover:opacity-100"
                          aria-hidden="true"
                        />
                        <span>
                          U{dev.uStart}–U{topU} ({ev.uHeight}U)
                        </span>
                        <span>·</span>
                        <span>
                          {usesFeedC
                            ? `2+2+2 ${ev.spec.plug}`
                            : `${ev.spec.psusPerFeed}+${ev.spec.psusPerFeed} ${ev.spec.plug}`}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[12px] font-semibold tracking-tight">
                        {dev.label}
                      </div>
                    </div>

                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-[12px] font-bold">
                        {(ev.activeWatts / 1000).toFixed(2)} kW
                      </div>
                      <div className={`text-[9px] ${subInkClass}`}>
                        {dev.loadMode.toUpperCase()} · PF {ev.spec.powerFactor.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Bottom Telemetry Strip on 4U–8U Faceplates */}
                  <div className="flex items-center justify-between gap-2 border-t border-current/15 pt-1 font-mono text-[10px] tabular-nums">
                    <div className="flex items-center gap-2">
                      <span className={subInkClass}>
                        A: <strong className="font-bold">{ev.feedAAmps.toFixed(1)}A</strong>
                      </span>
                      <span className={subInkClass}>
                        B: <strong className="font-bold">{ev.feedBAmps.toFixed(1)}A</strong>
                      </span>
                      {usesFeedC && (
                        <span className={subInkClass}>
                          C: <strong className="font-bold">{ev.feedCAmps.toFixed(1)}A</strong>
                        </span>
                      )}
                      <span className={`text-[9.5px] ${subInkClass}`}>
                        PSUs {ev.energizedPsus}/{ev.spec.psuCount}
                      </span>
                    </div>

                    {isUnpatched ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
                        × UNPATCHED · PRESS O
                      </span>
                    ) : isShutdown ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
                        × OFFLINE · PSU
                      </span>
                    ) : hasIssue ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] bg-[var(--fault-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--fault-badge-ink)]">
                        × {ev.hasOutletCollision ? 'COLLISION' : 'PLUG ERR'}
                      </span>
                    ) : isThrottled ? (
                      <span className="inline-flex items-center gap-1 rounded-[6px] border border-[var(--warn-border)] bg-[var(--warn-badge-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--warn-badge-ink)]">
                        ! THROTTLED {Math.round(ev.spec.failoverLoadFactor * 100)}%
                      </span>
                    ) : (
                      <span className={`text-[9.5px] font-medium ${subInkClass}`}>
                        NOMINAL
                      </span>
                    )}
                  </div>
                </div>
              )}

              {/* Right Edge: Feed B Eurorack Patch Jacks */}
              <div className="flex shrink-0 flex-col justify-evenly border-l border-[var(--border-hairline)] bg-[var(--bg-surface-alt)] px-0.5 text-[var(--ink-primary)]">
                {dev.feedB.map((c, idx) => {
                  const jackKey = `${dev.instanceId}:B:${idx}`;
                  const cordEval = ev.cords.find((x) => x.feed === 'B' && x.cordIndex === idx);
                  const ph = cordEval?.phase ?? 'L1';
                  const isDraggingThis =
                    (activeDrag?.deviceId === dev.instanceId &&
                      activeDrag.feed === 'B' &&
                      activeDrag.cordIndex === idx) ||
                    (keyboardPatch?.deviceId === dev.instanceId &&
                      keyboardPatch.feed === 'B' &&
                      keyboardPatch.cordIndex === idx);
                  return (
                    <button
                      key={jackKey}
                      type="button"
                      data-jack-id={jackKey}
                      aria-label={`B${idx + 1} — ${dev.label} Feed B cord ${idx + 1} (${ph}), patched to PDU B ${c.branchId} outlet ${c.outletIndex + 1}. Press Enter to re-patch.`}
                      onPointerDown={(e) => onStartCableDrag(e, dev.instanceId, 'B', idx)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          e.stopPropagation();
                          onStartKeyboardPatch(dev.instanceId, 'B', idx);
                        }
                      }}
                      onClick={(e) => e.stopPropagation()}
                      title={`Feed B Cord ${idx + 1} → PDU B ${c.branchId} #${c.outletIndex + 1} (${ph} · ${PHASE_VISUAL[ph].patternLabel}). Drag or press Enter to re-patch.`}
                      className={`flex cursor-grab items-center justify-center rounded-[6px] border font-mono text-[7.5px] font-bold leading-none transition-transform active:cursor-grabbing focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ink-primary)] ${
                        isCompact1U ? 'h-3 w-4' : 'h-6 w-6'
                      } ${
                        isDraggingThis
                          ? 'scale-110 border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                          : !evaluation.feedBOnline
                          ? 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                          : 'border-[var(--border-strong)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                      }`}
                    >
                      {!isCompact1U && `B${idx + 1}`}
                      <span
                        className="ml-0.5 inline-block h-1.5 w-1.5"
                        style={{
                          backgroundColor: isDraggingThis
                            ? 'currentColor'
                            : !evaluation.feedBOnline
                            ? 'var(--fault-badge-ink)'
                            : PHASE_VISUAL[ph].colorVar,
                        }}
                      />
                    </button>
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
