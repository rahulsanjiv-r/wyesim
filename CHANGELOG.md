# Changelog

All notable changes to `wyesim` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-22

### Added
- **Deterministic 3-Phase Physics Engine (`src/engine/powerEngine.ts`):**
  - Iterative `while (true)` cascading breaker trip convergence loop with multi-wave fault trace (`cascadeWaves`).
  - Exact unbalanced 208V 3-phase Delta line-conductor phasor math ($|\vec{I}_{L1}| = \sqrt{I_{AB}^2 + I_{CA}^2 + I_{AB}I_{CA}}$) with forced $I_N = 0.0\text{A}$ and $I_{3N} = 0.0\text{A}$.
  - Wye neutral fundamental vector current combined with additive zero-sequence 3rd harmonics ($I_N = \sqrt{I_F^2 + I_{3N}^2}$).
  - Physical 3-Feed N+1 (`PDU C` in `2+2+2` wiring) modeling for 6-PSU AI GPU servers.
  - NEC 210.20(A) 80% continuous branch rating, NEMA MG-1 1.0% facility voltage unbalance gate, and hydraulic-magnetic vs. thermal-magnetic hot-aisle ambient derating.
  - OEM failover state machines: NVIDIA DGX H100 hard shutdown (<4 PSUs), Dell XE9680 GPU Power Brake (35% draw), and Supermicro/OCP Cold Redundancy.
- **CSP Phase Auto-Balancer (`src/engine/autoBalancer.ts`):** Sub-50 ms symmetric Feed A / Feed B / Feed C N-1 balancing solver.
- **ISA-101 Dual-Theme 42U Commissioning Workbench:**
  - Proportional 42U rack (`Cabinet42U.tsx`), SVG drag-to-plug keyed IEC patch cables (`PatchCableOverlay.tsx`), `HardwareCatalogDock.tsx`, and `PduCStrip.tsx`.
  - ISA-101 Light (Warm Lab Grey) and Anodized Carbon Dark themes with `IBM Plex Sans` + `IBM Plex Mono` (`tabular-nums`).
- **Single-Source Hardware Catalog (`/catalog`):** 7 verified servers and 3 verified 3-phase PDUs under CDLA-Permissive-2.0 with JSON Schema validation (`npm run catalog:validate`).
- **Compressed Shareable Rack URLs (`src/utils/urlState.ts`):** `deflate-raw` (`z1.`) URL-safe Base64 encoding.
- **Headless GitOps CLI (`scripts/wyesim-cli.ts`):** `wyesim check` for CI/CD N-1 failover and auto-balance verification.
- **Telemetry Adapter (`src/engine/telemetryAdapter.ts`):** `RaritanCsvTelemetryAdapter` for live PDU CSV and JSON snapshot import.
- **Open-Source Governance & CI:** Apache-2.0 (`LICENSE`) + CDLA-Permissive-2.0 (`LICENSE-DATA`), `SECURITY.md`, Contributor Covenant v2.1 `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `DESIGN.md`, `CITATION.cff`, `SUPPORT.md`, and Playwright + axe-core WCAG AA workflow.
