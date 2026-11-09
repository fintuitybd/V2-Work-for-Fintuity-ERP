import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FileText,
  Layers,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { usePageMeta } from '../usePageMeta';

export interface SubagentPackFile {
  id: string;
  code: string;
  title: string;
  subtitle: string;
  fileName: string;
  url: string;
  agentRole: string;
  migrations: string;
  targetModels: string;
  remediationIds: string[];
  exclusiveFiles: string[];
  flashMistakesFixed: string[];
}

export const SUBAGENT_PACK_FILES: SubagentPackFile[] = [
  {
    id: '00',
    code: 'ARCH-00',
    title: 'Principal Architect Review & 7 Flash Audit Corrections',
    subtitle:
      'Line-by-line verification of Gemini 3.8 Flash reports against the live codebase, exposing 7 build-breaking traps and defining the 6-subagent zero-conflict DAG.',
    fileName: '00_AUDITOR_REVIEW_AND_FLASH_CORRECTIONS.md',
    url: '/remediation/00_AUDITOR_REVIEW_AND_FLASH_CORRECTIONS.md',
    agentRole: 'Master Coordinator & Architect Brief',
    migrations: '0018 – 0025 Master Map',
    targetModels: 'All Subagents / Coordinator',
    remediationIds: ['ALL-P0', 'ALL-P1', 'ALL-P2', 'ALL-P3'],
    exclusiveFiles: [
      'Master Dependency DAG',
      '7 Flash Error Corrections',
      'Migration Slot Allocation (0018–0025)',
    ],
    flashMistakesFixed: [
      'Caught offline unit test trap in server/tests/unit/emailAndExport.test.ts (db === undefined)',
      'Corrected non-existent accounting_periods table to periods(company_id, id)',
      'Corrected hallucinated paths certificateService.ts and compliance/rulePack.ts',
    ],
  },
  {
    id: '01',
    code: 'AGENT-A',
    title: 'Subagent A: Fixed Assets Backend, DB SHA-256 Chain & GL Reversal Guard',
    subtitle:
      'Builds migration 0018_fixed_assets (IAS 16 + ITA 2023 3rd Schedule WDV), migration 0019_journal_hash_chain, fixedAssetService.ts, and blocks direct subledger GL reversals.',
    fileName: '01_SUBAGENT_A_LEDGER_AND_FIXED_ASSETS.md',
    url: '/remediation/01_SUBAGENT_A_LEDGER_AND_FIXED_ASSETS.md',
    agentRole: 'Core Ledger & Fixed Assets Subagent',
    migrations: '0018_fixed_assets, 0019_journal_hash_chain',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P0-02', 'REM-P0-03', 'REM-P1-01', 'REM-P4-07'],
    exclusiveFiles: [
      'server/migrations/0018_fixed_assets.up.sql',
      'server/migrations/0019_journal_hash_chain.up.sql',
      'server/src/ledger/fixedAssetService.ts',
      'server/src/routes/fixedAssets.ts',
      'server/src/ledger/ledgerService.ts',
      'server/src/ledger/constants.ts',
    ],
    flashMistakesFixed: [
      'Fixed foreign key target from accounting_periods(id) to composite periods(company_id, id)',
      'Fixed JOURNAL_SOURCE_MODULES location to server/src/ledger/constants.ts',
      'Ensured SHA-256 hash is set prior to protect_posted_journal() immutability trigger lock',
    ],
  },
  {
    id: '02',
    code: 'AGENT-B',
    title: 'Subagent B: 9-Tab Audit Pack Live Queries & ITA 2023 Statutory Tax Engine',
    subtitle:
      'Wires live PostgreSQL queries into all 9 tabs of export.ts (while keeping unit test fixture compatibility), fixes commercial rent to Section 102, adds Section 136 PSR +50% upscale, and Section 89 progressive slabs.',
    fileName: '02_SUBAGENT_B_EXPORT_AND_STATUTORY_TAX.md',
    url: '/remediation/02_SUBAGENT_B_EXPORT_AND_STATUTORY_TAX.md',
    agentRole: 'Statutory Reporting & Direct Tax Subagent',
    migrations: '0022_party_psr_tracking',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P0-01', 'REM-P0-05', 'REM-P1-04', 'REM-P1-05'],
    exclusiveFiles: [
      'server/src/reports/export.ts',
      'src/core/tax-engine/rulePack.ts',
      'server/src/purchases/tax.ts',
      'server/src/reports/withholdingService.ts',
      'server/migrations/0022_party_psr_tracking.up.sql',
    ],
    flashMistakesFixed: [
      'Preserved offline fixture fallback when db === undefined so emailAndExport.test.ts passes',
      'Targeted canonical src/core/tax-engine/rulePack.ts + npm run taxpack:generate instead of hallucinated path',
    ],
  },
  {
    id: '03',
    code: 'AGENT-C',
    title: 'Subagent C: Mushak 6.6 3-Day Rule, Customer Receipt TDS/VDS & Subledger Opening Balances',
    subtitle:
      'Relaxes Mushak 6.6 issuance constraint & trigger for 3-day statutory compliance, adds customer TDS/VDS withholding to sales_receipts, and seeds party_opening_items on batch post.',
    fileName: '03_SUBAGENT_C_AR_RECEIPTS_TREASURY_OPENING.md',
    url: '/remediation/03_SUBAGENT_C_AR_RECEIPTS_TREASURY_OPENING.md',
    agentRole: 'Receivables, Treasury & Onboarding Subagent',
    migrations: '0020_mushak66_three_day_issuance, 0021_sales_receipt_withholding',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P0-04', 'REM-P1-02', 'REM-P1-03'],
    exclusiveFiles: [
      'server/migrations/0020_mushak66_three_day_issuance.up.sql',
      'server/migrations/0021_sales_receipt_withholding.up.sql',
      'server/src/treasury/treasuryService.ts',
      'server/src/sales/receivablesService.ts',
      'server/src/company/openingBalanceService.ts',
      'src/pages/sales/ReceiptsPanel.tsx',
    ],
    flashMistakesFixed: [
      'Updated protect_treasury_certificate() trigger so challan_id can link when deposited later',
      'Updated sales_receipts_allocated_match CHECK constraint and protect_sales_receipt_row() trigger',
      'Seeded existing party_opening_items table instead of inserting invalid sales_documents rows',
    ],
  },
  {
    id: '04',
    code: 'AGENT-D',
    title: 'Subagent D: NBR 12-Part Mushak 9.1, 16-Col Mushak 6.1/6.2, 6.5, 6.8, 6.10 & Sales SD',
    subtitle:
      'Upgrades Mushak 9.1 to official 12-part NBR layout with Sub-forms, adds 16-column perpetual inventory books for 6.1/6.2, Mushak 6.5 transfer challans, Mushak 6.8 debit notes, and Supplementary Duty.',
    fileName: '04_SUBAGENT_D_MUSHAK_REGISTERS_61_62_65_68_91.md',
    url: '/remediation/04_SUBAGENT_D_MUSHAK_REGISTERS_61_62_65_68_91.md',
    agentRole: 'NBR VAT Registers & Logistics Subagent',
    migrations: '0023_mushak_65_68_and_sales_sd',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P2-01', 'REM-P2-02', 'REM-P2-03', 'REM-P2-04', 'REM-P2-05', 'REM-P2-06'],
    exclusiveFiles: [
      'server/migrations/0023_mushak_65_68_and_sales_sd.up.sql',
      'server/src/reports/registers.ts',
      'server/src/inventory/inventoryService.ts',
      'server/src/sales/salesService.ts',
      'server/src/purchases/purchaseService.ts',
    ],
    flashMistakesFixed: [
      'Enforced statutory NBR VAT calculation on (Assessable Base + Supplementary Duty)',
      'Removed Income Tax TDS lines from Mushak 9.1 VAT Return (strictly isolated to s.177 return)',
    ],
  },
  {
    id: '05',
    code: 'AGENT-E',
    title: 'Subagent E: Post-Dated Cheques (PDC) Subledger, BACPS Slips & Imprest Petty Cash',
    subtitle:
      'Implements pdc_instruments contingent lifecycle (RECEIVED -> DEPOSITED -> CLEARED / DISHONORED with NI Act s.138 30-day notice timer) and Imprest Petty Cash float with BDT 1,00,000 statutory cap.',
    fileName: '05_SUBAGENT_E_PDC_CHEQUES_AND_PETTY_CASH.md',
    url: '/remediation/05_SUBAGENT_E_PDC_CHEQUES_AND_PETTY_CASH.md',
    agentRole: 'Banking, PDC Clearing & Petty Cash Subagent',
    migrations: '0024_pdc_cheques_subledger, 0025_imprest_petty_cash',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P3-01', 'REM-P3-02', 'REM-P3-03'],
    exclusiveFiles: [
      'server/migrations/0024_pdc_cheques_subledger.up.sql',
      'server/migrations/0025_imprest_petty_cash.up.sql',
      'server/src/banking/pdcService.ts',
      'server/src/banking/pettyCashService.ts',
      'src/pages/banking/BankingPage.tsx',
    ],
    flashMistakesFixed: [
      'Added database-level BDT 1,00,000 cash ceiling check per VAT Act s.46(1)(cha) & ITA 2023 s.55',
      'Automated reversal of clearing journal and s.138 30-day notice calculation on cheque dishonor',
    ],
  },
  {
    id: '06',
    code: 'AGENT-F',
    title: 'Subagent F: Pure Keyboard Voucher Grid, Bulk Actions, Guided Mode & Idempotency',
    subtitle:
      'Replaces <details> accordions in JournalComposer with inline keyboard dimensions + typeahead account combobox, persists idempotency keys across retries, and activates Guided Mode banners.',
    fileName: '06_SUBAGENT_F_ENTERPRISE_UX_AND_ERGONOMICS.md',
    url: '/remediation/06_SUBAGENT_F_ENTERPRISE_UX_AND_ERGONOMICS.md',
    agentRole: 'Enterprise UX & Frontend Ergonomics Subagent',
    migrations: 'None (Frontend Only)',
    targetModels: 'Gemini 3.8 Flash / DeepSeek v4.1 Flash',
    remediationIds: ['REM-P4-01', 'REM-P4-02', 'REM-P4-03', 'REM-P4-04', 'REM-P4-05', 'REM-P4-06'],
    exclusiveFiles: [
      'src/pages/ledger/JournalComposer.tsx',
      'src/pages/ledger/JournalDetail.tsx',
      'src/pages/sales/InvoiceFormPanel.tsx',
      'src/pages/sales/SalesPage.tsx',
      'src/pages/tables/TableControls.tsx',
    ],
    flashMistakesFixed: [
      'Enforced strict compliance with tests/design-system-purity.test.ts (Quiet Ledger tokens only)',
      'Corrected exact line numbers for UTF-8 mojibake cleanup in SalesPage.tsx and InvoiceFormPanel.tsx',
    ],
  },
  {
    id: '07',
    code: 'GATE-07',
    title: 'Master Verification, Merge Order & Production Deployment Gate Playbook',
    subtitle:
      'Deterministic 6-step merge sequence and 8 automated release gate commands to verify type safety, CSP script hashes, bundle budgets, and statutory invariants.',
    fileName: '07_MASTER_VERIFICATION_AND_DEPLOYMENT_GATE.md',
    url: '/remediation/07_MASTER_VERIFICATION_AND_DEPLOYMENT_GATE.md',
    agentRole: 'Release Engineering & QA Gate',
    migrations: 'Verification of 0001 – 0025',
    targetModels: 'Lead Engineer / CI Pipeline',
    remediationIds: ['GATE-01', 'GATE-02', 'GATE-03', 'GATE-04', 'GATE-05', 'GATE-06', 'GATE-07', 'GATE-08'],
    exclusiveFiles: [
      'npm run taxpack:generate',
      'npm run typecheck && npm run lint',
      'npm test && npm run selfcheck',
      'npm run build && npm run check:bundle',
    ],
    flashMistakesFixed: [
      'Ordered merges so taxpack:generate runs immediately after Subagent B before full suite tests',
    ],
  },
];

