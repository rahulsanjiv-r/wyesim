import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Cable,
  Keyboard,
  Undo2,
  X,
} from 'lucide-react';
import { PhaseBalanceIcon } from './icons/TechnicalIcons';
import { useRackStore } from '../store/useRackStore';
import { getAllDeviceSpecs, getDeviceSpec, getPduSpec } from '../engine/powerEngine';
import {
  DeviceEvaluation,
  isPlugCompatible,
  Phase,
  PlugType,
} from '../types/power';
import {
  ActiveCableDrag,
  KeyboardPatchSource,
  PduColumn,
  PhasePatternSwatch,
  SocketHoverValidation,
} from './PduColumn';
import { RootCauseCard } from './RootCauseCard';
import { DraggingRackItem, HardwareCatalogDock } from './workbench/HardwareCatalogDock';
import { Cabinet42U } from './workbench/Cabinet42U';
import {
  BundleRenderItem,
  CableRenderItem,
  PatchCableOverlay,
} from './workbench/PatchCableOverlay';
import { PduCStrip } from './workbench/PduCStrip';

interface Point {
  x: number;
  y: number;
}

function buildCubicBezier(start: Point, end: Point, isFocused: boolean): string {
  const dx = end.x - start.x;
  const pull = isFocused ? 0.52 : 0.42;
  const cx1 = start.x + dx * pull;
  const cx2 = end.x - dx * pull;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} C ${cx1.toFixed(1)} ${start.y.toFixed(1)}, ${cx2.toFixed(1)} ${end.y.toFixed(1)}, ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

function buildOrthogonalPath(start: Point, end: Point, laneOffset = 0): string {
  const midX = (start.x + end.x) / 2 + laneOffset;
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} L ${midX.toFixed(1)} ${start.y.toFixed(1)} L ${midX.toFixed(1)} ${end.y.toFixed(1)} L ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

