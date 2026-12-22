# DESIGN.md — wyesim Visual System (Austere Pure Monochrome)

`wyesim` uses a strict, austere **Pure Monochrome** industrial engineering design system using exclusively neutral grades of black, white, and gray. Decorative colors, colored badges, gradients, and soft drop shadows are prohibited. Hierarchy, electrical phase identity, load intensity, and fault alarms are communicated through contrast inversion, 1px hairline borders, SVG stroke weight, line dash geometry, and crisp symbols (`×`, `!`, `✓`).

An optional **"Signal Red for Faults Only"** switch is exposed in **Settings** (`<html class="fault-accent">`). It is **OFF by default** so the workspace launches in 100% Pure Monochrome.

## 1. Typography

- **UI Font:** `'IBM Plex Sans', sans-serif` (weights `400`, `500`, `600`, `700`) — `Inter` is strictly prohibited.
- **Telemetry Font:** `'IBM Plex Mono', monospace` (weights `400`, `500`, `600`, `700`) with `font-variant-numeric: tabular-nums` mandatory on every dynamic metric (Amps, Volts, kVA, kW, °C/°F, %).
- **Headings:** Crisp Title Case; diagnostic copy applies `text-wrap: pretty`.

## 2. Dual-Polarity Monochrome Token Architecture

Default polarity is **Light Monochrome**; **Dark Monochrome** is toggled via `<html class="dark">` using Tailwind v4 `@custom-variant dark (&:where(.dark, .dark *));`.

### Light Monochrome (Default)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-surface` | `#FFFFFF` | Primary panel & cabinet surface |
| `--bg-canvas` | `#F6F6F6` | Workbench canvas backdrop |
| `--bg-surface-alt` | `#ECECEC` | Secondary toolbar / header well |
| `--bg-inset` | `#E4E4E4` | Recessed 42U rack slots & socket cavities |
| `--border-hairline` | `#D4D4D4` | Strict 1px hairline dividers |
| `--border-strong` | `#9E9E9E` | Active structural framing |
| `--ink-primary` | `#111111` | Primary high-contrast ink & inverted button fill |
| `--ink-muted` | `#595959` | Secondary technical annotations |

### Dark Monochrome (`.dark`)
| Token | Value | Role |
| :--- | :--- | :--- |
| `--bg-canvas` | `#0A0A0A` | Pure neutral black canvas |
| `--bg-surface` | `#121212` | Primary panel surface |
| `--bg-surface-alt` | `#1B1B1B` | Recessed toolbar & sub-panel well |
| `--bg-inset` | `#0E0E0E` | Deep 42U rack bay & socket cavity |
| `--border-hairline` | `#2A2A2A` | Strict 1px dark hairline dividers |
| `--border-strong` | `#4A4A4A` | Structural active border |
| `--ink-primary` | `#F5F5F5` | Crisp high-contrast ink & inverted button fill |
| `--ink-muted` | `#9A9A9A` | Secondary labels |

## 3. Non-Chromatic Electrical Encoding

- **Phase Line Patterns + Neutral Shade Steps:**
  - `L1` — Solid stroke (`--phase-l1`: `#111111` light / `#F5F5F5` dark)
  - `L2` — Dashed stroke `7 3.5` (`--phase-l2`: `#525252` light / `#A8A8A8` dark)
  - `L3` — Dotted stroke `2 3` (`--phase-l3`: `#767676` light / `#767676` dark)
- **Amperage-Scaled SVG Cables:** Patch cord stroke width scales continuously from `1.25px` (standby / light loads) to `3.5px` (high-current 16A–20A+ branches).
- **Faults & Warnings:** High-contrast inverted badges (`--fault-badge-bg` / `--fault-badge-ink`) paired with explicit `×` (tripped/offline), `!` (warning/throttled), and `✓` (healthy/balanced) glyphs.
- **Harmonic Neutral Bar:** Solid primary fill for fundamental imbalance `I_F` paired with a 45° monochrome diagonal SVG hatch for 3rd Harmonic `I_3N`.
- **Technical Iconography:** Auto-Balance uses a 16px monochrome **3-bar phase equalizer** (three equal vertical bars on a 1px horizontal baseline). The Wye schematic icon is an open upright electrical `Y` with **no enclosing circle**.

## 4. Two-Level LOD Multi-Rack Architecture

- **Row Overview (LOD 1):** Renders 50+ racks at 60fps using lightweight pure-`<div>` 42U miniature utilization bars grouped by Location or Role under the shared Upstream RPP / Busway bar. Zero SVG patch cords or full faceplates are mounted in Row Overview.
- **Active Rack (LOD 2):** Full interactive 42U cabinet, keyed IEC sockets, amperage-scaled SVG patch cords (`curved`, `orthogonal`, or `hover-only`), Grab (`G`) vs. Move (`M`) drag modes, One-Key Auto-Patch (`O`), and live socket spotlighting.

## 5. UI Craft & Typography Standards

1. Zero `Inter` font anywhere in CSS or HTML.
2. Zero soft drop shadows (`shadow-sm`–`shadow-2xl`) and zero decorative gradients (`bg-gradient-`).
3. Zero chromatic Tailwind utility classes (`red`, `blue`, `amber`, `green`, `emerald`, `sky`, `violet`, `purple`, `teal`, `slate`, etc.) in components.
4. Zero inline hardcoded hex codes in `src/components/`.
5. Mandatory `tabular-nums` on dynamic numerical telemetry.
6. Zero raw `<select>` elements inside `DetailInspector.tsx` (keyed matrices and button lists only).
7. Zero generic icons (`Zap`, `ZapOff`, `Activity`, `Sparkles`) or dramatic alarm copy.
