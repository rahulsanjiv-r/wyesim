# Security Policy

## Supported Versions

`wyesim` actively provides security fixes for the `main` branch and the latest `1.x` release.

| Version | Supported |
| :--- | :--- |
| `main` / `1.x` | Yes |
| `< 1.0` | No |

## Reporting a Vulnerability

Please **do not** open a public GitHub issue for security vulnerabilities, supply-chain findings, XSS/parsing issues, or secret-handling flaws.

1. Report privately via **GitHub Security Advisories** (**Security -> Advisories -> Report a vulnerability**).
2. Include a minimal reproduction, affected file path(s), and impact assessment.
3. Maintainers acknowledge reports within **48 hours** and target a verified patch within **7 days** for critical or high-severity issues.

## Scope & Architecture Security Posture

- **Client-Side Deterministic Physics:** All electrical modeling, cascading trip calculations, and CSP phase auto-balancing run locally in the browser or CLI with zero outbound telemetry.
- **OpenSSF Supply-Chain Baseline:**
  - All GitHub Actions workflows pin third-party actions to full 40-character commit SHAs.
  - Workflows declare top-level `permissions: read-all` under the Principle of Least Privilege.
  - Dependabot monitors npm and GitHub Actions updates weekly.
  - Production Cloudflare Pages deployments ship strict HTTP security headers (`public/_headers`).
