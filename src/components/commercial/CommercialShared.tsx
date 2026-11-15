// Fintuity Accounting Suite — commercial workspace primitives.
//
// W02 and W03 are the two halves of the same commercial engine: a multi-line voucher, a live tax
// advisor and a statutory register. These primitives keep the two screens visually identical and
// stop the 40-line line-item editor from being copy-pasted into both workspaces.

import type { ReactNode } from 'react';
import {
  BadgeCheck,
  Banknote,
  ChevronDown,
  Landmark,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';

import type { SeedItem } from '../../core/ledger/seedData';
import type { PaymentMethod, TaxCategory } from '../../core/types';

export type MoneyFn = (poisha: bigint, options?: { sign?: boolean; symbol?: boolean }) => string;
export type LFn = (en: string, bn: string) => string;

// ---------------------------------------------------------------------------------------------
// Settlement rails — the UI choice maps onto the domain PaymentMethod plus a display channel.
// ---------------------------------------------------------------------------------------------

export interface PaymentRail {
  id: string;
  method: PaymentMethod;
  labelEn: string;
  labelBn: string;
  channel: string;
  icon: 'bank' | 'mfs' | 'cash' | 'cheque';
}

export const PAYMENT_RAILS: PaymentRail[] = [
  { id: 'BANK', method: 'BANK', labelEn: 'Bank transfer', labelBn: 'ব্যাংক ট্রান্সফার', channel: 'City Bank · BEFTN', icon: 'bank' },
  { id: 'BKASH', method: 'MFS', labelEn: 'bKash', labelBn: 'বিকাশ', channel: 'bKash Merchant', icon: 'mfs' },
  { id: 'NAGAD', method: 'MFS', labelEn: 'Nagad', labelBn: 'নগদ', channel: 'Nagad Merchant', icon: 'mfs' },
  { id: 'CHEQUE', method: 'CHEQUE', labelEn: 'Cheque', labelBn: 'চেক', channel: 'Cheque clearing', icon: 'cheque' },
  { id: 'CASH', method: 'CASH', labelEn: 'Cash', labelBn: 'নগদ', channel: 'Cash', icon: 'cash' },
];

export function paymentRail(id: string): PaymentRail {
  return PAYMENT_RAILS.find((rail) => rail.id === id) ?? PAYMENT_RAILS[0];
}

// ---------------------------------------------------------------------------------------------
// Draft line model
// ---------------------------------------------------------------------------------------------

export interface DraftLine {
  id: string;
  item_id: string;
  sku: string;
  hs_code: string;
  description_en: string;
  description_bn: string;
  quantity: number;
  unit_price_text: string;
  unit_en: string;
  unit_bn: string;
  tax_category: TaxCategory;
}

let sequence = 0;
function nextId(): string {
  sequence += 1;
  return `LINE-${Date.now().toString(36)}-${sequence}`;
}

export function newDraftLine(overrides: Partial<DraftLine> = {}): DraftLine {
  return {
    id: nextId(),
    item_id: 'CUSTOM',
    sku: `CUSTOM-${String(sequence).padStart(3, '0')}`,
    hs_code: '',
    description_en: 'Describe the goods or service',
    description_bn: 'পণ্য বা সেবার বিবরণ লিখুন',
    quantity: 1,
    unit_price_text: '0.00',
    unit_en: 'pcs',
    unit_bn: 'পিস',
    tax_category: 'STANDARD_15',
    ...overrides,
  };
}

export function lineFromItem(item: SeedItem, baseId?: string): DraftLine {
  return {
    id: baseId ?? nextId(),
    item_id: item.id,
    sku: item.sku,
    hs_code: item.hs_code,
    description_en: item.name_en,
    description_bn: item.name_bn,
    quantity: 1,
    unit_price_text: (Number(item.unit_price_poisha) / 100).toFixed(2),
    unit_en: item.unit_en,
    unit_bn: item.unit_bn,
    tax_category: item.tax_category,
  };
}

export function parseBdt(text: string): bigint {
  const clean = text.replace(/[৳,\s]/g, '').replace(/[০-৯]/g, (digit) => String('০১২৩৪৫৬৭৮৯'.indexOf(digit)));
  if (!/^\d*(\.\d*)?$/.test(clean) || !clean || clean === '.') return 0n;
  const [whole = '0', fraction = ''] = clean.split('.');
  return BigInt(whole || '0') * 100n + BigInt((fraction + '00').slice(0, 2));
}

export function lineValuePoisha(line: DraftLine): bigint {
  const quantity = BigInt(Math.max(0, Math.round(line.quantity)));
  return quantity * parseBdt(line.unit_price_text);
}

export const VAT_RATE_BPS_BY_CATEGORY: Record<TaxCategory, number> = {
  STANDARD_15: 1500,
  TRADING_5: 500,
  PROCUREMENT_7_5: 750,
  EXPORT_ZERO: 0,
  EXEMPT: 0,
  REVERSE_CHARGE: 1500,
  OUT_OF_SCOPE: 0,
};

export const VAT_CATEGORIES: TaxCategory[] = [
  'STANDARD_15',
  'TRADING_5',
  'PROCUREMENT_7_5',
  'EXPORT_ZERO',
  'EXEMPT',
  'REVERSE_CHARGE',
];

export function categoryLabel(category: TaxCategory, isBn: boolean): string {
  const labels: Record<TaxCategory, [string, string]> = {
    STANDARD_15: ['Standard 15%', 'আদর্শ ১৫%'],
    TRADING_5: ['Trading 5%', 'ট্রেডিং ৫%'],
    PROCUREMENT_7_5: ['Procurement 7.5%', 'প্রকিউরমেন্ট ৭.৫%'],
    EXPORT_ZERO: ['Zero-rated export', 'শূন্য-হার রপ্তানি'],
    EXEMPT: ['Exempt', 'অব্যাহতিপ্রাপ্ত'],
    REVERSE_CHARGE: ['Reverse charge 15%', 'রিভার্স চার্জ ১৫%'],
    OUT_OF_SCOPE: ['Out of scope', 'পরিধির বাইরে'],
  };
  const entry = labels[category];
  return isBn ? entry[1] : entry[0];
}

// ---------------------------------------------------------------------------------------------
// Header + KPI + toggles
// ---------------------------------------------------------------------------------------------

export function WorkspaceHeader({
  icon,
  kickerEn,
  kickerBn,
  titleEn,
  titleBn,
  isBn,
  chips,
  actions,
}: {
  icon: ReactNode;
  kickerEn: string;
  kickerBn: string;
  titleEn: string;
  titleBn: string;
  isBn: boolean;
  chips?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="no-print rounded-ql border border-ql-border bg-ql-surface px-4 py-4 shadow-ql-card sm:px-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-ql-control bg-ql-brand-soft text-ql-brand">
            {icon}
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-[21px] font-semibold leading-tight tracking-[-0.02em] text-ql-ink sm:text-[23px]">
              {isBn ? titleBn : titleEn}
            </h1>
            <p className="mt-0.5 truncate text-xs text-ql-ink-muted">
              {isBn ? kickerBn : kickerEn}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {chips}
          {actions}
        </div>
      </div>
    </header>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  icon,
  tone = 'vault',
  onClick,
  active,
}: {
  label: string;
  value: string;
  hint?: string;
  icon?: ReactNode;
  tone?: 'vault' | 'gold' | 'rose' | 'info' | 'accent';
  onClick?: () => void;
  active?: boolean;
}) {
  const tones: Record<string, string> = {
    vault: 'border-ql-border bg-ql-surface text-ql-ink',
    gold: 'border-ql-border bg-ql-surface text-ql-ink',
    rose: 'border-ql-danger-soft bg-ql-surface text-ql-ink',
    info: 'border-ql-info-soft bg-ql-surface text-ql-ink',
    accent: 'border-ql-accent-soft bg-ql-surface text-ql-ink',
  };
  const badges: Record<string, string> = {
    vault: 'bg-ql-brand-soft text-ql-brand',
    gold: 'bg-ql-warning-soft text-ql-warning',
    rose: 'bg-ql-danger-soft text-ql-danger',
    info: 'bg-ql-info-soft text-ql-info',
    accent: 'bg-ql-accent-soft text-ql-accent',
  };
  const Tag = onClick ? 'button' : 'article';
  return (
    <Tag
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      className={`ql-card p-4 text-left transition ${tones[tone] ?? tones.vault} ${
        onClick ? 'hover:border-ql-border-strong' : ''
      } ${active ? 'ring-2 ring-ql-brand' : ''}`}
    >
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-ql-ink-muted">{label}</p>
        {icon ? <span className={`grid h-7 w-7 place-items-center rounded-ql-control ${badges[tone] ?? badges.vault}`}>{icon}</span> : null}
      </div>
      <p className="font-money mt-2 text-xl font-semibold tracking-tight text-ql-ink">{value}</p>
      {hint ? <p className="mt-1 text-xs leading-snug text-ql-ink-subtle">{hint}</p> : null}
    </Tag>
  );
}

export function ToggleRow({
  checked,
  onChange,
  labelEn,
  labelBn,
  hintEn,
  hintBn,
  isBn,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  labelEn: string;
  labelBn: string;
  hintEn?: string;
  hintBn?: string;
  isBn: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`w-full rounded-ql-control border px-3 py-2.5 text-left transition ${
        checked ? 'border-ql-brand bg-ql-brand-soft/60' : 'border-ql-border bg-ql-surface hover:border-ql-border-strong'
      } disabled:cursor-not-allowed disabled:opacity-70`}
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="block text-[13px] font-semibold text-ql-ink">{isBn ? labelBn : labelEn}</span>
          {hintEn || hintBn ? (
            <span className="mt-0.5 block text-xs leading-snug text-ql-ink-muted">
              {isBn ? hintBn ?? hintEn : hintEn ?? hintBn}
            </span>
          ) : null}
        </span>
        <span
          className={`relative mt-0.5 h-5 w-9 shrink-0 rounded-full transition ${
            checked ? 'bg-ql-brand' : 'bg-ql-border-strong'
          }`}
        >
          <span
            className={`absolute top-0.5 h-4 w-4 rounded-full bg-ql-surface shadow transition-all ${
              checked ? 'left-[18px]' : 'left-0.5'
            }`}
          />
        </span>
      </span>
    </button>
  );
}

