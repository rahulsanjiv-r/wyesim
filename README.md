# wyesim — [Try the Live Demo →](https://rahulsanjiv-r.github.io/wyesim/)

**A deterministic 3-phase PDU cascading trip failover and CSP auto-balance simulator for high-density AI data center commissioning (15–50 kW).**

[![Live Demo](https://img.shields.io/badge/Live_Demo-rahulsanjiv--r.github.io%2Fwyesim-111111.svg)](https://rahulsanjiv-r.github.io/wyesim/)
[![License: Apache-2.0](https://img.shields.io/badge/Code-Apache--2.0-111111.svg)](./LICENSE)
[![Data License: CDLA-Permissive-2.0](https://img.shields.io/badge/Catalog-CDLA--Permissive--2.0-333333.svg)](./LICENSE-DATA)
[![NEC 210.20(A)](https://img.shields.io/badge/NEC-210.20(A)_80%25-111111.svg)](#electrical-standards-enforced)
[![NEMA MG-1](https://img.shields.io/badge/NEMA-MG--1_1%25_V--Unbal-333333.svg)](#electrical-standards-enforced)
[![Pure Monochrome HMI](https://img.shields.io/badge/UI-Pure_Monochrome-111111.svg)](./DESIGN.md)

**[Try the live demo](https://rahulsanjiv-r.github.io/wyesim/)** - runs entirely in your browser, nothing to install.

![wyesim demo: clicking Feed A Loss trips a 3-phase PDU branch breaker red, then sub-50ms CSP Auto-Balance reroutes patch cords to 0 trips](docs/images/wyesim-demo.gif)

<sub>Static screenshots: [Dark](docs/images/wyesim-workbench-dark.png) · [Light](docs/images/wyesim-workbench-light.png)</sub>

Planning a high-density AI rack and not sure it survives losing a feed? `wyesim` replaces error-prone rack power spreadsheets with a physical 42U commissioning bay, keyed IEC C13/C15/C19/C21 drag-to-plug patching, iterative multi-wave N-1 cascading breaker trip simulation, exact 208V Delta phasor math, real 3-Feed N+1 (`2+2+2` PDU C) modeling, and a sub-50 ms Constraint Satisfaction Problem (CSP) phase auto-balancer.

---

## Electrical Standards Enforced

| Standard / Physics Domain | Deterministic Implementation |
| :--- | :--- |
| **Apparent RMS Current** | $I_{\text{cord}} = P / (V_{\text{L-N}} \times \text{PF})$ across 415V NA (240V L-N), 400V IEC (230V L-N), and 208V 3-Phase Delta (208V L-L) |
| **NEC 210.20(A) Continuous Rating** | Strict 80% continuous branch limit (16.0A on 20A breakers) and 40% 2N headroom ceiling, never double-derated |
| **Iterative Cascading Trips** | `while (true)` fixed-point convergence loop propagating multi-wave breaker overloads and secondary failover transfers |
| **Breaker Ambient Derating** | Hydraulic-magnetic (UL 489) stays $1.0\times$ across hot-aisle temperatures; legacy thermal-magnetic derates to $0.85\times$ at 55°C (13.6A) |
| **Wye Neutral + 3rd Harmonics** | Vector fundamental neutral $I_F = \sqrt{I_A^2+I_B^2+I_C^2-I_AI_B-I_BI_C-I_CI_A}$ combined with additive zero-sequence triplen harmonics $I_{3N} = I_{3A}+I_{3B}+I_{3C}$ |
| **208V 3-Phase Delta Phasors** | Exact line-to-line phasor sums ($`\lvert\vec{I}_{L1}\rvert = \sqrt{I_{AB}^2 + I_{CA}^2 + I_{AB}I_{CA}}`$, etc.) with forced $`I_N = 0.0\text{A}`$ and $`I_{3N} = 0.0\text{A}`$ |
| **NEMA MG-1 vs. PDU Unbalance** | Separate 1.0% facility voltage unbalance gate (NEMA MG-1) and 15% warn / 20% critical PDU current unbalance thresholds |
| **Server Failover State Machine** | Models NVIDIA DGX H100 hard shutdown (<4 PSUs), Dell XE9680 GPU Power Brake (35% draw), OCP Cold Redundancy (0.0A standby), and physical 3-Feed N+1 (PDUs A, B, C in 2+2+2 wiring) |

---

## Quickstart

### Run the Interactive 42U Workbench
```bash
git clone https://github.com/rahulsanjiv-r/wyesim.git
cd wyesim
npm install
npm run dev
```

### Run Headless GitOps Rack Audit CLI
```bash
# Audit default demo rack under symmetric Feed A / Feed B N-1 loss
npm run wyesim:check

# Auto-balance under 3-Feed N+1 (2+2+2 PDU C) and verify 0 trips & 0 shutdowns
npm run wyesim:check -- --balance --3-feed

# Audit a custom exported rack JSON snapshot
npm run wyesim:check -- ./wyesim-rack-config.json
```

### Run Deterministic Physics & Catalog Tests
```bash
npm test
npm run catalog:validate
npm run lint
```

---

## Open-Source Hardware Catalog

All verified hardware SKUs live in `/catalog/servers/*.json` and `/catalog/pdus/*.json` under **CDLA-Permissive-2.0** and serve as the single source of truth for the workbench, physics engine, and CLI. Every catalog PR must pass `npm run catalog:validate`, enforcing:
- `schemaVersion: "1.0"` backward-compatible version sentinel
- Mandatory `datasheet_url` citation (`https://`)
- Strict IEC plug/receptacle and failover behavior enums

See [CONTRIBUTING.md](./CONTRIBUTING.md), [SECURITY.md](./SECURITY.md), and [DESIGN.md](./DESIGN.md).

---

## Engineering & Legal Disclaimer

`wyesim` is provided strictly as a pre-commissioning electrical modeling and educational planning tool under the Apache-2.0 license. Simulation outputs do **not** constitute stamped electrical engineering drawings and do not replace review by a licensed Professional Engineer (PE), compliance verification against local NEC/IEC authorities having jurisdiction (AHJ), or physical commissioning load-bank testing.
