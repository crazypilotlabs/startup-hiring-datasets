# Backdoor AI Open Startup Hiring Datasets

Auto-synced, public, machine-readable CSV datasets of verified startups hiring right now — maintained by [Backdoor AI](https://backdoorai.app).

Last refreshed: **2026-12-31**

## Datasets

| Dataset | Startups | Interactive Explorer |
| --- | ---: | --- |
| [US E-Verify, H-1B & PERM Startups Hiring](./us-everify-h1b-startups-hiring/README.md) | 4,655 | [Visa Check](https://backdoorai.app/visa-check) · [H-1B Startups](https://backdoorai.app/h1b-startups) |
| [Remote Startups Hiring from India](./remote-startups-hiring-from-india/README.md) | 507 | [Remote SWE Jobs Open to India](https://backdoorai.app/remote-jobs/india/software-engineer) |
| [Recently Funded Startups Hiring](./recently-funded-startups-hiring/README.md) | 472 | [Funded Startups Hiring](https://backdoorai.app/funding) |

## Methodology & Data Provenance

Every row in this repository is built exclusively from public, verifiable sources:
- **Visa & Sponsorship History**: USCIS H-1B Employer Data Hub, U.S. Department of Labor (DOL) LCA & PERM disclosure datasets, and DHS E-Verify public employer enrollment records. Universities, hospitals, government agencies, staffing firms, and mega-cap incumbents are explicitly excluded.
- **Remote & Funded Hiring**: Public employer ATS career pages (Greenhouse, Ashby, Lever, Workable, etc.) and public press funding announcements.
- **Zero Private Data**: This repository NEVER contains personal email addresses, phone numbers, internal outreach telemetry, or private user data. Every commit is gated by [scripts/verify-privacy.mjs](./scripts/verify-privacy.mjs) and GitHub Actions.

> **Important Visa Note**: Historical USCIS H-1B approvals, DOL LCA/PERM filings, and DHS E-Verify enrollment prove prior sponsorship history and work-authorization eligibility, not a guarantee that every individual open role currently sponsors visas.

## Explore Live on Backdoor AI

- Check any US startup's H-1B, E-Verify, and PERM history: https://backdoorai.app/visa-check
- Browse H-1B sponsoring startups hiring now: https://backdoorai.app/h1b-startups
- Browse remote software engineering roles open to India: https://backdoorai.app/remote-jobs/india/software-engineer
- Track recently funded startups actively hiring: https://backdoorai.app/funding

## License & Attribution

Published under **Creative Commons Attribution 4.0 International (CC BY 4.0)**.
You are free to share and adapt these datasets for research, journalism, or tooling with attribution linking back to [Backdoor AI](https://backdoorai.app).
