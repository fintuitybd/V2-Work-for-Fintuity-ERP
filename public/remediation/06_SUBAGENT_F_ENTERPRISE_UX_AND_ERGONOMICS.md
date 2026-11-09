# SUBAGENT F EXECUTION PROMPT — ENTERPRISE KEYBOARD UX, BULK ACTIONS, GUIDED MODE & MOJIBAKE CLEANUP
**Assigned Remediation Items:** `REM-P4-01`, `REM-P4-02`, `REM-P4-03`, `REM-P4-04`, `REM-P4-05`, `REM-P4-06`  
**Target Models:** Gemini 3.8 Flash / DeepSeek v4.1 Flash  
**Exclusive Migration Numbers:** None (Frontend & Client API Layer Only)  

---

## COPY-PASTE PROMPT FOR SUBAGENT F

```markdown
You are Subagent F working on the Fintuity Accounting Suite (`ledgervault`) repository.
Follow every instruction in this prompt literally.

### CRITICAL GUARDRAILS (READ FIRST — DO NOT VIOLATE)
1. **Design System Purity (`tests/design-system-purity.test.ts`):**
   - Only use Quiet Ledger classes (`.ql-card`, `.ql-table`, `.ql-input`, `.ql-select`, `.ql-btn`, `.ql-btn-primary`, `.ql-btn-secondary`, `.ql-badge`, `.ql-mono`) and semantic tokens (`text-ql-ink`, `bg-ql-surface`, `border-ql-border`).
   - Do NOT introduce forbidden raw Tailwind palette classes (like `bg-blue-500` or `text-purple-600`) in `src/pages/`! Always run `npx vitest run tests/design-system-purity.test.ts` after editing UI files.
2. **File Boundary:** Only edit `src/pages/ledger/JournalComposer.tsx`, `src/pages/ledger/JournalDetail.tsx`, `src/pages/sales/InvoiceFormPanel.tsx`, `src/pages/sales/SalesPage.tsx`, `src/pages/sales/DocumentDetailPanel.tsx`, `src/pages/purchases/PurchaseDetailPanel.tsx`, `src/pages/tables/TableControls.tsx`, and `src/preferences/AppPreferences.tsx`.

---

### TASK 1 (REM-P4-04): FIX UTF-8 MOJIBAKE (`Â·`) IN SALES MODULE

Replace every corrupted `Â·` sequence with a clean Unicode middle dot `·` (`\u00B7`) in:
1. **`src/pages/sales/SalesPage.tsx`:**
   - Line 225: `BDT · {L('poisha precision', 'পয়সা নির্ভুলতা')}`
   - Line 249: `{policy.pack.version} · {policy.approval?.reviewerName ?? policy.pack.reviewer}`
2. **`src/pages/sales/InvoiceFormPanel.tsx`:**
   - Line 132: `label: \`\${entry.documentNo ?? entry.id} · \${entry.partyNameEn} · \${entry.grossBdt} BDT\``
   - Line 547: `<option key={party.id} value={party.id}>{party.code} · {party.nameEn}</option>`
   - Line 559: `<option key={branch.id} value={branch.id}>{branch.code} · {branch.nameEn}</option>`

---

### TASK 2 (REM-P4-01): PURE KEYBOARD VOUCHER ENTRY GRID & INLINE DIMENSIONS IN `src/pages/ledger/JournalComposer.tsx`

Accountants entering 20-line journals cannot click `<details>` disclosures on every row. Refactor `src/pages/ledger/JournalComposer.tsx`:
1. **Remove the `<details>` disclosure trap:** Render `Party Reference`, `Cost Centre`, and `Line Memo` as direct inline columns in the voucher entry grid (or toggleable globally via a single `"Show Dimensions (Alt+D)"` switch that stays open across all rows).
2. **Typeahead Account Combobox:** Add a fast filterable search input / datalist or keyboard-navigable account selector so typing `"1110"` or `"Bank"` immediately filters the 250+ Chart of Accounts.
3. **Keyboard Shortcuts:**
   - Pressing `Enter` on the last field (`Memo` or `Credit`) of the last line automatically appends a new journal line and focuses the new row's Account field (`id={`journal-line-account-${index + 1}`}`).
   - Pressing `Alt+B` auto-fills the remaining debit or credit balance on the focused line so the journal balances to `0.00 BDT` in one keystroke!

---

### TASK 3 (REM-P4-06): PERSIST CLIENT IDEMPOTENCY KEYS ACROSS NETWORK RETRIES

Currently, `src/pages/ledger/JournalDetail.tsx`, `src/pages/sales/DocumentDetailPanel.tsx`, and `src/pages/purchases/PurchaseDetailPanel.tsx` call `newIdempotencyKey()` inside the click handler on every click. If a network drop occurs after the server commits and the user clicks "Post" again, a brand-new key is sent, causing `409 JOURNAL_ALREADY_POSTED` instead of a clean `200 OK (replayed: true)` idempotent response!
Fix:
1. Store a stable idempotency key per `(documentId, action)` in a `useRef<Map<string, string>>(new Map())` inside `JournalDetail.tsx`, `DocumentDetailPanel.tsx`, and `PurchaseDetailPanel.tsx`:
   ```typescript
   const idempotencyKeysRef = useRef<Map<string, string>>(new Map());
   function getStableIdempotencyKey(targetId: string, action: string): string {
     const cacheKey = `${targetId}:${action}`;
     const existing = idempotencyKeysRef.current.get(cacheKey);
     if (existing) return existing;
     const created = newIdempotencyKey();
     idempotencyKeysRef.current.set(cacheKey, created);
     return created;
   }
   ```
2. Clear the cached key ONLY when the user intentionally switches to a different document or when a draft's financial fields are edited.

---

### TASK 4 (REM-P4-02 & REM-P4-03): MULTI-SELECT BULK ACTIONS & FUNCTIONAL GUIDED MODE HELPERS

1. **Multi-Select Bulk Table Bar (`src/pages/tables/TableControls.tsx`):**
   - Export a reusable `<BulkActionBar selectedCount={...} onClear={...} actions={[...]} />` component styled with `.ql-card` that appears when 1 or more draft/submitted rows are checked in `JournalList`, `DocumentListPanel` (Sales), or `PurchaseListPanel` (Purchases), allowing controllers to **Bulk Submit**, **Bulk Approve**, or **Export Selected CSV** in one click.
2. **Wire `.guided-only` Helper Callouts in Production Screens:**
   - In `JournalComposer.tsx`, `InvoiceFormPanel.tsx`, `PurchaseFormPanel.tsx`, and `ReceiptsPanel.tsx`, add a `<div className="guided-only ql-alert ql-alert-info mb-4 text-[13px]">` plain-language banner explaining the accounting impact in simple English and Bangla (e.g., *"Guided Mode: Recording a sales invoice automatically updates Customer Receivables (1210), Output VAT (2120), and Mushak 6.3."*). When the user switches to `PRO` mode in `AppPreferences`, the existing CSS rule `[data-mode='PRO'] .guided-only { display: none; }` automatically hides these banners for maximum screen density!

---

### VERIFICATION COMMANDS FOR SUBAGENT F
Run:
1. `npm run typecheck`
2. `npm run lint`
3. `npx vitest run tests/design-system-purity.test.ts tests/localization.test.ts tests/table-controls.test.ts tests/render-smoke.test.ts`
```
