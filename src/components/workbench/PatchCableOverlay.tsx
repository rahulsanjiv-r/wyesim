import React from 'react';
import { motion } from 'motion/react';
import { Phase } from '../../types/power';
import { ActiveCableDrag, SocketHoverValidation } from '../PduColumn';
import {
  computeBundleStrokeWidth,
  computeCableStrokeWidth,
  PHASE_VISUAL,
} from '../../utils/phaseStyle';

export interface CableRenderItem {
  key: string;
  deviceId: string;
  feed: 'A' | 'B';
  phase: Phase;
  amps: number;
  d: string;
  offline: boolean;
  tripped: boolean;
  mismatchOrCollision: boolean;
  standby: boolean;
  survivingPulsing: boolean;
  focused: boolean;
  recentlyMoved: boolean;
}

export interface BundleRenderItem {
  key: string;
  deviceId: string;
  deviceLabel: string;
  feed: 'A' | 'B';
  cordCount: number;
  totalAmps: number;
  d: string;
  offline: boolean;
  standby: boolean;
}

interface PatchCableOverlayProps {
  width: number;
  height: number;
  bundles: BundleRenderItem[];
  cables: CableRenderItem[];
  activeDrag: ActiveCableDrag | null;
  liveDragPath: string | null;
  hoverValidation: SocketHoverValidation | null;
  onToggleDeviceBundle: (deviceId: string) => void;
}

export function PatchCableOverlay({
  width,
  height,
  bundles,
  cables,
  activeDrag,
  liveDragPath,
  hoverValidation,
  onToggleDeviceBundle,
}: PatchCableOverlayProps) {
  if (width <= 0 || height <= 0) return null;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-20 overflow-visible"
    >
      {/* Bundled-by-Default Clickable Cable Trunks — Stroke Thickness Reflects Total Amperage */}
      {bundles.map((bundle) => {
        const trunkColor = bundle.offline
          ? 'var(--fault-stroke)'
          : bundle.standby
          ? 'var(--ink-subtle)'
          : 'var(--ink-secondary)';
        const trunkWidth = computeBundleStrokeWidth(bundle.totalAmps, bundle.cordCount);
        return (
          <g
            key={bundle.key}
            data-testid={`bundle-${bundle.deviceId}-${bundle.feed}`}
            className="pointer-events-auto cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onToggleDeviceBundle(bundle.deviceId);
            }}
          >
            <title>
              {`${bundle.deviceLabel} Feed ${bundle.feed} bundle (${bundle.cordCount} cords · ${bundle.totalAmps.toFixed(1)}A) — click to fan out individual branches`}
            </title>
            <path d={bundle.d} fill="none" stroke="transparent" strokeWidth={14} />
            <motion.path
              d={bundle.d}
              animate={{ d: bundle.d }}
              transition={{
                type: 'spring',
                stiffness: 260,
                damping: 28,
                mass: 0.8,
              }}
              fill="none"
              stroke={trunkColor}
              strokeWidth={trunkWidth}
              strokeOpacity={bundle.offline ? 0.55 : bundle.standby ? 0.35 : 0.48}
              strokeDasharray={bundle.offline ? '4 4' : bundle.standby ? '2 3' : undefined}
              strokeLinecap="butt"
            />
          </g>
        );
      })}

      {/* Expanded Individual Branch Patch Cords: L1 Solid · L2 Dashed · L3 Dotted + Amperage Weight */}
      {cables.map((cable) => {
        const phaseSpec = PHASE_VISUAL[cable.phase];
        const isFault = cable.tripped || cable.mismatchOrCollision;

        const strokeColor =
          cable.offline || isFault
            ? 'var(--fault-stroke)'
            : cable.standby
            ? 'var(--ink-subtle)'
            : phaseSpec.colorVar;

        const strokeWidth = computeCableStrokeWidth(cable.amps, {
          focused: cable.focused,
          tripped: isFault,
          recentlyMoved: cable.recentlyMoved,
          offline: cable.offline,
        });

        const strokeOpacity = isFault
          ? 0.96
          : cable.offline
          ? 0.45
          : cable.standby
          ? 0.5
          : cable.focused
          ? 0.94
          : 0.45;

        const dashArray = cable.offline
          ? '3 6'
          : cable.standby
          ? '1.5 3.5'
          : phaseSpec.dashArray;

        return (
          <g key={cable.key}>
            <motion.path
              d={cable.d}
              animate={{ d: cable.d }}
              transition={{
                type: 'spring',
                stiffness: 260,
                damping: 28,
                mass: 0.8,
              }}
              fill="none"
              stroke={strokeColor}
              strokeWidth={strokeWidth}
              strokeOpacity={strokeOpacity}
              strokeDasharray={dashArray}
              strokeLinecap="butt"
            />
            {cable.recentlyMoved && !cable.offline && !isFault && (
              <motion.path
                d={cable.d}
                animate={{ d: cable.d }}
                transition={{
                  type: 'spring',
                  stiffness: 260,
                  damping: 28,
                  mass: 0.8,
                }}
                fill="none"
                stroke="var(--bg-surface)"
                strokeWidth={Math.max(1.0, strokeWidth * 0.42)}
                strokeOpacity={0.9}
                strokeDasharray="5 5"
                strokeLinecap="butt"
                className="edge-surviving-pulse"
              />
            )}
            {cable.survivingPulsing && (
              <motion.path
                d={cable.d}
                animate={{ d: cable.d }}
                transition={{
                  type: 'spring',
                  stiffness: 260,
                  damping: 28,
                  mass: 0.8,
                }}
                fill="none"
                stroke="var(--bg-surface)"
                strokeWidth={Math.max(1.0, strokeWidth * 0.44)}
                strokeOpacity={0.85}
                strokeLinecap="butt"
                className="edge-surviving-pulse"
              />
            )}
          </g>
        );
      })}

      {/* Live Interactive Drag-to-Plug Patch Cord */}
      {activeDrag && liveDragPath && (
        <path
          d={liveDragPath}
          fill="none"
          stroke={
            hoverValidation
              ? hoverValidation.valid
                ? 'var(--ink-primary)'
                : 'var(--fault-stroke)'
              : 'var(--ink-primary)'
          }
          strokeWidth={2.8}
          strokeDasharray={
            hoverValidation?.valid === false
              ? '3 3'
              : hoverValidation?.willTrip
              ? '7 3'
              : undefined
          }
          strokeLinecap="butt"
        />
      )}
    </svg>
  );
}
