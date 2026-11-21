<!-- impeccable:product-schema 1 -->

# Fintuity ERP (Bangladesh)

Bilingual Bangladesh accounting, VAT (Mushak), withholding tax (TDS/VDS), payroll, treasury, and statutory financial reporting ERP built on an integer poisha double-entry general ledger.

## Platform

web

## Users

1. **Accounts Executives (SMEs, F-Commerce & RMG)** — Day-to-day invoicing (Mushak 6.3), supplier bills, TDS/VDS deductions, cash/bank and mobile financial services (bKash, Nagad, Rocket) reconciliation, and monthly payroll runs.
2. **Business Owners & Managing Directors** — Guided, plain-language visibility into cash balances, receivables, payables, and statutory VAT/tax deadlines without accounting jargon.
3. **Multi-Client CA & Tax Practice Firms (Partner Cockpit)** — Partner-level oversight across multiple client entities, consolidated Mushak 9.1 close readiness, withholding schedules, and practice-wide statutory deadline tracking.
4. **CFOs, CFAs & Finance Controllers** — Management accounts, profitability margins, DuPont ROE, liquidity ratios, Income Tax Act 2023 s.163 minimum tax floor schedules, and IFRS 18 statement structuring.
5. **External Auditors & Tax Advisors** — Immutable hash-chained audit trail, direct statement-to-voucher drill-down, and source-ledger verification across statutory registers.

## Core Workflows

- **Single-Ledger Double-Entry Core**: Every transaction posts balanced debits and credits (`Dr = Cr`) before downstream ledgers, statements, VAT registers, and dashboards update.
- **Bangladesh VAT & Mushak Registers**: Sales and purchase capture driving Mushak 6.1, 6.2, 6.2.1, 6.3, 6.6 VDS certificates, and Mushak 9.1 return preparation aligned with Ordinance No. 38 of 2026 (15-day filing cycle).
- **Income Tax Act 2023 Compliance**: TDS/VDS withholding computation, TR-6 challan tracking, AIT deductions, and s.163 minimum tax floor analysis.
- **Treasury & Banking**: Multi-account bank and MFS wallet tracking with CSV statement import and reconciliation.
- **Payroll**: Wage register and AIT TDS withholding structured for Bangladesh Labour (Amendment) Act 2026 requirements.
- **Bilingual Operation & Print**: Instant English (`en`) and Bangla (`bn`) UI switching across screens, ledgers, and printable A4/voucher layouts.

## Non-Negotiable Product Rules

- **Integer BigInt Poisha**: All currency values are stored and computed in integer poisha (`bigint`, `100 poisha = 1 BDT`); floating-point arithmetic is prohibited on monetary values.
- **Single-Ledger Derivation**: Dashboards, KPIs, tax radars, and financial statements must derive solely from posted journal entries in the active tenant's ledger — never invented placeholders in production workspaces.
- **Honest Reporting Labels**: Unaudited period statements must remain explicitly labeled `Management accounts — unaudited` until formally audited.
- **Truthful Claims Only**: Never invent customer logos, testimonials, NBR certifications, physical addresses, or commercial pricing in product or showcase copy.
- **Tenant & Data Governance**: Production ledger routes (`/app/*`) remain strictly separated from sandbox/demo routes, respecting PDPA Act 63 of 2026 and Cyber Security Act 2026 principles.

## Undecided Commercial Details

- Commercial subscription pricing, payment gateway integration, and formal third-party NBR certification declarations remain undecided and must not be stated as finalized in UI copy.