// ---------------------------------------------------------------------------------------------
// Demo scenario presets
// ---------------------------------------------------------------------------------------------

export interface DemoPreset {
  id: string;
  labelEn: string;
  labelBn: string;
  hintEn: string;
  hintBn: string;
  tone: 'emerald' | 'info' | 'accent' | 'amber' | 'rose';
}

const PRESET_TONES: Record<DemoPreset['tone'], string> = {
  emerald: 'border-ql-border bg-ql-brand-soft/45 text-ql-ink hover:border-ql-brand',
  info: 'border-ql-info-soft bg-ql-info-soft/45 text-ql-ink hover:border-ql-info',
  accent: 'border-ql-accent-soft bg-ql-accent-soft/45 text-ql-ink hover:border-ql-accent',
  amber: 'border-ql-warning-soft bg-ql-warning-soft/50 text-ql-ink hover:border-ql-warning',
  rose: 'border-ql-danger-soft bg-ql-danger-soft/50 text-ql-ink hover:border-ql-danger',
};

export function DemoPresetBar({
  presets,
  onLoad,
  isBn,
  activeId,
}: {
  presets: DemoPreset[];
  onLoad: (preset: DemoPreset) => void;
  isBn: boolean;
  activeId?: string | null;
}) {
  return (
    <section className="ql-card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border bg-ql-surface-muted px-4 py-2.5">
        <p className="text-xs font-semibold text-ql-ink">
          {isBn ? 'ডেমো দৃশ্যপট — এক ক্লিকে লোড' : 'Sample scenarios — load in one click'}
        </p>
        <span className="ql-badge ql-badge-neutral text-xs">
          {presets.length} {isBn ? 'দৃশ্যপট' : 'scenarios'}
        </span>
      </div>
      <div className="grid gap-2 px-4 py-3 sm:grid-cols-2 xl:grid-cols-3">
        {presets.map((preset) => (
          <button
            key={preset.id}
            type="button"
            onClick={() => onLoad(preset)}
            className={`group rounded-ql-control border px-3 py-2 text-left transition hover:shadow-sm ${PRESET_TONES[preset.tone]} ${
              activeId === preset.id ? 'ring-2 ring-ql-brand' : ''
            }`}
          >
            <span className="flex items-center justify-between gap-2">
              <span className="text-[13px] font-semibold leading-tight text-ql-ink">
                {isBn ? preset.labelBn : preset.labelEn}
              </span>
              <ChevronDown size={13} className="shrink-0 -rotate-90 text-ql-ink-subtle transition group-hover:text-ql-ink" />
            </span>
            <span className="mt-1 block text-xs leading-snug text-ql-ink-muted">
              {isBn ? preset.hintBn : preset.hintEn}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Multi-line voucher editor
// ---------------------------------------------------------------------------------------------

export function LineItemsEditor({
  lines,
  items,
  onChange,
  money,
  isBn,
  titleEn = 'Line items',
  titleBn = 'লাইন আইটেম',
}: {
  lines: DraftLine[];
  items: SeedItem[];
  onChange: (lines: DraftLine[]) => void;
  money: MoneyFn;
  isBn: boolean;
  titleEn?: string;
  titleBn?: string;
}) {
  const update = (id: string, patch: Partial<DraftLine>): void => {
    onChange(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));
  };
  const selectItem = (line: DraftLine, itemId: string): void => {
    if (itemId === 'CUSTOM') {
      update(line.id, { item_id: 'CUSTOM', sku: `CUSTOM-${line.id.slice(-3)}`, hs_code: '' });
      return;
    }
    const item = items.find((entry) => entry.id === itemId);
    if (!item) return;
    const next = lineFromItem(item, line.id);
    next.quantity = line.quantity;
    onChange(lines.map((entry) => (entry.id === line.id ? next : entry)));
  };

  const totalBase = lines.reduce((total, line) => total + lineValuePoisha(line), 0n);
  const estimatedVat = lines.reduce(
    (total, line) => total + (lineValuePoisha(line) * BigInt(VAT_RATE_BPS_BY_CATEGORY[line.tax_category])) / 10000n,
    0n,
  );

  return (
    <section className="border-t border-ql-border">
      <div className="flex flex-wrap items-center justify-between gap-2 bg-ql-surface-muted px-5 py-2.5">
        <div>
          <p className="text-xs font-semibold text-ql-ink">
            {isBn ? titleBn : titleEn}
          </p>
          <p className="text-xs text-ql-ink-muted">
            {isBn
              ? 'সিডেড আইটেম নির্বাচন করলে এইচএস কোড, একক ও ভ্যাট স্বয়ংক্রিয়ভাবে বসবে।'
              : 'Pick a seeded item to auto-fill HS code, UoM, unit price and the default VAT tier.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => onChange([...lines, newDraftLine()])}
          className="ql-btn ql-btn-secondary !py-1.5"
        >
          <Plus size={13} /> {isBn ? 'লাইন যোগ' : 'Add line'}
        </button>
      </div>

      <div className="overflow-x-auto">
        <table className="ql-table min-w-[900px]">
          <thead>
            <tr>
              <th className="w-8">#</th>
              <th className="min-w-[220px]">{isBn ? 'আইটেম / বিবরণ' : 'Item / description'}</th>
              <th className="w-24">{isBn ? 'এইচএস কোড' : 'HS code'}</th>
              <th className="w-16 text-right">{isBn ? 'পরিমাণ' : 'Qty'}</th>
              <th className="w-14">{isBn ? 'একক' : 'UoM'}</th>
              <th className="w-32 text-right">{isBn ? 'একক মূল্য' : 'Unit price'}</th>
              <th className="w-32 text-right">{isBn ? 'মূল্য' : 'Value'}</th>
              <th className="w-36">{isBn ? 'ভ্যাট শ্রেণি' : 'VAT tier'}</th>
              <th className="w-10" />
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const value = lineValuePoisha(line);
              return (
                <tr key={line.id} className="align-top">
                  <td className="pt-3 font-mono text-xs text-ql-ink-subtle">{String(index + 1).padStart(2, '0')}</td>
                  <td className="space-y-1.5 py-2">
                    <select
                      className="ql-input !py-1.5 text-xs"
                      value={line.item_id}
                      onChange={(event) => selectItem(line, event.target.value)}
                    >
                      <option value="CUSTOM">{isBn ? 'কাস্টম বিবরণ' : 'Custom description'}</option>
                      {items.map((item) => (
                        <option key={item.id} value={item.id}>
                          {item.sku} · {isBn ? item.name_bn : item.name_en}
                        </option>
                      ))}
                    </select>
                    <input
                      className="ql-input !py-1.5 text-xs"
                      value={isBn ? line.description_bn : line.description_en}
                      onChange={(event) =>
                        update(
                          line.id,
                          isBn
                            ? { description_bn: event.target.value }
                            : { description_en: event.target.value },
                        )
                      }
                      placeholder={isBn ? 'বিবরণ' : 'Description'}
                    />
                  </td>
                  <td className="py-2">
                    <input
                      className="ql-input !py-1.5 font-mono text-xs"
                      value={line.hs_code}
                      onChange={(event) => update(line.id, { hs_code: event.target.value })}
                      placeholder="8471.30.00"
                    />
                  </td>
                  <td className="py-2">
                    <input
                      type="number"
                      min={1}
                      step={1}
                      className="ql-input !py-1.5 text-right font-money text-xs"
                      value={line.quantity}
                      onChange={(event) =>
                        update(line.id, { quantity: Math.max(1, Number(event.target.value) || 1) })
                      }
                    />
                  </td>
                  <td className="py-2 text-xs text-ql-ink-muted">{isBn ? line.unit_bn : line.unit_en}</td>
                  <td className="py-2">
                    <input
                      className="ql-input !py-1.5 text-right font-money text-xs"
                      value={line.unit_price_text}
                      onChange={(event) => update(line.id, { unit_price_text: event.target.value })}
                    />
                  </td>
                  <td className="py-2 text-right font-money text-xs font-semibold text-ql-ink">
                    {money(value, { symbol: false })}
                  </td>
                  <td className="py-2">
                    <select
                      className="ql-input !py-1.5 text-xs"
                      value={line.tax_category}
                      onChange={(event) => update(line.id, { tax_category: event.target.value as TaxCategory })}
                    >
                      {VAT_CATEGORIES.map((category) => (
                        <option key={category} value={category}>
                          {categoryLabel(category, isBn)}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2">
                    <button
                      type="button"
                      disabled={lines.length === 1}
                      onClick={() => onChange(lines.filter((entry) => entry.id !== line.id))}
                      className="rounded-ql-control p-1.5 text-ql-ink-subtle transition hover:bg-ql-danger-soft hover:text-ql-danger disabled:opacity-30"
                      title={isBn ? 'লাইন মুছুন' : 'Remove line'}
                      aria-label={isBn ? 'লাইন মুছুন' : 'Remove line'}
                    >
                      <Trash2 size={14} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-ql-surface-muted">
              <td colSpan={6} className="px-3 py-2 text-right text-xs font-semibold text-ql-ink-muted">
                {isBn ? 'মোট' : 'Totals'}
              </td>
              <td className="px-3 py-2 text-right font-money text-xs font-semibold text-ql-ink">
                {money(totalBase, { symbol: false })}
              </td>
              <td colSpan={2} className="px-3 py-2 text-xs text-ql-ink-muted">
                {isBn ? 'আনুমানিক ভ্যাট' : 'Est. VAT'} {money(estimatedVat)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}

// ---------------------------------------------------------------------------------------------
// Register controls
// ---------------------------------------------------------------------------------------------

export function SearchFilterBar({
  query,
  onQuery,
  status,
  onStatus,
  statuses,
  isBn,
  right,
}: {
  query: string;
  onQuery: (value: string) => void;
  status: string;
  onStatus: (value: string) => void;
  statuses: Array<{ id: string; labelEn: string; labelBn: string }>;
  isBn: boolean;
  right?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ql-border px-5 py-3">
      <div className="flex flex-1 flex-wrap items-center gap-2">
        <label className="relative min-w-[220px] flex-1 sm:max-w-[340px]">
          <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-ql-ink-subtle" />
          <input
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            className="ql-input !py-1.5 pl-8 text-[13px]"
            placeholder={
              isBn
                ? 'চালান / মূসক সিরিয়াল / পক্ষ দিয়ে খুঁজুন…'
                : 'Search invoice, Mushak serial or party…'
            }
          />
        </label>
        <div className="ql-seg">
          {statuses.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="ql-seg-item"
              data-active={status === entry.id}
              onClick={() => onStatus(entry.id)}
            >
              {isBn ? entry.labelBn : entry.labelEn}
            </button>
          ))}
        </div>
      </div>
      {right}
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'POSTED' || status === 'SETTLED' || status === 'RECONCILED'
      ? 'bg-ql-brand-soft text-ql-brand'
      : status === 'REVERSED'
        ? 'bg-ql-danger-soft text-ql-danger'
        : status === 'DRAFT'
          ? 'bg-ql-surface-muted text-ql-ink-muted'
          : 'bg-ql-warning-soft text-ql-warning';
  return (
    <span className={`inline-flex items-center rounded-full border border-ql-border px-2.5 py-0.5 text-xs font-semibold ${tone}`}>
      {status}
    </span>
  );
}

export function EmptyRegister({ colSpan, isBn, messageEn, messageBn }: { colSpan: number; isBn: boolean; messageEn: string; messageBn: string }) {
  return (
    <tr>
      <td colSpan={colSpan} className="px-4 py-12 text-center">
        <div className="mx-auto flex max-w-sm flex-col items-center gap-2">
          <span className="grid h-10 w-10 place-items-center rounded-ql-control bg-ql-surface-muted text-ql-ink-subtle">
            <Banknote size={18} />
          </span>
          <p className="text-[13px] font-semibold text-ql-ink">{isBn ? messageBn : messageEn}</p>
          <p className="text-xs text-ql-ink-muted">
            {isBn ? 'উপরের ফর্মটি পূরণ করে প্রথম দলিল পোস্ট করুন।' : 'Fill the voucher above to post the first document.'}
          </p>
        </div>
      </td>
    </tr>
  );
}

export function VerifiedChip({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ql-brand-soft px-2.5 py-0.5 text-xs font-semibold text-ql-brand">
      <BadgeCheck size={12} /> {label}
    </span>
  );
}

export function TreasuryChip({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ql-warning-soft px-2.5 py-0.5 text-xs font-semibold text-ql-warning">
      <Landmark size={12} /> {label}
    </span>
  );
}
