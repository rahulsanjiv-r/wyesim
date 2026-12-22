import React from 'react';

interface IconProps {
  className?: string;
}

/**
 * ANSI/IEC closed circuit-breaker schematic contact (energized feed / busbar).
 * Replaces generic lightning-bolt icons on power controls.
 */
export function BreakerClosedIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden="true"
    >
      <line x1="1.5" y1="8" x2="5" y2="8" />
      <line x1="11" y1="8" x2="14.5" y2="8" />
      <rect x="4.5" y="6.75" width="2.5" height="2.5" fill="currentColor" stroke="none" />
      <rect x="9" y="6.75" width="2.5" height="2.5" fill="currentColor" stroke="none" />
      <line x1="5.75" y1="8" x2="10.25" y2="8" />
      <path d="M5.5 5.2 A3.5 3.5 0 0 1 10.5 5.2" strokeWidth="1.3" />
    </svg>
  );
}

/**
 * ANSI/IEC open/tripped circuit-breaker schematic contact (isolated feed / fault).
 */
export function BreakerOpenIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden="true"
    >
      <line x1="1.5" y1="9.5" x2="5" y2="9.5" />
      <line x1="11" y1="9.5" x2="14.5" y2="9.5" />
      <circle cx="5.2" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="10.8" cy="9.5" r="1.1" fill="currentColor" stroke="none" />
      <line x1="5.5" y1="9" x2="10.6" y2="4.2" />
    </svg>
  );
}

/**
 * Crisp 16px monochrome 3-bar phase equalizer (three equal vertical bars on a 1px horizontal baseline).
 * Used for Auto-Balance / Row Auto-Balance actions.
 */
export function PhaseBalanceIcon({ className = 'h-4 w-4' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <rect x="2.5" y="3.5" width="2.5" height="8" fill="currentColor" stroke="none" />
      <rect x="6.75" y="3.5" width="2.5" height="8" fill="currentColor" stroke="none" />
      <rect x="11" y="3.5" width="2.5" height="8" fill="currentColor" stroke="none" />
      <line x1="1.5" y1="13.5" x2="14.5" y2="13.5" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}

/**
 * Triplen harmonic / AC waveform oscilloscope symbol (replaces generic Activity icons).
 */
export function HarmonicWaveIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden="true"
    >
      <line x1="1.5" y1="8" x2="14.5" y2="8" strokeWidth="0.9" strokeDasharray="1.5 1.5" opacity="0.5" />
      <path d="M1.5 8 C2.7 3, 4.1 3, 5.2 8 C6.1 12.2, 7.1 12.2, 8 8 C8.9 3.8, 9.9 3.8, 10.8 8 C11.9 13, 13.3 13, 14.5 8" />
    </svg>
  );
}

/**
 * Open 3-Phase Wye (Y) star topology schematic glyph (no enclosing circle).
 */
export function WyeTopologyIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="square"
      className={className}
      aria-hidden="true"
    >
      <line x1="8" y1="8" x2="3" y2="3" />
      <line x1="8" y1="8" x2="13" y2="3" />
      <line x1="8" y1="8" x2="8" y2="14" />
      <rect x="6.75" y="6.75" width="2.5" height="2.5" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * 3-Phase Delta (Δ) schematic glyph.
 */
export function DeltaTopologyIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinejoin="miter"
      className={className}
      aria-hidden="true"
    >
      <polygon points="8,2.5 13.5,12.5 2.5,12.5" />
    </svg>
  );
}

/**
 * Physical DIN-rail / PDU rocker breaker schematic glyph.
 */
export function RockerSwitchIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      className={className}
      aria-hidden="true"
    >
      <rect x="3" y="2" width="10" height="12" rx="1" />
      <rect x="5" y="4" width="6" height="4" fill="currentColor" stroke="none" />
      <line x1="5" y1="11" x2="11" y2="11" strokeWidth="1.2" />
    </svg>
  );
}

/**
 * 42U DCIM rack cabinet schematic glyph (used for NetBox YAML bridge).
 */
