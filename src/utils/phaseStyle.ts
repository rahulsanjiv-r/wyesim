import { Phase } from '../types/power';

export interface PhaseVisualSpec {
  phase: Phase;
  /** CSS custom property reference for stroke / bar fill */
  colorVar: string;
  /** SVG stroke-dasharray pattern for unambiguous monochrome phase coding */
  dashArray?: string;
  /** Short pattern description for accessible legends and tooltips */
  patternLabel: string;
}

/**
 * IEC-inspired monochrome phase differentiation:
 * - L1: Primary ink, solid continuous line
 * - L2: Mid-dark neutral gray, medium dash (7 3.5)
 * - L3: Mid neutral gray, crisp dot/short-dash (2 3)
 */
export const PHASE_VISUAL: Record<Phase, PhaseVisualSpec> = {
  L1: {
    phase: 'L1',
    colorVar: 'var(--phase-l1)',
    dashArray: undefined,
    patternLabel: 'Solid',
  },
  L2: {
    phase: 'L2',
    colorVar: 'var(--phase-l2)',
    dashArray: '7 3.5',
    patternLabel: 'Dashed',
  },
  L3: {
    phase: 'L3',
    colorVar: 'var(--phase-l3)',
    dashArray: '2 3',
    patternLabel: 'Dotted',
  },
};

/**
 * Maps individual cord amperage to SVG stroke thickness (1.25px to 3.5px).
 * Higher draw cords render visibly heavier (1.25px standby -> 3.5px peak/overload).
 */
export function computeCableStrokeWidth(
  amps: number,
  options: { focused?: boolean; tripped?: boolean; recentlyMoved?: boolean; offline?: boolean } = {}
): number {
  if (options.offline) return 1.25;
  const clamped = Math.max(0, amps);
  const ampScaled = 1.25 + Math.min(2.25, clamped * 0.125);
  if (options.tripped) return Number(Math.min(3.5, Math.max(2.6, ampScaled + 0.35)).toFixed(2));
  if (options.recentlyMoved) return Number(Math.min(3.5, Math.max(2.3, ampScaled + 0.2)).toFixed(2));
  if (options.focused) return Number(Math.min(3.5, ampScaled + 0.25).toFixed(2));
  return Number(Math.min(3.2, ampScaled).toFixed(2));
}

/**
 * Maps bundled feed trunk total amperage to SVG trunk thickness (px).
 */
export function computeBundleStrokeWidth(totalAmps: number, cordCount: number): number {
  const base = 1.8 + Math.min(1.2, cordCount * 0.3);
  const loadBoost = Math.min(2.4, Math.max(0, totalAmps) * 0.065);
  return Number((base + loadBoost).toFixed(2));
}
