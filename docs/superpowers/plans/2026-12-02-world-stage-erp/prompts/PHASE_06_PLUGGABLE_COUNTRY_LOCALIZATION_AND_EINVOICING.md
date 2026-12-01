# Phase 06 — Pluggable `CountryLocalizationPack` SDK, Global Tax/E-Invoicing & ICU i18n + Arabic RTL

**Target Sessions:** 3 sessions (`4` atomic tasks; checkpoint after Tasks 1 and 2).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md` (Tasks 1–3) / `.agents/skills/erp-workstation-ux/SKILL.md` (Task 4).  
**Prerequisites:** `PHASE_05` marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_06 (Pluggable Country Localization Packs, E-Invoicing & ICU i18n + RTL) using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_06_PLUGGABLE_COUNTRY_LOCALIZATION_AND_EINVOICING.md`.
4. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Preserve 25/25 Bangladesh golden tax vectors when extracting `@fintuity/pack-bd`! Stop cleanly at ~65% context.
```

---

## Task Breakdown

### Task 1: Define `CountryLocalizationPack` SDK & Extract Bangladesh to `@fintuity/pack-bd` (`implementer-pro`)

- **Files:** Create `server/src/localization/types.ts` & `registry.ts` (`CountryLocalizationPack`: COA templates, tax rule engine, withholding engine, e-invoice serializer, statutory report registry, holiday/filing calendar, payroll formula provider); move BD Mushak 4.3/6.1–9.1, ITA 2023, WPPF, `bd_gazetted_holidays`, and BD Labour Act rules behind `server/src/localization/packs/bd/index.ts`; decouple `salesService.ts`, `purchaseService.ts`, `compliance/calendarService.ts`, and `payrollService.ts` to resolve rules via `getLocalizationPack(company.country)`.
- **Verify:** `npm run selfcheck` (25/25 golden vectors PASS) + `npx vitest run server/tests/integration/localizationPackBd.test.ts` _(Session Split Point 1)_.

### Task 2: GCC Localization Pack (`@fintuity/pack-gcc`: KSA ZATCA Phase 2 + UAE VAT & Corporate Tax) (`implementer`)

- **Files:** Create `server/src/localization/packs/gcc/{index,zatcaUbl21,zatcaTlvQr,zatcaCryptoStamp,uaeFafExport}.ts`; create `server/migrations/0048_einvoice_submissions.up.sql` & `.down.sql` (`einvoice_submissions` queue + clearance status + immutable XML/QR archive).
- **Interfaces:** Generates UBL 2.1 XML, ECDSA/X.509 cryptographic stamp, SHA-256 PIH chain, Base64 TLV QR codes, and ZATCA clearance/reporting adapter + UAE FTA Audit File (FAF) export.
- **Verify:** `npx vitest run server/tests/unit/zatcaUblAndQr.test.ts server/tests/integration/einvoiceQueue.test.ts` _(Session Split Point 2)_.

### Task 3: UK/EU (`Peppol BIS 3.0` + HMRC MTD), India (`GST` / IRP e-Invoice) & US (`Sales Tax` + 1099) Packs (`implementer`)

- **Files:** Create `server/src/localization/packs/{euUk,inGst,usTax}/index.ts`; wire pluggable tax-engine adapter (native jurisdiction tables + optional external nexus adapter interface for Avalara/Stripe Tax); expose pack selector in `/app/settings/tax`.
- **Verify:** Golden tax test suites for EU reverse-charge/OSS, UK MTD VAT boxes 1–9, India CGST/SGST/IGST + e-Invoice JSON schema, and US multi-state tax calculation.

### Task 4: ICU Message Catalogs, Localized Server Error Codes & Arabic RTL (`dir="rtl"`) UI (`implementer`)

- **Files:** Create `src/i18n/{catalogs,provider,errorCodes}.ts` (replace scattered inline `L('en','bn')` with typed ICU catalogs starting with `en`, `bn-BD`, `ar-SA`); map server `AppError.code` to localized user-facing messages; verify logical CSS (`ms-*`/`me-*`/`ps-*`/`pe-*`) across Precision OS V3 shell and grids.
- **Phase 06 Gate:** `npm run typecheck` ; `npm test` ; `npm run test:server` ; `npm run selfcheck` ; Browser QA in `en`, `bn-BD`, and `ar-SA` (`dir="rtl"`). Dispatch `final-reviewer`, commit & update `EXECUTION_STATE.md` -> `PHASE_07A`.