export default function RemediationHubPage() {
  usePageMeta({
    title: 'Antigravity Subagent Remediation Command Center — Fintuity Accounting Suite',
    description:
      'Downloadable markdown implementation plans and zero-ambiguity execution prompts for Gemini 3.8 Flash and DeepSeek v4.1 Flash subagents.',
    path: '/remediation',
  });

  const [selectedId, setSelectedId] = useState<string>('00');
  const [markdownMap, setMarkdownMap] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingAll, setDownloadingAll] = useState(false);

  const selectedFile =
    SUBAGENT_PACK_FILES.find((item) => item.id === selectedId) ?? SUBAGENT_PACK_FILES[0]!;

  useEffect(() => {
    let cancelled = false;
    async function loadAll() {
      const entries = await Promise.all(
        SUBAGENT_PACK_FILES.map(async (file) => {
          try {
            const response = await fetch(file.url);
            const text = await response.text();
            return [file.id, text] as const;
          } catch {
            return [file.id, '# Error loading markdown file. Use the direct download button.'] as const;
          }
        }),
      );
      if (!cancelled) {
        setMarkdownMap(Object.fromEntries(entries));
      }
    }
    void loadAll();
    return () => {
      cancelled = true;
    };
  }, []);

  const handleCopy = async (id: string) => {
    const content = markdownMap[id];
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 2200);
    } catch {
      // Fallback ignored
    }
  };

  const handleDownloadSingle = (file: SubagentPackFile) => {
    const content = markdownMap[file.id];
    if (content) {
      const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = blobUrl;
      anchor.download = file.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(blobUrl);
    } else {
      const anchor = document.createElement('a');
      anchor.href = file.url;
      anchor.download = file.fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    }
  };

  const handleDownloadAll = () => {
    setDownloadingAll(true);
    SUBAGENT_PACK_FILES.forEach((file, index) => {
      window.setTimeout(() => {
        handleDownloadSingle(file);
        if (index === SUBAGENT_PACK_FILES.length - 1) {
          setDownloadingAll(false);
        }
      }, index * 220);
    });
  };

  return (
    <main id="main-content" className="ql-theme min-h-screen bg-ql-paper pb-20 pt-8 text-ql-ink">
      <div className="mkt-container">
        {/* Top Breadcrumb & Quick Actions */}
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Link to="/" className="ql-btn ql-btn-secondary ql-btn-sm">
              <ArrowLeft size={15} /> Back to Home
            </Link>
            <a href="/app" className="ql-btn ql-btn-secondary ql-btn-sm">
              <Sparkles size={15} /> Open Live ERP Workspace
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="ql-badge ql-badge-success">
              <ShieldCheck size={13} /> 8 Downloadable .MD Files Ready
            </span>
            <button
              type="button"
              onClick={handleDownloadAll}
              disabled={downloadingAll}
              className="ql-btn ql-btn-primary"
            >
              <Download size={16} />
              {downloadingAll ? 'Downloading All 8 Files…' : 'Download All 8 (.MD) Files'}
            </button>
          </div>
        </div>

        {/* Hero Banner */}
        <section className="ql-card mb-8 p-6 sm:p-8">
          <div className="flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-3xl">
              <div className="inline-flex items-center gap-2 rounded-full border border-ql-border-strong bg-ql-surface-muted px-3 py-1 text-[11px] font-bold uppercase tracking-[0.14em] text-ql-brand">
                <Cpu size={13} /> Antigravity Parallel Subagent Orchestration Suite
              </div>
              <h1 className="mt-3 text-[28px] font-bold leading-tight tracking-[-0.03em] text-ql-ink sm:text-[36px]">
                Verified Audit Corrections & Zero-Ambiguity Subagent Prompts
              </h1>
              <p className="mt-3 text-[15px] leading-relaxed text-ql-ink-muted">
                We independently audited all four reports generated by Gemini 3.8 Flash against the live
                PostgreSQL migrations, Fastify services, and Vitest test suites. Below are the{' '}
                <strong className="font-semibold text-ql-ink">7 build-breaking mistakes we caught and corrected</strong>,
                followed by <strong className="font-semibold text-ql-ink">8 self-contained Markdown (.md) files</strong>{' '}
                engineered so models like <code className="ql-mono font-semibold">Gemini 3.8 Flash</code> and{' '}
                <code className="ql-mono font-semibold">DeepSeek v4.1 Flash</code> can execute simultaneously with zero
                merge conflicts.
              </p>
            </div>

            <div className="grid shrink-0 grid-cols-2 gap-3 sm:w-[340px]">
              <div className="rounded-ql-card border border-ql-border bg-ql-surface-muted p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ql-ink-subtle">
                  Parallel Subagents
                </span>
                <p className="ql-mono mt-1 text-[26px] font-bold text-ql-ink">6 Agents</p>
                <span className="text-[12px] text-ql-ink-muted">Zero file overlap</span>
              </div>
              <div className="rounded-ql-card border border-ql-border bg-ql-surface-muted p-4">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-ql-ink-subtle">
                  Flash Traps Fixed
                </span>
                <p className="ql-mono mt-1 text-[26px] font-bold text-ql-brand">7 Critical</p>
                <span className="text-[12px] text-ql-ink-muted">SQL + Test + Path fixes</span>
              </div>
            </div>
          </div>

          {/* Live Applied Fixes Notice */}
          <div className="mt-6 rounded-ql-control border border-ql-border-strong bg-ql-brand-soft/60 px-4 py-3 text-[13px] text-ql-ink">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <CheckCircle2 size={16} className="text-ql-success" />
              <span>Already Applied Live in This Workspace:</span>
            </div>
            <p className="mt-1 text-ql-ink-muted">
              We have already applied the UTF-8 Mojibake cleanup (<code className="ql-mono">REM-P4-04</code> in{' '}
              <code className="ql-mono">SalesPage.tsx</code> & <code className="ql-mono">InvoiceFormPanel.tsx</code>),
              the Subledger Direct Reversal Guard (<code className="ql-mono">REM-P1-01</code> in{' '}
              <code className="ql-mono">ledgerService.ts</code>), and the dead <code className="ql-mono">updatePeriod</code>{' '}
              API removal (<code className="ql-mono">REM-P4-07</code> in <code className="ql-mono">src/ledger/api.ts</code>).
            </p>
          </div>
        </section>

        {/* 7 Flash Mistakes Comparison Table */}
        <section className="ql-card mb-8 overflow-hidden">
          <div className="border-b border-ql-border bg-ql-surface-muted px-6 py-4">
            <h2 className="flex items-center gap-2 text-[17px] font-bold text-ql-ink">
              <ShieldAlert size={18} className="text-ql-warning" />
              7 Critical Mistakes We Caught in Gemini 3.8 Flash&apos;s Raw Audit Reports
            </h2>
            <p className="mt-1 text-[13px] text-ql-ink-muted">
              If subagents had executed Gemini 3.8 Flash&apos;s raw recommendations without these corrections, PostgreSQL
              migrations and unit tests would have failed immediately.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="ql-table w-full text-left text-[13px]">
              <thead>
                <tr>
                  <th className="w-28">Item ID</th>
                  <th className="w-1/3">What Gemini 3.8 Flash Claimed (Flawed)</th>
                  <th>Actual Codebase Reality & Our Corrected Blueprint Fix</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P0-01</td>
                  <td className="text-ql-ink-muted">
                    &ldquo;Delete all static mock arrays from <code className="ql-mono">export.ts</code>.&rdquo;
                  </td>
                  <td>
                    <strong>Unit Test Trap:</strong>{' '}
                    <code className="ql-mono">server/tests/unit/emailAndExport.test.ts:189</code> calls{' '}
                    <code className="ql-mono">generateNineTabAuditPackBuffer(companyId, fiscalYearId)</code> with{' '}
                    <code className="ql-mono">db = undefined</code> and asserts on synthetic rows. Our prompt enforces
                    100% live DB queries when <code className="ql-mono">Boolean(db)</code> is true while keeping the
                    offline fixture strictly for <code className="ql-mono">db === undefined</code>.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P0-02</td>
                  <td className="text-ql-ink-muted">
                    Referenced <code className="ql-mono">REFERENCES accounting_periods(id)</code> and{' '}
                    <code className="ql-mono">server/src/company/constants.ts</code>.
                  </td>
                  <td>
                    <strong>Wrong Table & File Path:</strong> The PostgreSQL table in{' '}
                    <code className="ql-mono">0003_company_setup.up.sql:77</code> is{' '}
                    <code className="ql-mono">periods</code> with composite key{' '}
                    <code className="ql-mono">(company_id, id)</code>, and{' '}
                    <code className="ql-mono">JOURNAL_SOURCE_MODULES</code> is in{' '}
                    <code className="ql-mono">server/src/ledger/constants.ts</code>.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P0-04</td>
                  <td className="text-ql-ink-muted">
                    Referenced <code className="ql-mono">certificateService.ts</code> and only dropped{' '}
                    <code className="ql-mono">treasury_certificates_issued_source</code>.
                  </td>
                  <td>
                    <strong>Trigger Lockout Missed:</strong> The file is{' '}
                    <code className="ql-mono">server/src/treasury/treasuryService.ts</code>, and trigger{' '}
                    <code className="ql-mono">protect_treasury_certificate()</code> blocks linking{' '}
                    <code className="ql-mono">challan_id</code> later when the VDS liability is deposited. Subagent C&apos;s
                    migration <code className="ql-mono">0020</code> updates both the constraint and the trigger.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P0-05</td>
                  <td className="text-ql-ink-muted">
                    Told subagents to edit <code className="ql-mono">server/src/compliance/rulePack.ts</code> and{' '}
                    <code className="ql-mono">server/src/compliance/withholdingService.ts</code>.
                  </td>
                  <td>
                    <strong>Hallucinated Paths:</strong> Neither file exists. Canonical rules live in{' '}
                    <code className="ql-mono">src/core/tax-engine/rulePack.ts</code> (compiled via{' '}
                    <code className="ql-mono">npm run taxpack:generate</code>),{' '}
                    <code className="ql-mono">server/src/purchases/tax.ts</code>, and{' '}
                    <code className="ql-mono">server/src/reports/withholdingService.ts</code>.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P1-02</td>
                  <td className="text-ql-ink-muted">
                    Added <code className="ql-mono">tds_deducted_poisha</code> &{' '}
                    <code className="ql-mono">vds_deducted_poisha</code> without updating table constraints.
                  </td>
                  <td>
                    <strong>Check Constraint Crash:</strong>{' '}
                    <code className="ql-mono">sales_receipts_allocated_match</code> in{' '}
                    <code className="ql-mono">0006_sales_receivables.up.sql:351</code> requires{' '}
                    <code className="ql-mono">allocated_poisha = amount_poisha + write_off_poisha</code>. Subagent C&apos;s
                    migration <code className="ql-mono">0021</code> updates the check constraint and{' '}
                    <code className="ql-mono">protect_sales_receipt_row()</code>.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P1-03</td>
                  <td className="text-ql-ink-muted">
                    Told subagents to insert fake <code className="ql-mono">sales_documents</code> with{' '}
                    <code className="ql-mono">is_opening_balance = true</code>.
                  </td>
                  <td>
                    <strong>Ignored Existing Schema:</strong> <code className="ql-mono">0005_master_data_inventory.up.sql:98</code>{' '}
                    already defines <code className="ql-mono">party_opening_items</code>, which{' '}
                    <code className="ql-mono">receivablesService.ts</code> and{' '}
                    <code className="ql-mono">payablesService.ts</code> already query.
                  </td>
                </tr>
                <tr>
                  <td className="ql-mono font-semibold text-ql-brand">REM-P4-04</td>
                  <td className="text-ql-ink-muted">
                    Cited wrong line numbers for <code className="ql-mono">Â·</code> mojibake in{' '}
                    <code className="ql-mono">InvoiceFormPanel.tsx</code> & <code className="ql-mono">SalesPage.tsx</code>.
                  </td>
                  <td>
                    <strong>Fixed Live & Documented:</strong> Corrected exact line numbers (132, 547, 559 in{' '}
                    <code className="ql-mono">InvoiceFormPanel.tsx</code>; 225, 249 in{' '}
                    <code className="ql-mono">SalesPage.tsx</code>) and already patched them in the live workspace.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* Downloadable Markdown Files & Interactive Prompt Inspector */}
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left Column: 8 File Cards */}
          <div className="space-y-3 lg:col-span-5">
            <h2 className="flex items-center gap-2 px-1 text-[16px] font-bold text-ql-ink">
              <Layers size={17} /> Downloadable Subagent Markdown Files (8)
            </h2>
            {SUBAGENT_PACK_FILES.map((file) => {
              const isSelected = file.id === selectedFile.id;
              const isCopied = copiedId === file.id;
              return (
                <div
                  key={file.id}
                  onClick={() => setSelectedId(file.id)}
                  className={`ql-card cursor-pointer p-4 transition ${
                    isSelected ? 'ring-2 ring-ql-brand bg-ql-surface' : 'hover:bg-ql-surface-muted/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="ql-badge ql-badge-brand ql-mono">{file.code}</span>
                      <span className="ql-mono text-[11px] font-semibold text-ql-ink-subtle">
                        {file.migrations}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => void handleCopy(file.id)}
                        className="ql-btn ql-btn-secondary ql-btn-sm px-2.5 py-1 text-[11px]"
                        title="Copy full markdown prompt to clipboard"
                      >
                        {isCopied ? <Check size={13} /> : <Copy size={13} />}
                        {isCopied ? 'Copied' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDownloadSingle(file)}
                        className="ql-btn ql-btn-primary ql-btn-sm px-2.5 py-1 text-[11px]"
                        title={`Download ${file.fileName}`}
                      >
                        <Download size={13} /> .MD
                      </button>
                    </div>
                  </div>

                  <h3 className="mt-2.5 text-[14.5px] font-bold leading-snug text-ql-ink">
                    {file.title}
                  </h3>
                  <p className="mt-1 text-[12.5px] leading-relaxed text-ql-ink-muted">{file.subtitle}</p>

                  <div className="mt-3 flex flex-wrap items-center gap-1.5">
                    {file.remediationIds.map((remId) => (
                      <span key={remId} className="ql-badge ql-badge-neutral ql-mono text-[10px]">
                        {remId}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Live Markdown Prompt Preview & Copy */}
          <div className="lg:col-span-7">
            <div className="ql-card sticky top-6 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ql-border bg-ql-surface-muted px-5 py-4">
                <div>
                  <div className="flex items-center gap-2">
                    <FileCode2 size={16} className="text-ql-brand" />
                    <span className="ql-mono text-[13px] font-bold text-ql-ink">
                      {selectedFile.fileName}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[12px] text-ql-ink-muted">
                    Target Models: <strong>{selectedFile.targetModels}</strong> · Role:{' '}
                    <strong>{selectedFile.agentRole}</strong>
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(selectedFile.id)}
                    className="ql-btn ql-btn-secondary ql-btn-sm"
                  >
                    {copiedId === selectedFile.id ? <Check size={14} /> : <Copy size={14} />}
                    {copiedId === selectedFile.id ? 'Copied to Clipboard!' : 'Copy Full Prompt'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDownloadSingle(selectedFile)}
                    className="ql-btn ql-btn-primary ql-btn-sm"
                  >
                    <Download size={14} /> Download {selectedFile.fileName}
                  </button>
                </div>
              </div>

              {/* Guardrail Summary Strip */}
              <div className="border-b border-ql-border bg-ql-surface px-5 py-3">
                <div className="text-[11px] font-bold uppercase tracking-wider text-ql-ink-subtle">
                  Exclusive File Ownership & Built-In Safeguards
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {selectedFile.exclusiveFiles.map((f) => (
                    <span key={f} className="ql-badge ql-badge-neutral ql-mono text-[11px]">
                      <FileText size={11} /> {f}
                    </span>
                  ))}
                </div>
                <ul className="mt-2.5 space-y-1 text-[12px] text-ql-ink-muted">
                  {selectedFile.flashMistakesFixed.map((fix) => (
                    <li key={fix} className="flex items-start gap-1.5">
                      <AlertTriangle size={13} className="mt-0.5 shrink-0 text-ql-warning" />
                      <span>{fix}</span>
                    </li>
                  ))}
                </ul>
              </div>

              {/* Raw Markdown Viewer */}
              <div className="max-h-[680px] overflow-y-auto bg-ql-paper p-5">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold uppercase tracking-wider text-ql-ink-subtle">
                  <span className="flex items-center gap-1.5">
                    <Terminal size={13} /> Raw Markdown Content (Ready for Antigravity Subagent)
                  </span>
                  <span>UTF-8 · Deterministic Prompt</span>
                </div>
                <pre className="ql-mono overflow-x-auto whitespace-pre-wrap rounded-ql-control border border-ql-border bg-ql-surface p-4 text-[12px] leading-relaxed text-ql-ink">
                  {markdownMap[selectedFile.id] ?? 'Loading markdown blueprint…'}
                </pre>
              </div>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
