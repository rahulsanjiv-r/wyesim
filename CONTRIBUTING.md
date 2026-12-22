# Contributing to `wyesim`

Thank you for helping make high-density data center power commissioning safer, transparent, and deterministic.

## Quick Local Setup

```bash
npm install
npm run dev
```

Before opening a pull request, run every quality gate locally:

```bash
npm run lint
npm test
npm run catalog:validate
npm run build
```

## Contribution Workflow

1. Fork the repository and create a descriptive branch (`feat/add-h200-catalog`, `fix/delta-phasor-edge`, `docs/netbox-guide`).
2. Read [`DESIGN.md`](./DESIGN.md) before modifying core physics or UI components.
3. Keep PRs focused and well-scoped. If you are making a UI change, include before/after screenshots in both **ISA-101 Light** and **Anodized Carbon Dark** themes.

## Adding Hardware to `/catalog` (Dual-Licensed CDLA-Permissive-2.0)

Community hardware additions under `catalog/servers/*.json` and `catalog/pdus/*.json` are licensed under **CDLA-Permissive-2.0** (see [`LICENSE-DATA`](./LICENSE-DATA)). Every catalog PR must:

- Include `"schemaVersion": "1.0"` (strict additive backward-compatibility contract).
- Include a verifiable manufacturer `"datasheet_url"` starting with `https://`.
- Pass `npm run catalog:validate` with zero errors.
- Also register the import in `src/data/catalogLoader.ts` so the workbench, physics engine, and CLI pick it up automatically.

## Modifying Core Physics (`src/engine/powerEngine.ts`)

Any change to NEC 210.20(A) continuous load ratings, hydraulic-magnetic vs. thermal-magnetic derating curves, Wye neutral 3rd harmonic math, 208V Delta phasor calculations, or OEM server failover state machines **must**:

1. Reference an existing **Physics Bug** issue with standards (NEC/IEC/NEMA/UL 489) or manufacturer datasheet citations.
2. Include deterministic unit tests in `src/engine/powerEngine.test.ts`.

## Licensing of Contributions

- Code contributions are submitted under the **Apache License 2.0** ([`LICENSE`](./LICENSE)).
- Hardware catalog entries under `/catalog/**` are submitted under **CDLA-Permissive-2.0** ([`LICENSE-DATA`](./LICENSE-DATA)).