export function RackWorkbench() {
  const racks = useRackStore((s) => s.racks);
  const activeRackId = useRackStore((s) => s.activeRackId);
  const settings = useRackStore((s) => s.settings);
  const moveMode = useRackStore((s) => s.moveMode);
  const setMoveMode = useRackStore((s) => s.setMoveMode);
  const autoPatchSelectedDevice = useRackStore((s) => s.autoPatchSelectedDevice);
  const config = useRackStore((s) => s.config);
  const devices = useRackStore((s) => s.devices);
  const customSpecs = useRackStore((s) => s.customSpecs);
  const evaluation = useRackStore((s) => s.evaluation);
  const selected = useRackStore((s) => s.selected);
  const hoveredDeviceId = useRackStore((s) => s.hoveredDeviceId);
  const hardwareDockOpen = useRackStore((s) => s.hardwareDockOpen);
  const expandAllCables = useRackStore((s) => s.expandAllCables);
  const expandedBundleDevices = useRackStore((s) => s.expandedBundleDevices);
  const lastBalanceDiff = useRackStore((s) => s.lastBalanceDiff);
  const canUndo = useRackStore((s) => s.canUndo);

  const selectEntity = useRackStore((s) => s.selectEntity);
  const setHoveredDeviceId = useRackStore((s) => s.setHoveredDeviceId);
  const setHardwareDockOpen = useRackStore((s) => s.setHardwareDockOpen);
  const setExpandAllCables = useRackStore((s) => s.setExpandAllCables);
  const toggleDeviceBundle = useRackStore((s) => s.toggleDeviceBundle);
  const clearBalanceDiff = useRackStore((s) => s.clearBalanceDiff);
  const undo = useRackStore((s) => s.undo);
  const toggleManualBranchTrip = useRackStore((s) => s.toggleManualBranchTrip);
  const reassignCord = useRackStore((s) => s.reassignCord);
  const moveDeviceUStart = useRackStore((s) => s.moveDeviceUStart);
  const addDeviceFromCatalog = useRackStore((s) => s.addDeviceFromCatalog);

  const activeRack = useMemo(
    () => racks.find((r) => r.id === activeRackId) ?? racks[0],
    [activeRackId, racks]
  );

  const allCatalogSpecs = useMemo(() => {
    void customSpecs;
    return getAllDeviceSpecs();
  }, [customSpecs]);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const [coords, setCoords] = useState<{
    jacks: Record<string, Point>;
    sockets: Record<string, Point>;
    width: number;
    height: number;
  }>({ jacks: {}, sockets: {}, width: 0, height: 0 });

  const [activeDrag, setActiveDrag] = useState<ActiveCableDrag | null>(null);
  const [keyboardPatch, setKeyboardPatch] = useState<KeyboardPatchSource | null>(null);
  const [dragRejectionToast, setDragRejectionToast] = useState<string | null>(null);
  const [draggingRackItem, setDraggingRackItem] = useState<DraggingRackItem | null>(null);
  const [hoverUSlot, setHoverUSlot] = useState<number | null>(null);

  const selectedDeviceId = selected?.kind === 'device' ? selected.instanceId : null;
  const focusDeviceId = hoveredDeviceId ?? selectedDeviceId;

  const occupiedSockets = useMemo(() => {
    const map = new Map<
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
    >();
    const devEvalById = new Map(evaluation.devices.map((d) => [d.instanceId, d]));
    for (const d of devices) {
      const ev = devEvalById.get(d.instanceId);
      const spec = getDeviceSpec(d.catalogId);
      d.feedA.forEach((c, idx) => {
        const ce = ev?.cords.find((x) => x.feed === 'A' && x.cordIndex === idx);
        map.set(`${c.pduSide}:${c.branchId}:${c.outletIndex}`, {
          deviceId: d.instanceId,
          feed: 'A',
          cordIndex: idx,
          deviceLabel: d.label,
          plug: spec.plug,
          phase: ce?.phase ?? 'L1',
          amps: ce?.amps ?? 0,
        });
      });
      d.feedB.forEach((c, idx) => {
        const ce = ev?.cords.find((x) => x.feed === 'B' && x.cordIndex === idx);
        map.set(`${c.pduSide}:${c.branchId}:${c.outletIndex}`, {
          deviceId: d.instanceId,
          feed: 'B',
          cordIndex: idx,
          deviceLabel: d.label,
          plug: spec.plug,
          phase: ce?.phase ?? 'L1',
          amps: ce?.amps ?? 0,
        });
      });
    }
    return map;
  }, [devices, evaluation]);

  const measureStage = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const stageRect = stage.getBoundingClientRect();
    if (stageRect.width === 0 || stageRect.height === 0) return;

    const jacks: Record<string, Point> = {};
    const sockets: Record<string, Point> = {};

    stage.querySelectorAll<HTMLElement>('[data-jack-id]').forEach((el) => {
      const id = el.dataset.jackId;
      if (!id) return;
      const r = el.getBoundingClientRect();
      jacks[id] = {
        x: r.left + r.width / 2 - stageRect.left,
        y: r.top + r.height / 2 - stageRect.top,
      };
    });

    stage.querySelectorAll<HTMLElement>('[data-socket-id]').forEach((el) => {
      const id = el.dataset.socketId;
      if (!id) return;
      const r = el.getBoundingClientRect();
      sockets[id] = {
        x: r.left + r.width / 2 - stageRect.left,
        y: r.top + r.height / 2 - stageRect.top,
      };
    });

    setCoords({
      jacks,
      sockets,
      width: stageRect.width,
      height: stageRect.height,
    });
  }, []);

  useLayoutEffect(() => {
    measureStage();
    const raf = requestAnimationFrame(measureStage);
    return () => cancelAnimationFrame(raf);
  }, [measureStage, devices, config, hardwareDockOpen, selected, settings.uNumbering, settings.cableStyle]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const ro = new ResizeObserver(() => measureStage());
    ro.observe(stage);
    window.addEventListener('resize', measureStage);
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', measureStage);
    };
  }, [measureStage]);

  const evaluateSocketTarget = useCallback(
    (
      source: Pick<
        ActiveCableDrag,
        'deviceId' | 'deviceLabel' | 'feed' | 'cordIndex' | 'plug' | 'cordAmps'
      >,
      socketKey: string
    ): SocketHoverValidation => {
      const [sideStr, branchId, outletStr] = socketKey.split(':');
      const side = sideStr as 'A' | 'B';
      const outletIndex = Number(outletStr);

      if (side !== source.feed) {
        return {
          socketKey,
          valid: false,
          reason: `2N Violation: Feed ${source.feed} cord must patch into PDU ${source.feed}`,
        };
      }

      const pduSpec = getPduSpec(side === 'A' ? config.pduAModelId : config.pduBModelId);
      const branchSpec = pduSpec.branches.find((b) => b.id === branchId);
      const pduEval = side === 'A' ? evaluation.pduA : evaluation.pduB;
      const branchEval = pduEval.branches.find((b) => b.branchId === branchId);
      const socketType = branchSpec?.outletTypes[outletIndex] ?? 'C13';

      if (!isPlugCompatible(source.plug, socketType)) {
        const reqText =
          source.plug === 'C21'
            ? 'Mismatch: C21 plug requires C19/C21 hybrid receptacle'
            : `Mismatch: ${source.plug} plug rejected by ${socketType} receptacle`;
        return {
          socketKey,
          valid: false,
          branchId,
          phase: branchSpec?.phase,
          reason: reqText,
        };
      }

      const occupant = occupiedSockets.get(socketKey);
      const isSelf =
        occupant &&
        occupant.deviceId === source.deviceId &&
        occupant.feed === source.feed &&
        occupant.cordIndex === source.cordIndex;

      if (occupant && !isSelf) {
        return {
          socketKey,
          valid: false,
          branchId,
          phase: branchSpec?.phase,
          reason: `Socket Occupied: #${outletIndex + 1} patched to ${occupant.deviceLabel}`,
        };
      }

      const dev = devices.find((d) => d.instanceId === source.deviceId);
      const prevAssignment =
        source.feed === 'A' ? dev?.feedA[source.cordIndex] : dev?.feedB[source.cordIndex];
      const alreadyOnSameBranch =
        prevAssignment?.pduSide === side && prevAssignment?.branchId === branchId;
      const baseAmps = branchEval?.totalAmps ?? 0;
      const projectedAmps = alreadyOnSameBranch ? baseAmps : baseAmps + source.cordAmps;
      const effectiveLimit = branchEval?.effectiveTripAmps ?? 16;
      const willTrip = projectedAmps > effectiveLimit + 0.01;

      return {
        socketKey,
        valid: true,
        branchId,
        phase: branchSpec?.phase,
        projectedAmps,
        effectiveLimit,
        willTrip,
        reason: `${side}:${branchId} (${branchSpec?.phase ?? 'L1'}) · ${projectedAmps.toFixed(1)}A / ${effectiveLimit.toFixed(1)}A`,
      };
    },
    [config.pduAModelId, config.pduBModelId, devices, evaluation, occupiedSockets]
  );

  const startKeyboardPatch = useCallback(
    (deviceId: string, feed: 'A' | 'B', cordIndex: number) => {
      const dev = devices.find((d) => d.instanceId === deviceId);
      const devEval = evaluation.devices.find((d) => d.instanceId === deviceId);
      if (!dev || !devEval) return;
      const cordEval = devEval.cords.find((c) => c.feed === feed && c.cordIndex === cordIndex);
      const source: KeyboardPatchSource = {
        deviceId,
        deviceLabel: dev.label,
        feed,
        cordIndex,
        plug: devEval.spec.plug,
        cordAmps: cordEval?.amps ?? 0,
      };
      setKeyboardPatch(source);
      setDragRejectionToast(null);

      requestAnimationFrame(() => {
        const stage = stageRef.current;
        if (!stage) return;
        const pduSockets = Array.from(
          stage.querySelectorAll<HTMLElement>(`[data-socket-id^="${feed}:"]`)
        );
        const firstValid = pduSockets.find((el) => {
          const sk = el.dataset.socketId;
          return sk ? evaluateSocketTarget(source, sk).valid : false;
        });
        (firstValid ?? pduSockets[0])?.focus();
      });
    },
    [devices, evaluation.devices, evaluateSocketTarget]
  );

  const handleKeyboardSocketActivate = useCallback(
    (socketKey: string) => {
      if (!keyboardPatch) return;
      const check = evaluateSocketTarget(keyboardPatch, socketKey);
      if (check.valid) {
        const [sideStr, branchId, outletStr] = socketKey.split(':');
        reassignCord(keyboardPatch.deviceId, keyboardPatch.feed, keyboardPatch.cordIndex, {
          pduSide: sideStr as 'A' | 'B',
          branchId,
          outletIndex: Number(outletStr),
        });
        setKeyboardPatch(null);
        setDragRejectionToast(null);
      } else {
        setDragRejectionToast(check.reason);
        window.setTimeout(() => setDragRejectionToast(null), 3200);
      }
    },
    [evaluateSocketTarget, keyboardPatch, reassignCord]
  );

  useEffect(() => {
    if (!keyboardPatch) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setKeyboardPatch(null);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [keyboardPatch]);

  const hoverValidation = useMemo(() => {
    if (!activeDrag || !activeDrag.hoveredSocketKey) return null;
    return evaluateSocketTarget(activeDrag, activeDrag.hoveredSocketKey);
  }, [activeDrag, evaluateSocketTarget]);

  const startCableDrag = useCallback(
    (e: React.PointerEvent, deviceId: string, feed: 'A' | 'B', cordIndex: number) => {
      e.preventDefault();
      e.stopPropagation();
      const stage = stageRef.current;
      if (!stage) return;
      const stageRect = stage.getBoundingClientRect();
      const dev = devices.find((d) => d.instanceId === deviceId);
      const devEval = evaluation.devices.find((d) => d.instanceId === deviceId);
      if (!dev || !devEval) return;
      const cordEval = devEval.cords.find((c) => c.feed === feed && c.cordIndex === cordIndex);
      const jackKey = `${deviceId}:${feed}:${cordIndex}`;
      const jackPt = coords.jacks[jackKey] ?? {
        x: e.clientX - stageRect.left,
        y: e.clientY - stageRect.top,
      };

      setDragRejectionToast(null);
      setActiveDrag({
        deviceId,
        deviceLabel: dev.label,
        feed,
        cordIndex,
        plug: devEval.spec.plug,
        cordAmps: cordEval?.amps ?? 0,
        originX: jackPt.x,
        originY: jackPt.y,
        pointerX: e.clientX - stageRect.left,
        pointerY: e.clientY - stageRect.top,
        hoveredSocketKey: null,
      });
    },
    [coords.jacks, devices, evaluation.devices]
  );

  useEffect(() => {
    if (!activeDrag) return;

    const handlePointerMove = (e: PointerEvent) => {
      const stage = stageRef.current;
      if (!stage) return;
      const stageRect = stage.getBoundingClientRect();
      const px = e.clientX - stageRect.left;
      const py = e.clientY - stageRect.top;

      let nearestKey: string | null = null;
      let nearestDist = 26;
      for (const [sKey, pt] of Object.entries(coords.sockets)) {
        const dist = Math.hypot(pt.x - px, pt.y - py);
        if (dist < nearestDist) {
          nearestDist = dist;
          nearestKey = sKey;
        }
      }

      setActiveDrag((prev) =>
        prev
          ? {
              ...prev,
              pointerX: px,
              pointerY: py,
              hoveredSocketKey: nearestKey,
            }
          : null
      );
    };

    const handlePointerUp = () => {
      if (activeDrag.hoveredSocketKey) {
        const check = evaluateSocketTarget(activeDrag, activeDrag.hoveredSocketKey);
        if (check.valid) {
          const [sideStr, branchId, outletStr] = activeDrag.hoveredSocketKey.split(':');
          reassignCord(activeDrag.deviceId, activeDrag.feed, activeDrag.cordIndex, {
            pduSide: sideStr as 'A' | 'B',
            branchId,
            outletIndex: Number(outletStr),
          });
          setDragRejectionToast(null);
        } else {
          setDragRejectionToast(check.reason);
          window.setTimeout(() => setDragRejectionToast(null), 3200);
        }
      }
      setActiveDrag(null);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [activeDrag, coords.sockets, evaluateSocketTarget, reassignCord]);

  const { cables, bundles } = useMemo<{
    cables: CableRenderItem[];
    bundles: BundleRenderItem[];
  }>(() => {
    const cableList: CableRenderItem[] = [];
    const bundleList: BundleRenderItem[] = [];
    const devEvalMap = new Map(evaluation.devices.map((d) => [d.instanceId, d]));
    const trippedA = new Set(evaluation.pduA.trippedBranches);
    const trippedB = new Set(evaluation.pduB.trippedBranches);
    const expandedSet = new Set(expandedBundleDevices);
    const movedSet = new Set(lastBalanceDiff?.movedCordKeys ?? []);
    const singleFeedSurvival =
      (evaluation.feedAOnline && !evaluation.feedBOnline) ||
      (!evaluation.feedAOnline && evaluation.feedBOnline);

    const buildRoute = (start: Point, end: Point, isFocused: boolean, laneIdx = 0): string => {
      if (settings.cableStyle === 'orthogonal') {
        const offset = (laneIdx - 1) * 5;
        return buildOrthogonalPath(start, end, offset);
      }
      return buildCubicBezier(start, end, isFocused);
    };

    for (const dev of devices) {
      const devEval = devEvalMap.get(dev.instanceId);
      const hasTrippedCord =
        dev.feedA.some((c) => trippedA.has(c.branchId)) ||
        dev.feedB.some((c) => trippedB.has(c.branchId));
      const hasIssue = Boolean(
        devEval && (devEval.hasPlugMismatch || devEval.hasOutletCollision)
      );
      const hasMovedCord =
        dev.feedA.some((_, idx) => movedSet.has(`${dev.instanceId}:A:${idx}`)) ||
        dev.feedB.some((_, idx) => movedSet.has(`${dev.instanceId}:B:${idx}`));

      const isFocusedOrFault =
        focusDeviceId === dev.instanceId ||
        activeDrag?.deviceId === dev.instanceId ||
        keyboardPatch?.deviceId === dev.instanceId ||
        hasTrippedCord ||
        hasIssue ||
        hasMovedCord;

      // In hover-only mode, hide unfocused healthy cables completely for clean schematic reading
      if (settings.cableStyle === 'hover-only' && !isFocusedOrFault && !expandAllCables) {
        continue;
      }

      const isExpanded =
        expandAllCables ||
        expandedSet.has(dev.instanceId) ||
        isFocusedOrFault;

      const pushFeed = (feed: 'A' | 'B') => {
        const listArr = feed === 'A' ? dev.feedA : dev.feedB;
        const feedOnline = feed === 'A' ? evaluation.feedAOnline : evaluation.feedBOnline;
        const trippedSet = feed === 'A' ? trippedA : trippedB;

        if (!isExpanded && listArr.length > 0) {
          let startX = 0;
          let startY = 0;
          let endX = 0;
          let endY = 0;
          let validPts = 0;
          let totalAmps = 0;
          let allStandby = true;

          listArr.forEach((c, idx) => {
            const key = `${dev.instanceId}:${feed}:${idx}`;
            const start = coords.jacks[key];
            const end = coords.sockets[`${c.pduSide}:${c.branchId}:${c.outletIndex}`];
            const cordEval = devEval?.cords.find((x) => x.feed === feed && x.cordIndex === idx);
            if (!cordEval?.standbyColdRedundancy) allStandby = false;
            totalAmps += cordEval?.amps ?? 0;
            if (start && end) {
              startX += start.x;
              startY += start.y;
              endX += end.x;
              endY += end.y;
              validPts++;
            }
          });

          if (validPts > 0) {
            bundleList.push({
              key: `bundle:${dev.instanceId}:${feed}`,
              deviceId: dev.instanceId,
              deviceLabel: dev.label,
              feed,
              cordCount: listArr.length,
              totalAmps,
              d: buildRoute(
                { x: startX / validPts, y: startY / validPts },
                { x: endX / validPts, y: endY / validPts },
                false,
                0
              ),
              offline: !feedOnline,
              standby: allStandby,
            });
          }
          return;
        }

        listArr.forEach((c, idx) => {
          const key = `${dev.instanceId}:${feed}:${idx}`;
          const start = coords.jacks[key];
          const end = coords.sockets[`${c.pduSide}:${c.branchId}:${c.outletIndex}`];
          if (!start || !end) return;

          const cordEval = devEval?.cords.find((x) => x.feed === feed && x.cordIndex === idx);
          const tripped = trippedSet.has(c.branchId);
          const mismatchOrCollision = Boolean(
            (cordEval && !cordEval.plugCompatible) || cordEval?.outletCollision
          );
          const recentlyMoved = movedSet.has(key);

          cableList.push({
            key,
            deviceId: dev.instanceId,
            feed,
            phase: cordEval?.phase ?? 'L1',
            amps: cordEval?.amps ?? 0,
            d: buildRoute(start, end, isExpanded || tripped, idx),
            offline: !feedOnline,
            tripped,
            mismatchOrCollision,
            standby: Boolean(cordEval?.standbyColdRedundancy),
            survivingPulsing:
              singleFeedSurvival && feedOnline && !tripped && (cordEval?.amps ?? 0) > 0.1,
            focused: isExpanded || tripped || mismatchOrCollision || recentlyMoved,
            recentlyMoved,
          });
        });
      };

      pushFeed('A');
      pushFeed('B');
    }

    return {
      cables: cableList.sort((a, b) => Number(a.focused) - Number(b.focused)),
      bundles: bundleList,
    };
  }, [
    activeDrag?.deviceId,
    coords.jacks,
    coords.sockets,
    devices,
    evaluation,
    expandAllCables,
    expandedBundleDevices,
    focusDeviceId,
    keyboardPatch?.deviceId,
    lastBalanceDiff?.movedCordKeys,
    settings.cableStyle,
  ]);

  const occupiedU = useMemo(() => {
    const set = new Set<number>();
    for (const d of devices) {
      const h = getDeviceSpec(d.catalogId).uHeight;
      for (let u = d.uStart; u < d.uStart + h; u++) set.add(u);
    }
    return set;
  }, [devices]);

  const devEvalById = useMemo(
    () => new Map<string, DeviceEvaluation>(evaluation.devices.map((d) => [d.instanceId, d])),
    [evaluation.devices]
  );

  const slotDropValid = useMemo(() => {
    if (!draggingRackItem || hoverUSlot === null) return false;
    const start = Math.max(1, Math.min(42 - draggingRackItem.uHeight + 1, hoverUSlot));
    for (const d of devices) {
      if (draggingRackItem.kind === 'move' && d.instanceId === draggingRackItem.instanceId) {
        continue;
      }
      const h = getDeviceSpec(d.catalogId).uHeight;
      if (start <= d.uStart + h - 1 && start + draggingRackItem.uHeight - 1 >= d.uStart) {
        return false;
      }
    }
    return true;
  }, [devices, draggingRackItem, hoverUSlot]);

  const handleDropOnUSlot = (targetU: number) => {
    if (!draggingRackItem) return;
    const start = Math.max(1, Math.min(42 - draggingRackItem.uHeight + 1, targetU));
    if (draggingRackItem.kind === 'catalog') {
      addDeviceFromCatalog(draggingRackItem.catalogId, 'typical', start);
    } else {
      const res = moveDeviceUStart(draggingRackItem.instanceId, start);
      if (!res.ok && res.reason) {
        setDragRejectionToast(res.reason);
        window.setTimeout(() => setDragRejectionToast(null), 2800);
      }
    }
    setDraggingRackItem(null);
    setHoverUSlot(null);
  };

  const liveDragPath = useMemo(() => {
    if (!activeDrag) return null;
    const snapped =
      activeDrag.hoveredSocketKey && coords.sockets[activeDrag.hoveredSocketKey]
        ? coords.sockets[activeDrag.hoveredSocketKey]
        : { x: activeDrag.pointerX, y: activeDrag.pointerY };
    return buildCubicBezier({ x: activeDrag.originX, y: activeDrag.originY }, snapped, true);
  }, [activeDrag, coords.sockets]);

  return (
    <div
      data-testid="rack-workbench"
      className="relative flex min-h-0 flex-1 overflow-hidden bg-[var(--bg-canvas)]"
    >
      <HardwareCatalogDock
        open={hardwareDockOpen}
        specs={allCatalogSpecs}
        onToggleOpen={setHardwareDockOpen}
        onStartDrag={setDraggingRackItem}
        onEndDrag={() => {
          setDraggingRackItem(null);
          setHoverUSlot(null);
        }}
        onQuickAdd={addDeviceFromCatalog}
      />

      <div className="relative flex min-h-0 flex-1 flex-col overflow-auto">
        <div className="shrink-0 space-y-2 px-3 pt-2.5 lg:px-5">
          <RootCauseCard />

          {evaluation.pduC && (
            <PduCStrip
              pduC={evaluation.pduC}
              isSelected={selected?.kind === 'pdu' && selected.side === 'C'}
              onSelect={() => selectEntity({ kind: 'pdu', side: 'C' })}
            />
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-[var(--ink-muted)]">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="font-bold text-[var(--ink-primary)]">
                {activeRack ? `${activeRack.name} · ${activeRack.location}` : '42U COMMISSIONING BAY'}
              </span>

              {/* Grab (G) vs. Move (M) KiCad/Blender Mode Toggle */}
              <div
                role="group"
                aria-label="Chassis drag mode"
                className="inline-flex items-center rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-inset)] p-0.5"
              >
                <button
                  type="button"
                  data-testid="btn-mode-grab"
                  onClick={() => setMoveMode('grab')}
                  aria-pressed={moveMode === 'grab'}
                  title="Grab (G): Dragging a chassis keeps all power cables attached"
                  className={`cursor-pointer rounded-[8px] px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
                    moveMode === 'grab'
                      ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  Grab (G)
                </button>
                <button
                  type="button"
                  data-testid="btn-mode-move"
                  onClick={() => setMoveMode('move')}
                  aria-pressed={moveMode === 'move'}
                  title="Move (M): Detach power cables before moving chassis to a new U-slot"
                  className={`cursor-pointer rounded-[8px] px-1.5 py-0.5 text-[9.5px] font-semibold transition-colors ${
                    moveMode === 'move'
                      ? 'bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink-primary)]'
                  }`}
                >
                  Move (M)
                </button>
              </div>

              {/* One-Key Auto-Patch (O) Action */}
              <button
                type="button"
                data-testid="btn-auto-patch"
                disabled={!selectedDeviceId}
                onClick={() => autoPatchSelectedDevice()}
                title="One-Key Auto-Patch (O): Route selected server PSUs to nearest compatible, phase-balanced sockets"
                className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2 py-0.5 text-[9.5px] font-semibold text-[var(--ink-primary)] transition-colors hover:border-[var(--ink-primary)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                Auto-Patch (O)
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="hidden items-center gap-3 md:flex">
                {(['L1', 'L2', 'L3'] as const).map((ph) => (
                  <span key={ph} className="inline-flex items-center gap-1.5 text-[var(--ink-primary)]">
                    <PhasePatternSwatch phase={ph} className="h-2 w-4 shrink-0" />
                    <span className="font-semibold">{ph}</span>
                  </span>
                ))}
              </div>

              <button
                type="button"
                data-testid="btn-toggle-cables"
                onClick={() => setExpandAllCables(!expandAllCables)}
                aria-pressed={expandAllCables}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                  expandAllCables
                    ? 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                    : 'border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--ink-primary)] hover:border-[var(--ink-primary)]'
                }`}
              >
                <Cable className="h-3 w-3" aria-hidden="true" />
                {expandAllCables ? 'All Cables Expanded' : 'Bundled · Expand All'}
              </button>
            </div>
          </div>

          {lastBalanceDiff && (
            <div
              data-testid="autobalance-diff-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--ink-primary)] bg-[var(--bg-surface)] px-3 py-1.5 font-mono text-[11px] tabular-nums text-[var(--ink-primary)]"
            >
              <div className="flex items-center gap-2">
                <PhaseBalanceIcon className="h-3.5 w-3.5 shrink-0" />
                <span className="rounded-[6px] bg-[var(--btn-solid-bg)] px-1.5 py-0.5 text-[9.5px] font-bold text-[var(--btn-solid-ink)]">
                  AUTO-BALANCE DIFF
                </span>
                <span>
                  Unbal {lastBalanceDiff.beforeUnbalancePct.toFixed(1)}% →{' '}
                  <strong>{lastBalanceDiff.afterUnbalancePct.toFixed(1)}%</strong>
                </span>
                <span className="text-[var(--ink-muted)]">·</span>
                <span>{lastBalanceDiff.cordsMoved} cord(s) rerouted (highlighted)</span>
              </div>
              <div className="flex items-center gap-2">
                {canUndo && (
                  <button
                    type="button"
                    onClick={undo}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-[8px] border border-[var(--border-strong)] bg-[var(--bg-surface-alt)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-primary)] hover:border-[var(--ink-primary)]"
                  >
                    <Undo2 className="h-3 w-3" aria-hidden="true" />
                    Undo
                  </button>
                )}
                <button
                  type="button"
                  onClick={clearBalanceDiff}
                  aria-label="Dismiss Auto-Balance diff highlight"
                  className="flex h-5 w-5 cursor-pointer items-center justify-center rounded-[8px] text-[var(--ink-muted)] hover:bg-[var(--bg-inset)] hover:text-[var(--ink-primary)]"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            </div>
          )}

          {keyboardPatch && (
            <div
              role="status"
              data-testid="keyboard-patch-banner"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] px-3 py-1.5 font-mono text-[11px] text-[var(--btn-solid-ink)]"
            >
              <div className="flex items-center gap-2">
                <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Keyboard Patch:{' '}
                  <strong>
                    {keyboardPatch.deviceLabel} {keyboardPatch.feed}
                    {keyboardPatch.cordIndex + 1} ({keyboardPatch.plug})
                  </strong>{' '}
                  — Use Arrow keys on PDU {keyboardPatch.feed} sockets &amp; press Enter to patch,
                  Esc to cancel
                </span>
              </div>
              <button
                type="button"
                onClick={() => setKeyboardPatch(null)}
                className="cursor-pointer rounded-[8px] border border-current/40 px-2 py-0.5 text-[10px] font-semibold hover:opacity-80"
              >
                Cancel (Esc)
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-1 items-start justify-center px-3 py-2.5 lg:px-5">
          <div
            ref={stageRef}
            className="relative grid w-full max-w-[1200px] min-w-[780px] grid-cols-[246px_minmax(320px,1fr)_246px] items-stretch gap-x-10 xl:grid-cols-[262px_minmax(360px,468px)_262px] xl:gap-x-14"
          >
            <PduColumn
              pdu={evaluation.pduA}
              isSelected={selected?.kind === 'pdu' && selected.side === 'A'}
              occupiedSockets={occupiedSockets}
              activeDrag={activeDrag}
              keyboardPatch={keyboardPatch}
              hoverValidation={hoverValidation}
              hoveredDeviceId={hoveredDeviceId}
              selectedDeviceId={selectedDeviceId}
              onSelectPdu={() => selectEntity({ kind: 'pdu', side: 'A' })}
              onToggleBranchTrip={(bId) => toggleManualBranchTrip('A', bId)}
              onStartDragFromSocket={startCableDrag}
              onKeyboardSocketActivate={handleKeyboardSocketActivate}
              onStartKeyboardPatchFromSocket={startKeyboardPatch}
              onCancelKeyboardPatch={() => setKeyboardPatch(null)}
            />

            <Cabinet42U
              devices={devices}
              evaluation={evaluation}
              occupiedU={occupiedU}
              devEvalById={devEvalById}
              selectedDeviceId={selectedDeviceId}
              hoveredDeviceId={hoveredDeviceId}
              activeDrag={activeDrag}
              keyboardPatch={keyboardPatch}
              draggingRackItem={draggingRackItem}
              hoverUSlot={hoverUSlot}
              slotDropValid={slotDropValid}
              uNumbering={settings.uNumbering}
              onSetHoverUSlot={setHoverUSlot}
              onDropOnUSlot={handleDropOnUSlot}
              onStartMoveDevice={(instanceId, uHeight) =>
                setDraggingRackItem({ kind: 'move', instanceId, uHeight })
              }
              onEndDrag={() => {
                setDraggingRackItem(null);
                setHoverUSlot(null);
              }}
              onHoverDevice={setHoveredDeviceId}
              onSelectDevice={(instanceId) => selectEntity({ kind: 'device', instanceId })}
              onStartCableDrag={startCableDrag}
              onStartKeyboardPatch={startKeyboardPatch}
            />

            <PduColumn
              pdu={evaluation.pduB}
              isSelected={selected?.kind === 'pdu' && selected.side === 'B'}
              occupiedSockets={occupiedSockets}
              activeDrag={activeDrag}
              keyboardPatch={keyboardPatch}
              hoverValidation={hoverValidation}
              hoveredDeviceId={hoveredDeviceId}
              selectedDeviceId={selectedDeviceId}
              onSelectPdu={() => selectEntity({ kind: 'pdu', side: 'B' })}
              onToggleBranchTrip={(bId) => toggleManualBranchTrip('B', bId)}
              onStartDragFromSocket={startCableDrag}
              onKeyboardSocketActivate={handleKeyboardSocketActivate}
              onStartKeyboardPatchFromSocket={startKeyboardPatch}
              onCancelKeyboardPatch={() => setKeyboardPatch(null)}
            />

            <PatchCableOverlay
              width={coords.width}
              height={coords.height}
              bundles={bundles}
              cables={cables}
              activeDrag={activeDrag}
              liveDragPath={liveDragPath}
              hoverValidation={hoverValidation}
              onToggleDeviceBundle={toggleDeviceBundle}
            />

            {activeDrag && (
              <div
                style={{
                  left: Math.min(coords.width - 250, Math.max(8, activeDrag.pointerX + 14)),
                  top: Math.max(8, activeDrag.pointerY - 36),
                }}
                className={`pointer-events-none absolute z-30 max-w-[280px] rounded-[8px] border px-2.5 py-1 font-mono text-[10px] font-semibold ${
                  hoverValidation
                    ? hoverValidation.valid
                      ? hoverValidation.willTrip
                        ? 'border-[var(--warn-border)] bg-[var(--warn-badge-bg)] text-[var(--warn-badge-ink)]'
                        : 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                      : 'border-[var(--fault-border)] bg-[var(--fault-badge-bg)] text-[var(--fault-badge-ink)]'
                    : 'border-[var(--btn-solid-bg)] bg-[var(--btn-solid-bg)] text-[var(--btn-solid-ink)]'
                }`}
              >
                {hoverValidation
                  ? `${hoverValidation.valid ? (hoverValidation.willTrip ? '! ' : '') : '× '}${hoverValidation.reason}`
                  : `Patching ${activeDrag.deviceLabel} ${activeDrag.feed}${activeDrag.cordIndex + 1} (${activeDrag.plug}) → Drop on PDU ${activeDrag.feed}`}
              </div>
            )}
          </div>
        </div>

        {dragRejectionToast && (
          <div
            role="alert"
            className="fixed bottom-16 left-1/2 z-50 flex -translate-x-1/2 items-center gap-2 rounded-[8px] border border-[var(--fault-border)] bg-[var(--fault-badge-bg)] px-3 py-1.5 font-mono text-xs font-semibold text-[var(--fault-badge-ink)]"
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>× {dragRejectionToast}</span>
          </div>
        )}
      </div>
    </div>
  );
}
