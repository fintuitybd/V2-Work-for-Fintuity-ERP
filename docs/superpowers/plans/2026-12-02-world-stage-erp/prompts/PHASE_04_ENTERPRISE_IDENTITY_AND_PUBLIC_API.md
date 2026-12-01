# Phase 04 — Enterprise Identity (MFA/Passkeys/SSO/SCIM), Custom RBAC, Public OpenAPI v2, Webhooks, PDF/A-3 & OTel

**Target Sessions:** 2–3 sessions (`4` atomic tasks; checkpoint after Task 2).  
**Primary Domain Skill:** `.agents/skills/erp-financial-invariants/SKILL.md`  
**Prerequisites:** `PHASE_03` (`3A`, `3B`, `3C`) marked `DONE` in `EXECUTION_STATE.md`.

---

## Ready-to-Paste Session Launch Prompt

```text
Execute PHASE_04 (Enterprise Identity, Public API, Webhooks, PDF/A-3 & Observability) using Superpowers (`subagent-driven-development`).
1. Run `npm run preflight`.
2. Load `.agents/skills/erp-session-orchestrator/SKILL.md` and `.agents/skills/erp-financial-invariants/SKILL.md`.
3. Read `docs/superpowers/plans/2026-12-02-world-stage-erp/EXECUTION_STATE.md` and ONLY `docs/superpowers/plans/2026-12-02-world-stage-erp/prompts/PHASE_04_ENTERPRISE_IDENTITY_AND_PUBLIC_API.md`.
4. Max 1 active implementer + sequential `spec-reviewer` -> `code-reviewer`. Commit and checkpoint `EXECUTION_STATE.md` after every task. Stop cleanly at ~65% context or after Task 2.
```

---

## Task Breakdown

### Task 1: MFA (TOTP + WebAuthn Passkeys), SAML 2.0 / OIDC SSO & SCIM 2.0 (`implementer-pro`)

- **Files:** Create `server/migrations/0042_enterprise_identity_mfa_sso.up.sql` & `.down.sql`; create `server/src/auth/{mfaService,webauthnService,ssoService,scimService}.ts` + `server/src/routes/ssoAndMfa.ts`; update `/app/settings/security` UI.
- **Interfaces:** Mandatory MFA policy toggle per organisation, encrypted TOTP secrets + recovery codes, WebAuthn challenge/verify routes, OIDC/SAML JIT login bound to verified org domains, SCIM `/scim/v2/Users` & `/Groups` bearer-token provisioning.
- **Verify:** `npx vitest run server/tests/integration/enterpriseAuth.test.ts` (cover TOTP enrollment/verify/recovery, forced MFA gate on login, SSO domain spoofing rejection, SCIM deprovisioning revoking active sessions).

### Task 2: Custom Enterprise RBAC Roles & Dimension-Level ABAC (`implementer`)

- **Files:** Create `server/migrations/0043_custom_roles_and_abac.up.sql` & `.down.sql`; update `server/src/auth/permissions.ts` & `server/src/auth/access.ts`; add role builder UI under `/app/settings/team`.
- **Interfaces:** Database-stored custom roles (`roles`, `role_permissions`) inheriting system presets plus optional ABAC scopes (`allowedBranchIds`, `allowedCostCenterIds`, `maxApprovalAmountMinor`).
- **Verify:** `npx vitest run server/tests/integration/customRbacAbac.test.ts` _(Session Split Point — commit & update `EXECUTION_STATE.md`)_.

### Task 3: Public Versioned OpenAPI 3.1 REST API (`/api/v2`), OAuth 2.0 / API Keys & HMAC Webhooks (`implementer`)

- **Files:** Create `server/migrations/0044_api_keys_oauth_webhooks.up.sql` & `.down.sql`; create `server/src/platform/{apiKeyService,webhookService,openapiRegistry}.ts` + `server/src/routes/publicApiV2.ts`; add `pg-boss` webhook delivery worker with exponential backoff + DLQ + HMAC-SHA256 `X-Fintuity-Signature`.
- **Interfaces:** Scoped API tokens (`sales:read`, `journals:write`, etc.) with per-key Postgres rate limiting, auto-generated `/api/v2/openapi.json` spec, and signed webhook events (`invoice.posted`, `payment.received`, `journal.posted`, `period.closed`).
- **Verify:** `npx vitest run server/tests/integration/publicApiAndWebhooks.test.ts`.

### Task 4: Deterministic Server-Side PDF/A-3 Renderer & OpenTelemetry Observability (`implementer`)

- **Files:** Create `server/src/documents/pdfRenderer.ts` (deterministic server PDF/A-3 + embedded XML attachment hook for invoices, vouchers, statements — eliminating `window.print()` reliance); create `server/src/observability/otel.ts` (OpenTelemetry traces, Fastify HTTP latency histograms, DB pool metrics, PII-safe redaction).
- **Phase 04 Gate:** `npm run typecheck` ; `npm run lint` ; `npm test` ; `npm run test:server` ; `final-reviewer`. Commit & update `EXECUTION_STATE.md` -> `PHASE_05`.
