# Support

## Getting Help

- **Hardware Requests (New Servers / PDUs):** Open a **Hardware Catalog Request** issue with an official manufacturer datasheet URL (`https://`).
- **Electrical Math or Standards Questions:** Open a **Physics Bug** issue citing the relevant NEC, IEC, NEMA, or UL 489 clause and an exported rack JSON snapshot.
- **Integrations & Features:** Open a **Feature / Integration Request** issue (e.g., NetBox/Nautobot import-export, SNMP/Redfish telemetry adapters, CLI output formats).
- **Security Issues:** Do **not** open a public issue. Follow [`SECURITY.md`](./SECURITY.md) to report privately via GitHub Security Advisories.

## Quick Self-Hosting Notes

- **Cloudflare Pages:** Connect the repository with build command `npm run build` and output directory `dist`. Everything runs 100% client-side with zero backend secrets required.
- **Local Development:** Run `npm install && npm run dev`.
- **Headless CLI Audit:** Run `npm run wyesim:check -- --balance --3-feed` or pass any exported rack JSON snapshot.