export function NetboxRackIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      className={className}
      aria-hidden="true"
    >
      <rect x="2.5" y="1.5" width="11" height="13" rx="0.5" />
      <line x1="2.5" y1="5.5" x2="13.5" y2="5.5" />
      <line x1="2.5" y1="9.5" x2="13.5" y2="9.5" />
      <rect x="4.2" y="3" width="2" height="1.2" fill="currentColor" stroke="none" />
      <rect x="4.2" y="7" width="2" height="1.2" fill="currentColor" stroke="none" />
      <rect x="4.2" y="11" width="2" height="1.2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Archive bundle glyph for Commissioning Diagnostic ZIP export.
 */
export function DiagnosticZipIcon({ className = 'h-3.5 w-3.5' }: IconProps) {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      className={className}
      aria-hidden="true"
    >
      <rect x="2" y="2.5" width="12" height="11" rx="0.5" />
      <line x1="2" y1="6" x2="14" y2="6" />
      <line x1="8" y1="6" x2="8" y2="13.5" strokeDasharray="1.5 1.2" />
      <rect x="6.5" y="8.5" width="3" height="2" fill="currentColor" stroke="none" />
    </svg>
  );
}

/**
 * Geometric monospace lowercase 'wyesim' brand wordmark (Sheet 01 / Mark 04).
 * Pure currentColor vector mark for Light and Dark monochrome surfaces.
 */
export function WyesimWordmark({ className = 'h-6 w-auto' }: IconProps) {
  return (
    <svg
      viewBox="0 0 118 32"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.8"
      strokeLinecap="butt"
      strokeLinejoin="miter"
      role="img"
      aria-label="wyesim"
      className={className}
    >
      {/* w — crisp steep arms with flat baseline valleys and elevated center peak */}
      <path d="M 3.2 9.0 L 5.8 23.4 H 7.1 L 10.1 13.4 H 10.9 L 13.9 23.4 H 15.2 L 17.8 9.0" />
      {/* y — clean diagonal join with crisp horizontal bottom-left descender foot */}
      <path d="M 24.4 9.0 L 30.3 22.8" />
      <path d="M 36.4 9.0 L 28.4 27.5 Q 27.6 29.0 26.0 29.0 H 24.2" />
      {/* e — tall geometric monospaced oval with mid horizontal crossbar */}
      <path d="M 44.6 16.5 H 55.2 V 15.6 C 55.2 12.1 53.0 10.4 49.9 10.4 C 46.7 10.4 44.6 12.4 44.6 16.5 V 17.3 C 44.6 21.4 46.8 23.4 50.1 23.4 C 52.4 23.4 54.0 22.4 55.0 20.9" />
      {/* s — tall geometric monospaced spine matching e height and cadence */}
      <path d="M 74.8 12.8 C 74.0 11.1 72.2 10.4 69.9 10.4 C 66.8 10.4 65.0 11.7 65.0 13.7 C 65.0 15.6 66.6 16.2 70.0 16.8 C 73.4 17.4 75.2 18.2 75.2 20.3 C 75.2 22.4 73.2 23.4 70.0 23.4 C 67.3 23.4 65.4 22.5 64.4 20.8" />
      {/* i — signature monospaced top-left flag serif + straight stem + centered round dot */}
      <path d="M 83.6 10.4 H 90.0 V 24.8" />
      <circle cx="90.0" cy="4.0" r="2.0" fill="currentColor" stroke="none" />
      {/* m — three uniform vertical stems with tight geometric double arches */}
      <line x1="100.4" y1="9.0" x2="100.4" y2="24.8" />
      <path d="M 100.4 13.8 C 101.0 11.4 102.4 10.4 104.2 10.4 C 106.3 10.4 107.6 11.7 107.6 14.2 V 24.8" />
      <path d="M 107.6 13.8 C 108.2 11.4 109.6 10.4 111.4 10.4 C 113.5 10.4 114.8 11.7 114.8 14.2 V 24.8" />
    </svg>
  );
}

