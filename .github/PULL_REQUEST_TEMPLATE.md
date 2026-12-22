## Summary
<!-- Describe what this PR changes and why. Link any related issue(s). -->

Closes #

## Type of Change
- [ ] Hardware catalog addition (`/catalog/servers/` or `/catalog/pdus/`)
- [ ] Physics engine fix or enhancement (`src/engine/`)
- [ ] UI / ISA-101 HMI craft improvement (`src/components/`)
- [ ] CLI, telemetry adapter, or edge API (`scripts/`, `functions/`)
- [ ] Documentation, CI, or governance

## Verification Checklist
- [ ] `npm run lint` passes with zero errors
- [ ] `npm test` passes (and new unit tests added for physics/solver changes)
- [ ] `npm run catalog:validate` passes (with valid `schemaVersion: "1.0"` and `https://` `datasheet_url` for any catalog additions)
- [ ] `npm run build` succeeds cleanly

## Screenshots (UI Changes Only)
<!-- Attach before/after screenshots in both ISA-101 Light and Anodized Carbon Dark themes if applicable. -->

## License Confirmation
- Code changes are contributed under **Apache-2.0** (`LICENSE`).
- Hardware catalog data under `/catalog/**` is contributed under **CDLA-Permissive-2.0** (`LICENSE-DATA`).
