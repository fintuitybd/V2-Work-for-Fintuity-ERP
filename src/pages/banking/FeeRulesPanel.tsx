import { useCallback, useEffect, useMemo, useState } from 'react';
import { Landmark, Loader2, Plus, RefreshCw } from 'lucide-react';
import type { BankAccount, SetupAccount } from '../../setup/api';
import type { BankFeeRule } from '../../banking/api';
import { bankingApi } from '../../banking/api';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { SpreadsheetGrid } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Notice } from '../setup/setupUi';
import { formatDate, statusChip, todayIso } from './bankingUi';

function percentToBps(value: string): number | null {
  const text = value.trim();
  if (!/^(?:0|[1-9][0-9]*)(?:\.[0-9]{1,2})?$/.test(text)) return null;
  const [whole = '', fraction = ''] = text.split('.');
  return Number(whole) * 100 + Number((fraction + '00').slice(0, 2));
}

export function FeeRulesPanel({
  companyId,
  banks,
  accounts,
  selectedBankId,
  canManage,
  refreshKey,
  onChanged,
}: {
  companyId: string;
  banks: BankAccount[];
  accounts: SetupAccount[];
  selectedBankId: string;
  canManage: boolean;
  refreshKey: number;
  onChanged: () => void;
}) {
  const { locale } = usePreferences();
  const L = useCallback((en: string, bn: string) => localized(locale, en, bn), [locale]);
  const [rules, setRules] = useState<BankFeeRule[]>([]);
  const [bankAccountId, setBankAccountId] = useState(selectedBankId);
  const [ratePercent, setRatePercent] = useState('');
  const [fixedPoisha, setFixedPoisha] = useState('0.00');
  const [feeAccountId, setFeeAccountId] = useState('');
  const [policyReference, setPolicyReference] = useState('');
  const [effectiveFrom, setEffectiveFrom] = useState(todayIso());
  const [effectiveTo, setEffectiveTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmRule, setConfirmRule] = useState<BankFeeRule | null>(null);

  const expenseAccounts = useMemo(
    () => accounts.filter((account) => account.isActive && account.accountType === 'EXPENSE'),
    [accounts],
  );
  const activeBanks = useMemo(() => banks.filter((bank) => bank.status === 'ACTIVE'), [banks]);

  useEffect(() => {
    setBankAccountId(selectedBankId);
  }, [selectedBankId]);

  const load = useCallback(async () => {
    if (!companyId) return;
    setError(null);
    try {
      const response = await bankingApi.feeRules(companyId, { includeInactive: true });
      setRules(response.rules);
    } catch (caught) {
      setError(apiErrorMessage(caught));
    }
  }, [companyId]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const create = async (): Promise<void> => {
    const rateBps = ratePercent.trim() ? percentToBps(ratePercent) : 0;
    if (rateBps === null) {
      setError(
        L(
          'Enter the percentage rate with up to 2 decimals, for example 1.50.',
          'সর্বোচ্চ ২ দশমিক ঘরসহ শতাংশ হার লিখুন, যেমন 1.50।',
        ),
      );
      return;
    }
    if (!bankAccountId || !feeAccountId) {
      setError(
        L(
          'Choose the bank/MFS account and the fee expense account.',
          'ব্যাংক/এমএফএস হিসাব এবং ফি ব্যয় হিসাব নির্বাচন করুন।',
        ),
      );
      return;
    }
    if (policyReference.trim().length < 3) {
      setError(
        L(
          'Enter the provider contract, tariff or approval reference for this fee rule.',
          'এই ফি নিয়মের জন্য সেবাদাতার চুক্তি, ট্যারিফ বা অনুমোদন রেফারেন্স লিখুন।',
        ),
      );
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const response = await bankingApi.createFeeRule(companyId, {
        bankAccountId,
        rateBps,
        fixedPoisha: fixedPoisha || '0.00',
        feeAccountId,
        policyReference: policyReference.trim(),
        effectiveFrom,
        effectiveTo: effectiveTo || null,
      });
      setNotice(
        L(
          `Fee rule created for ${response.rule.bankAccountName}. The rate is configuration, not a universal default.`,
          `${response.rule.bankAccountName}-এর জন্য ফি নিয়ম তৈরি হয়েছে। এই হারটি নির্ধারিত কনফিগারেশন, সর্বজনীন ডিফল্ট নয়।`,
        ),
      );
      setRatePercent('');
      setFixedPoisha('0.00');
      setPolicyReference('');
      setEffectiveFrom(todayIso());
      setEffectiveTo('');
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  const confirmToggleStatus = async (): Promise<void> => {
    if (!confirmRule) return;
    const next = confirmRule.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setBusy(true);
    setError(null);
    try {
      await bankingApi.setFeeRuleStatus(companyId, confirmRule.id, next);
      setConfirmRule(null);
      await load();
      onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught));
    } finally {
      setBusy(false);
    }
  };

  if (!canManage) {
    return (
      <Notice
        message={L(
          'Only a controller or administrator can configure fee rules. You can still view the effective configuration.',
          'শুধুমাত্র কন্ট্রোলার বা প্রশাসক ফি নিয়ম কনফিগার করতে পারেন। আপনি কার্যকর কনফিগারেশন দেখতে পারবেন।',
        )}
        tone="warning"
      />
    );
  }

  return (
    <div className="space-y-4">
      <section className="ql-apple-card ql-card-pad">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-[20px] font-semibold text-ql-ink">
              {L('Bank and MFS fee rules', 'ব্যাংক ও এমএফএস ফি নিয়ম')}
            </h2>
            <p className="mt-1 max-w-3xl text-[13px] leading-relaxed text-ql-ink-muted">
              {L(
                'No 1.5% default is seeded or assumed. Each rule names its account, rate, fixed fee, expense account, effective period and evidence reference. A manual fee override must also carry a reason and evidence.',
                'কোনো ১.৫% ডিফল্ট অনুমান করা হয় না। প্রতিটি নিয়মে হিসাব, হার, নির্দিষ্ট ফি, ব্যয় হিসাব, কার্যকর সময়কাল ও প্রমাণ রেফারেন্স নির্ধারিত থাকে। ম্যানুয়াল ফি পরিবর্তনের ক্ষেত্রেও কারণ ও প্রমাণ থাকতে হবে।',
              )}
            </p>
          </div>
          <button type="button" onClick={() => void load()} disabled={busy} className="ql-btn ql-btn-secondary min-h-11 text-[13px]">
            {busy ? <Loader2 size={15} aria-hidden="true" className="animate-spin" /> : <RefreshCw size={15} aria-hidden="true" />}{' '}
            {L('Refresh', 'রিফ্রেশ')}
          </button>
        </div>

        {error ? <div className="mt-4"><ErrorBanner message={error} /></div> : null}
        {notice ? <div className="mt-4"><Notice message={notice} tone="success" /></div> : null}

        <div className="mt-4">
          <SpreadsheetGrid
            locale={locale}
            title={L('Fee Rule Entry Sheet', 'ফি নিয়ম এন্ট্রি শিট')}
            subtitle={L(
              'Enter bank/MFS tariff parameters inline across one spreadsheet row',
              'এক সারিতে ব্যাংক/এমএফএস ট্যারিফ ও ব্যয় হিসাব লিখুন',
            )}
            toolbarRight={
              <button type="button" onClick={() => void create()} disabled={busy} className="ql-btn ql-btn-primary px-3 py-1.5 text-[12.5px]">
                {busy ? <Loader2 size={14} aria-hidden="true" className="animate-spin" /> : <Plus size={14} aria-hidden="true" />}{' '}
                {L('Create fee rule', 'ফি নিয়ম তৈরি করুন')}
              </button>
            }
          >
            <table className="ql-sheet min-w-[1040px]">
              <thead>
                <tr>
                  <th style={{ width: '210px' }}>{L('Bank / MFS account *', 'ব্যাংক / এমএফএস হিসাব *')}</th>
                  <th className="text-right" style={{ width: '92px' }}>{L('Rate (%)', 'হার (%)')}</th>
                  <th className="text-right" style={{ width: '108px' }}>{L('Fixed (BDT)', 'নির্দিষ্ট ফি')}</th>
                  <th style={{ width: '210px' }}>{L('Fee expense GL *', 'ফি ব্যয় হিসাব *')}</th>
                  <th style={{ minWidth: '170px' }}>{L('Policy / contract ref *', 'নীতি / চুক্তি রেফারেন্স *')}</th>
                  <th style={{ width: '132px' }}>{L('From *', 'শুরু *')}</th>
                  <th style={{ width: '132px' }}>{L('To', 'শেষ')}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>
                    <select
                      className="ql-sheet-select"
                      aria-label={L('Bank / MFS account', 'ব্যাংক / এমএফএস হিসাব')}
                      value={bankAccountId}
                      onChange={(event) => setBankAccountId(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">{L('Choose account…', 'নির্বাচন…')}</option>
                      {activeBanks.map((bank) => (
                        <option key={bank.id} value={bank.id}>{bank.name} · {humanizeEnumLabel(bank.kind, locale)}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-sheet-num"
                      aria-label={L('Rate (%)', 'হার (%)')}
                      value={ratePercent}
                      onChange={(event) => setRatePercent(event.target.value)}
                      inputMode="decimal"
                      placeholder="1.50"
                      disabled={busy}
                      title={L('Use 0 if the fee is fixed only.', 'শুধু নির্দিষ্ট ফি হলে 0 ব্যবহার করুন।')}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-sheet-num"
                      aria-label={L('Fixed fee (BDT)', 'নির্দিষ্ট ফি (টাকা)')}
                      value={fixedPoisha}
                      onChange={(event) => setFixedPoisha(event.target.value)}
                      inputMode="decimal"
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <select
                      className="ql-sheet-select"
                      aria-label={L('Fee expense account', 'ফি ব্যয় হিসাব')}
                      value={feeAccountId}
                      onChange={(event) => setFeeAccountId(event.target.value)}
                      disabled={busy}
                    >
                      <option value="">{L('Choose expense GL…', 'ব্যয় হিসাব…')}</option>
                      {expenseAccounts.map((account) => (
                        <option key={account.id} value={account.id}>{account.code} — {account.nameEn}</option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input"
                      aria-label={L('Policy / contract reference', 'নীতি / চুক্তি রেফারেন্স')}
                      value={policyReference}
                      onChange={(event) => setPolicyReference(event.target.value)}
                      maxLength={500}
                      placeholder={L('Tariff / contract ref', 'ট্যারিফ / চুক্তি রেফারেন্স')}
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num"
                      aria-label={L('Effective from', 'কার্যকর শুরু')}
                      type="date"
                      value={effectiveFrom}
                      onChange={(event) => setEffectiveFrom(event.target.value)}
                      disabled={busy}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num"
                      aria-label={L('Effective to', 'কার্যকর শেষ')}
                      type="date"
                      value={effectiveTo}
                      onChange={(event) => setEffectiveTo(event.target.value)}
                      disabled={busy}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </SpreadsheetGrid>
        </div>
        {expenseAccounts.length === 0 ? (
          <div className="mt-3">
            <Notice
              message={L(
                'The chart of accounts has no active EXPENSE account. Create a bank/MFS fee expense account before configuring a rule.',
                'হিসাব তালিকায় কোনো সক্রিয় ব্যয় (EXPENSE) হিসাব নেই। নিয়ম তৈরির আগে একটি ব্যাংক/এমএফএস ফি ব্যয় হিসাব তৈরি করুন।',
              )}
              tone="warning"
            />
          </div>
        ) : null}
      </section>

      <section className="ql-apple-card overflow-hidden">
        <div className="ql-card-header">
          <div>
            <h2 className="flex items-center gap-2 text-[18px] font-semibold text-ql-ink">
              <Landmark size={16} aria-hidden="true" className="text-ql-ink-muted" />
              {L('Fee rule register', 'ফি নিয়ম নিবন্ধন')}
            </h2>
          </div>
          <span className="ql-badge ql-badge-neutral ql-num">{rules.length} {L('rule(s)', 'টি নিয়ম')}</span>
        </div>
        {rules.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-ql-ink-muted">
            {L(
              'No fee rule is configured. Fee posting will be rejected until a rule exists or an evidence-backed override is entered.',
              'কোনো ফি নিয়ম কনফিগার করা নেই। নিয়ম তৈরি বা প্রমাণসহ ম্যানুয়াল সমন্বয় না দেওয়া পর্যন্ত ফি পোস্টিং প্রত্যাখ্যাত হবে।',
            )}
          </p>
        ) : (
          <DataTableContainer>
            <table className="ql-table w-full min-w-[920px] text-left text-xs">
              <caption className="sr-only">{L('Configured bank and MFS fee rules', 'কনফিগারকৃত ব্যাংক ও এমএফএস ফি নিয়ম')}</caption>
              <thead>
                <tr>
                  <th scope="col">{L('Account', 'হিসাব')}</th>
                  <th scope="col" className="text-right">{L('Rate', 'হার')}</th>
                  <th scope="col" className="text-right">{L('Fixed', 'নির্দিষ্ট ফি')}</th>
                  <th scope="col">{L('Fee account', 'ফি ব্যয় হিসাব')}</th>
                  <th scope="col">{L('Effective', 'কার্যকর সময়কাল')}</th>
                  <th scope="col">{L('Policy evidence', 'নীতি প্রমাণ')}</th>
                  <th scope="col">{L('Status', 'অবস্থা')}</th>
                  <th scope="col" className="text-right">{L('Action', 'পদক্ষেপ')}</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule) => (
                  <tr key={rule.id} className={rule.status === 'ACTIVE' ? '' : 'bg-ql-surface-muted/30 text-ql-ink-muted'}>
                    <td>
                      <span className="font-semibold text-ql-ink">{rule.bankAccountName}</span>
                      <span className="mt-0.5 block text-ql-ink-muted">{rule.provider ?? '—'}</span>
                    </td>
                    <td className="ql-num text-right">{(rule.rateBps / 100).toFixed(2)}%</td>
                    <td className="ql-num text-right">{rule.fixedBdt}</td>
                    <td>{rule.feeAccountCode} — {rule.feeAccountName}</td>
                    <td className="ql-num">{formatDate(rule.effectiveFrom)}{rule.effectiveTo ? ` → ${formatDate(rule.effectiveTo)}` : ` → ${L('open', 'চলমান')}`}</td>
                    <td className="max-w-[260px]">
                      <span className="line-clamp-2">{rule.policyReference}</span>
                    </td>
                    <td>{statusChip(rule.status, locale)}</td>
                    <td className="text-right">
                      <button type="button" onClick={() => setConfirmRule(rule)} disabled={busy} className="ql-btn ql-btn-secondary min-h-9 text-xs">
                        {rule.status === 'ACTIVE' ? L('Deactivate', 'নিষ্ক্রিয় করুন') : L('Reactivate', 'পুনরায় সক্রিয় করুন')}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </DataTableContainer>
        )}
      </section>

      <ConfirmDialog
        open={Boolean(confirmRule)}
        onClose={() => setConfirmRule(null)}
        onConfirm={() => void confirmToggleStatus()}
        locale={locale}
        loading={busy}
        tone={confirmRule?.status === 'ACTIVE' ? 'warning' : 'brand'}
        title={
          confirmRule?.status === 'ACTIVE'
            ? L('Deactivate fee rule?', 'ফি নিয়ম নিষ্ক্রিয় করবেন?')
            : L('Reactivate fee rule?', 'ফি নিয়ম পুনরায় সক্রিয় করবেন?')
        }
        description={
          confirmRule
            ? confirmRule.status === 'ACTIVE'
              ? L(
                  `Deactivate the ${(confirmRule.rateBps / 100).toFixed(2)}% fee rule for ${confirmRule.bankAccountName}? Existing fee postings keep their recorded basis.`,
                  `${confirmRule.bankAccountName}-এর ${(confirmRule.rateBps / 100).toFixed(2)}% ফি নিয়ম নিষ্ক্রিয় করবেন? পূর্বের ফি পোস্টিংগুলোর রেকর্ড অপরিবর্তিত থাকবে।`,
                )
              : L(
                  `Reactivate the ${(confirmRule.rateBps / 100).toFixed(2)}% fee rule for ${confirmRule.bankAccountName}? Overlapping active rules are rejected.`,
                  `${confirmRule.bankAccountName}-এর ${(confirmRule.rateBps / 100).toFixed(2)}% ফি নিয়ম পুনরায় সক্রিয় করবেন? সমান্তরাল সক্রিয় নিয়ম থাকলে তা প্রত্যাখ্যাত হবে।`,
                )
            : undefined
        }
        confirmLabel={
          confirmRule?.status === 'ACTIVE'
            ? L('Deactivate rule', 'নিষ্ক্রিয় করুন')
            : L('Reactivate rule', 'সক্রিয় করুন')
        }
      />
    </div>
  );
}
