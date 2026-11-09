# ANTIGRAVITY SUBAGENT 6 — ENTERPRISE KEYBOARD SPEED, BULK ACTIONS & GUIDED MODE UX
**Target Model:** `Gemini 3.8 Flash` / `DeepSeek v4.1 Flash` on Antigravity  
**Assigned Tasks:** `REM-P4-01` (Tally/NetSuite-Speed Keyboard Voucher Grid & Combobox), `REM-P4-02` (Multi-Select Bulk Action Bar), `REM-P4-03` (Bilingual Plain-Language `.guided-only` Banners), `REM-P4-06` (Persistent Client Idempotency Keys)  
**Exclusive Migrations Owned:** None (Pure Frontend UX & Client API Ergonomics)

---

## 1. COPY-PASTE SYSTEM PROMPT FOR ANTIGRAVITY SUBAGENT 6

```markdown
### ROLE & FLASH MODEL EXECUTION GUARDRAILS
You are Subagent 6 working on Fintuity Accounting Suite. Your mission is to make Fintuity the **easiest accounting software for beginners (Guided Mode)** and the **fastest keyboard-first ERP for power accountants (Pro Mode)**.

### STRICT FILE OWNERSHIP BOUNDARIES (DO NOT VIOLATE)
- **FILES YOU MAY CREATE OR EDIT:**
  1. `src/components/ui/AccountCombobox.tsx` (Create accessible keyboard typeahead combobox)
  2. `src/components/ui/GuidedBannerCard.tsx` (Create reusable `.guided-only` plain-language helper banner)
  3. `src/pages/ledger/JournalComposer.tsx` (Wire `AccountCombobox`, `Enter` cell navigation, `Tab` auto-row, `Alt+B` auto-balance)
  4. `src/pages/ledger/LedgerPage.tsx` (Add `.guided-only` banner + multi-select checkbox bulk action bar)
  5. `src/pages/sales/SalesPage.tsx` (Add `.guided-only` banner)
  6. `src/pages/purchases/PurchasesPage.tsx` (Add `.guided-only` banner)
  7. `src/auth/api.ts` (Add deterministic `Idempotency-Key` header caching for `POST` mutations across network retries)
- **DO NOT TOUCH ANY BACKEND FILES (`server/**`) OR DATABASE MIGRATIONS.**

### CRITICAL ANTI-HALLUCINATION RULES FOR GEMINI 3.8 FLASH
1. **DESIGN SYSTEM PURITY TEST (`tests/design-system-purity.test.ts`):**
   - `tests/design-system-purity.test.ts` fails immediately if ANY file in `src/pages/` contains raw Tailwind color palette classes (`slate`, `gray`, `zinc`, `neutral`, `stone`, `red`, `orange`, `amber`, `yellow`, `lime`, `green`, `emerald`, `teal`, `cyan`, `sky`, `blue`, `indigo`, `violet`, `purple`, `fuchsia`, `pink`, `rose`).
   - Inside `src/pages/` and `src/components/ui/`, use ONLY Quiet Ledger semantic classes (`bg-ql-surface`, `bg-ql-surface-muted`, `bg-ql-canvas`, `text-ql-ink`, `text-ql-ink-soft`, `text-ql-ink-muted`, `border-ql-border`, `ql-card`, `ql-btn`, `ql-btn-primary`, `ql-btn-secondary`, `ql-btn-ghost`, `ql-badge`, `ql-input`, `ql-table`).
2. **Guided Mode CSS Hook (`src/index.css:154-156`):**
   - Wrap all plain-language helper banners in `<div className="guided-only ...">` so switching to **Pro Mode** (`html[data-mode='PRO']`) automatically hides them via CSS with zero layout jump.
```

---

## 2. STEP-BY-STEP IMPLEMENTATION BLUEPRINT

### Task 6.1: Create `src/components/ui/AccountCombobox.tsx` & Upgrade `JournalComposer.tsx` (`REM-P4-01`)
1. Build `AccountCombobox.tsx`:
   - Props: `{ accounts: AccountDto[]; value: string; onChange: (accountId: string) => void; disabled?: boolean; onEnterNext?: () => void }`.
   - Renders an input (`className="ql-input font-mono text-[12.5px]"`, `role="combobox"`) that searches `account.code`, `account.nameEn`, and `account.nameBn` in real time.
   - Supports `ArrowDown`, `ArrowUp`, `Enter` (selects highlighted account and triggers `onEnterNext()`), and `Escape`.
2. In `src/pages/ledger/JournalComposer.tsx`:
   - Replace the `<select>` at line 266 with `<AccountCombobox />`.
   - Add keyboard handlers on each row's Debit, Credit, and Memo inputs:
     - Pressing `Enter` moves focus: Account $\rightarrow$ Party $\rightarrow$ Debit $\rightarrow$ Credit $\rightarrow$ Memo $\rightarrow$ Next Line Account.
     - Pressing `Tab` on the last line's Memo field automatically appends a new empty line when the voucher is not yet balanced.
     - Pressing `Alt+B` on any row computes the exact remaining poisha difference (`totalDebit - totalCredit`) and fills that row's Debit or Credit input with `formatPoishaAsBdt(absDiff)`.

### Task 6.2: Add Multi-Select Bulk Action Bar in `src/pages/ledger/LedgerPage.tsx` (`REM-P4-02`)
1. Add `selectedJournalIds: Set<string>` state in `LedgerPage.tsx`.
2. Render a header "Select All Visible" checkbox and per-row checkboxes supporting `Shift+Click` range selection.
3. When `selectedJournalIds.size > 0`, render a sticky bottom bar (`className="ql-card sticky bottom-4 z-30 flex flex-wrap items-center justify-between gap-3 px-4 py-3"`) with:
   - Count badge (`3 journals selected`)
   - **Bulk Submit Drafts** (for `DRAFT` rows)
   - **Bulk Approve** (for `SUBMITTED` rows)
   - **Bulk Post** (for `APPROVED` rows)
   - **Export Selected CSV**
   - **Clear Selection**

### Task 6.3: Create `src/components/ui/GuidedBannerCard.tsx` & Wire to Core Pages (`REM-P4-03`)
Create `src/components/ui/GuidedBannerCard.tsx` using `.guided-only`:
```tsx
import type { ReactNode } from 'react';
import { Sparkles } from 'lucide-react';

export function GuidedBannerCard({
  title,
  description,
  tip,
}: {
  title: ReactNode;
  description: ReactNode;
  tip?: ReactNode;
}) {
  return (
    <div className="guided-only ql-card mb-4 border-l-4 border-ql-brand bg-ql-surface-muted px-4 py-3">
      <div className="flex items-start gap-3">
        <Sparkles size={16} className="mt-0.5 shrink-0 text-ql-brand" aria-hidden />
        <div className="min-w-0 flex-1 text-[12.5px] leading-relaxed text-ql-ink">
          <p className="font-semibold">{title}</p>
          <p className="mt-0.5 text-ql-ink-soft">{description}</p>
          {tip ? <p className="mt-1 text-[11.5px] text-ql-ink-muted">{tip}</p> : null}
        </div>
      </div>
    </div>
  );
}
```
Render `<GuidedBannerCard />` at the top of `LedgerPage.tsx`, `SalesPage.tsx`, and `PurchasesPage.tsx` with clear English/Bangla explanations of the workflow and keyboard shortcuts.

### Task 6.4: Persistent Client Idempotency Keys in `src/auth/api.ts` (`REM-P4-06`)
In `src/auth/api.ts`, when `options.method === 'POST'` and no explicit `Idempotency-Key` header is provided, compute a deterministic session-cached key for `(path + JSON.stringify(body))` so network retries reuse the same UUID until the request succeeds (`2xx`) or fails with a client validation error (`4xx`).

---

## 3. SUBAGENT 6 VERIFICATION COMMANDS
```bash
npm run typecheck
npx vitest run tests/design-system-purity.test.ts tests/marketing.test.ts
```
