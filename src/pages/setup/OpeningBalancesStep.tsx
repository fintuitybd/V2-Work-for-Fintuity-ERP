import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ForwardedRef,
} from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Loader2, Save, Scale, Send } from 'lucide-react';
import { usePreferences } from '../../preferences/AppPreferences';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { DataTableContainer } from '../../components/ui/DataTable';
import { EntityCombobox, type EntityComboboxOption } from '../../components/ui/EntityCombobox';
import { SheetRemoveButton, SpreadsheetGrid, useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized, type Locale } from '../../core/i18n';
import { bdtToPoisha, formatCount, formatPoisha } from '../../core/money';
import { normalizeNumericPaste } from '../../core/automation/entryAutomation';
import { setupApi, type FiscalPeriod, type OpeningBatch, type SetupAccount } from '../../setup/api';
import { apiErrorMessage, ErrorBanner, Notice } from './setupUi';
import type { SetupStepHandle } from './setupExit';

interface EditorLine {
  key: string;
  accountId: string;
  scheduleType: string;
  name: string;
  reference: string;
  dueDate: string;
  quantity: string;
  unitCost: string;
  assetClass: string;
  usefulLifeMonths: string;
  accumulatedDepreciation: string;
  debit: string;
  credit: string;
  memo: string;
}

function lineKey(): string {
  return `line-${Math.random().toString(36).slice(2, 10)}`;
}

function blankLine(): EditorLine {
  return {
    key: lineKey(),
    accountId: '',
    scheduleType: 'ACCOUNT',
    name: '',
    reference: '',
    dueDate: '',
    quantity: '',
    unitCost: '',
    assetClass: '',
    usefulLifeMonths: '',
    accumulatedDepreciation: '',
    debit: '',
    credit: '',
    memo: '',
  };
}

function nonZeroInput(raw: string): string {
  const parsed = parseAmount(raw);
  if (parsed === 0n) return '';
  return raw;
}

function fromBatch(batch: OpeningBatch): EditorLine[] {
  return batch.lines.map((line) => ({
    key: line.id,
    accountId: line.accountId,
    scheduleType: line.scheduleType,
    name: line.schedule.name ?? '',
    reference: line.schedule.reference ?? '',
    dueDate: line.schedule.dueDate ?? '',
    quantity: line.schedule.quantity ?? '',
    unitCost: line.schedule.unitCost ?? '',
    assetClass: line.schedule.assetClass ?? '',
    usefulLifeMonths: line.schedule.usefulLifeMonths?.toString() ?? '',
    accumulatedDepreciation: line.schedule.accumulatedDepreciation ?? '',
    debit: nonZeroInput(line.debitBdt),
    credit: nonZeroInput(line.creditBdt),
    memo: line.memo ?? '',
  }));
}

function parseAmount(value: string): bigint | null {
  if (!value.trim()) return 0n;
  try {
    const parsed = bdtToPoisha(value);
    return parsed < 0n ? null : parsed;
  } catch {
    return null;
  }
}

function schedulePayload(line: EditorLine): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (line.name.trim()) payload.name = line.name.trim();
  if (line.reference.trim()) payload.reference = line.reference.trim();
  if (line.dueDate) payload.dueDate = line.dueDate;
  if (line.quantity.trim()) payload.quantity = line.quantity.trim();
  if (line.unitCost.trim()) payload.unitCost = line.unitCost.trim();
  if (line.assetClass.trim()) payload.assetClass = line.assetClass.trim();
  if (line.usefulLifeMonths.trim()) payload.usefulLifeMonths = Number(line.usefulLifeMonths);
  if (line.accumulatedDepreciation.trim()) payload.accumulatedDepreciation = line.accumulatedDepreciation.trim();
  return payload;
}

function BatchEditor({
  companyId,
  accounts,
  periods,
  batch,
  canDraft,
  canSubmit,
  onChanged,
  stepRef,
  onDirtyChange,
}: {
  companyId: string;
  accounts: SetupAccount[];
  periods: FiscalPeriod[];
  batch: OpeningBatch | null;
  canDraft: boolean;
  canSubmit: boolean;
  onChanged: () => Promise<void>;
  stepRef?: ForwardedRef<SetupStepHandle>;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { locale, numeralScript, grouping } = usePreferences();
  const activeAccounts = useMemo(() => accounts.filter((account) => account.isActive), [accounts]);
  const accountOptions = useMemo<EntityComboboxOption[]>(
    () =>
      activeAccounts.map((account) => ({
        id: account.id,
        value: account.id,
        code: account.code,
        label: account.nameEn,
        labelBn: account.nameBn,
        badge: humanizeEnumLabel(account.accountType, locale),
        sublabel:
          account.isControl && account.controlSubledger
            ? humanizeEnumLabel(account.controlSubledger, locale)
            : undefined,
      })),
    [activeAccounts, locale],
  );
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const initialDate = batch?.batchDate ?? periods[0]?.startDate ?? '';
  const initialRef = batch?.evidenceReference ?? '';
  const initialNote = batch?.evidenceNote ?? '';
  const initialSignature = useMemo(() => {
    if (!batch) return '';
    return JSON.stringify(
      fromBatch(batch).map(({ key: _key, ...rest }) => rest),
    );
  }, [batch]);
  const [batchDate, setBatchDate] = useState(initialDate);
  const [evidenceReference, setEvidenceReference] = useState(initialRef);
  const [evidenceNote, setEvidenceNote] = useState(initialNote);
  const [lines, setLines] = useState<EditorLine[]>(() => (batch ? fromBatch(batch) : [blankLine(), blankLine()]));
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [details, setDetails] = useState<unknown>(undefined);
  const [notice, setNotice] = useState<string | null>(null);

  const isDirty = useMemo(() => {
    if (!canDraft) return false;
    if (batchDate !== initialDate || evidenceReference !== initialRef || evidenceNote !== initialNote) {
      return true;
    }
    if (!batch) {
      return lines.some(
        (line) =>
          Boolean(line.accountId) ||
          Boolean(line.name.trim()) ||
          Boolean(line.reference.trim()) ||
          Boolean(line.debit.trim()) ||
          Boolean(line.credit.trim()) ||
          Boolean(line.memo.trim()),
      );
    }
    const currentSig = JSON.stringify(lines.map(({ key: _key, ...rest }) => rest));
    return currentSig !== initialSignature;
  }, [batch, batchDate, canDraft, evidenceNote, evidenceReference, initialDate, initialNote, initialRef, initialSignature, lines]);

  useEffect(() => {
    onDirtyChange?.(isDirty);
  }, [isDirty, onDirtyChange]);

  const totals = useMemo(() => {
    let debit = 0n;
    let credit = 0n;
    let invalid = false;
    for (const line of lines) {
      const d = parseAmount(line.debit);
      const c = parseAmount(line.credit);
      if (d === null || c === null) invalid = true;
      else {
        debit += d;
        credit += c;
      }
    }
    return { debit, credit, difference: debit - credit, balanced: debit === credit && debit > 0n, invalid };
  }, [lines]);

  const setLine = <K extends keyof EditorLine>(key: string, field: K, value: EditorLine[K]): void => {
    setLines((current) => current.map((line) => (line.key === key ? { ...line, [field]: value } : line)));
  };

  const setAmount = (key: string, side: 'debit' | 'credit', rawValue: string): void => {
    const value = rawValue.includes('৳') || rawValue.includes(',') ? normalizeNumericPaste(rawValue) : rawValue;
    setLines((current) =>
      current.map((line) => {
        if (line.key !== key) return line;
        const parsed = parseAmount(value);
        const hasPositive = parsed !== null && parsed > 0n;
        if (side === 'debit') {
          return { ...line, debit: value, credit: hasPositive ? '' : line.credit };
        }
        return { ...line, credit: value, debit: hasPositive ? '' : line.debit };
      }),
    );
  };

  const addOpeningRows = (count = 1): void =>
    setLines((current) => [...current, ...Array.from({ length: count }, () => blankLine())]);

  const autoBalanceOpening = (): void => {
    setLines((current) => {
      if (current.length < 2) return current;
      const last = current.length - 1;
      let deb = 0n;
      let cr = 0n;
      for (let i = 0; i < last; i++) {
        deb += parseAmount(current[i]!.debit) ?? 0n;
        cr += parseAmount(current[i]!.credit) ?? 0n;
      }
      const diff = deb - cr;
      if (diff === 0n) return current;
      const next = [...current];
      const target = { ...next[last]! };
      if (diff > 0n) {
        target.debit = '';
        target.credit = (Number(diff) / 100).toFixed(2);
      } else {
        target.debit = (Number(-diff) / 100).toFixed(2);
        target.credit = '';
      }
      next[last] = target;
      return next;
    });
  };

  const handleOpeningPaste = (matrix: string[][], startRow: number, startColKey: string) => {
    if (readOnly) return;
    const cols = ['account', 'scheduleType', 'name', 'reference', 'debit', 'credit', 'memo'];
    const offset = Math.max(0, cols.indexOf(startColKey));
    setLines((current) => {
      const next = [...current];
      matrix.forEach((cells, rIdx) => {
        const targetIdx = startRow + rIdx;
        while (next.length <= targetIdx) next.push(blankLine());
        const copy = { ...next[targetIdx]! };
        cells.forEach((raw, cIdx) => {
          const col = cols[offset + cIdx];
          const val = raw.trim();
          if (!col || !val) return;
          if (col === 'account') {
            const code = val.split(/[\s—-]+/)[0]?.trim().toLowerCase();
            const found =
              activeAccounts.find((a) => a.code.toLowerCase() === code || a.code.toLowerCase() === val.toLowerCase()) ??
              activeAccounts.find((a) => a.nameEn.toLowerCase().includes(val.toLowerCase()));
            if (found) copy.accountId = found.id;
          } else if (col === 'scheduleType') {
            const up = val.toUpperCase();
            if (['ACCOUNT', 'PARTY', 'ITEM', 'FIXED_ASSET'].includes(up)) copy.scheduleType = up;
          } else if (col === 'name') copy.name = val;
          else if (col === 'reference') copy.reference = val;
          else if (col === 'debit') {
            const n = normalizeNumericPaste(val);
            if (n) {
              copy.debit = n;
              if (Number(n) > 0) copy.credit = '';
            }
          } else if (col === 'credit') {
            const n = normalizeNumericPaste(val);
            if (n) {
              copy.credit = n;
              if (Number(n) > 0) copy.debit = '';
            }
          } else if (col === 'memo') copy.memo = val;
        });
        next[targetIdx] = copy;
      });
      return next;
    });
  };

  const { containerRef: sheetContainerRef, handleCellKeyDown, handleCellPaste } = useSpreadsheetNavigation({
    rowCount: lines.length,
    onAddRow: canDraft ? () => addOpeningRows(1) : undefined,
    onPasteRows: handleOpeningPaste,
  });

  const payload = useCallback(() => ({
    batchDate,
    evidenceReference: evidenceReference.trim() || null,
    evidenceNote: evidenceNote.trim() || null,
    lines: lines.map((line) => ({
      accountId: line.accountId,
      scheduleType: line.scheduleType,
      schedule: schedulePayload(line),
      debit: line.debit.trim() || '0',
      credit: line.credit.trim() || '0',
      memo: line.memo.trim() || null,
    })),
  }), [batchDate, evidenceNote, evidenceReference, lines]);

  const persist = useCallback(async (): Promise<string | null> => {
    setSaving(true);
    setError(null);
    setDetails(undefined);
    setNotice(null);
    try {
      const input = payload();
      const result = batch
        ? await setupApi.updateOpeningBatch(companyId, batch.id, input)
        : await setupApi.createOpeningBatch(companyId, input);
      setNotice(
        batch
          ? localized(locale, 'Opening balances draft updated.', 'প্রারম্ভিক ব্যালেন্স খসড়া হালনাগাদ হয়েছে।')
          : localized(
              locale,
              'Opening balances draft saved—keep adding lines until debits match credits.',
              'প্রারম্ভিক ব্যালেন্স খসড়া সংরক্ষিত হয়েছে—ডেবিট ও ক্রেডিট সমান না হওয়া পর্যন্ত সারি যোগ করতে থাকুন।',
            ),
      );
      await onChanged();
      return result.batch.id;
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
      if (typeof window !== 'undefined') {
        window.setTimeout(() => errorBannerRef.current?.focus(), 0);
      }
      return null;
    } finally {
      setSaving(false);
    }
  }, [batch, companyId, locale, onChanged, payload]);

  useImperativeHandle(
    stepRef,
    () => ({
      isDirty: () => isDirty,
      save: async () => Boolean(await persist()),
    }),
    [isDirty, persist],
  );

  const requestSubmit = (): void => {
    if (!canSubmit) return;
    setError(null);
    if (!totals.balanced) {
      setError(
        localized(
          locale,
          'Balance total debits and credits first before submitting your opening trial balance.',
          'প্রারম্ভিক ট্রায়াল ব্যালেন্স জমা দেওয়ার আগে মোট ডেবিট ও ক্রেডিট সমান করুন।',
        ),
      );
      return;
    }
    if (!evidenceReference.trim()) {
      setError(
        localized(
          locale,
          'Record the evidence reference before submitting.',
          'জমা দেওয়ার আগে প্রমাণের সূত্র (রেফারেন্স) লিখুন।',
        ),
      );
      return;
    }
    setConfirmSubmitOpen(true);
  };

  const executeSubmit = async (): Promise<void> => {
    if (!canSubmit) return;
    setConfirmSubmitOpen(false);
    setSubmitting(true);
    try {
      const batchId = await persist();
      if (!batchId) return;
      const result = await setupApi.submitOpeningBatch(companyId, batchId);
      const statusText = humanizeEnumLabel(result.batch.status, locale);
      setNotice(
        localized(
          locale,
          `Batch submitted (${statusText}). It is ready for final approval and posting in the Ledger workspace.`,
          `ব্যাচটি জমা দেওয়া হয়েছে (${statusText})। এটি লেজার ওয়ার্কস্পেসে চূড়ান্ত অনুমোদন ও পোস্টিংয়ের জন্য প্রস্তুত।`,
        ),
      );
      await onChanged();
    } catch (caught) {
      setError(apiErrorMessage(caught, locale));
      setDetails((caught as { details?: unknown }).details);
    } finally {
      setSubmitting(false);
    }
  };

  const readOnly = !canDraft;
  const busy = readOnly || saving || submitting;

  return (
    <div className="space-y-4">
      {error ? (
        <div
          ref={errorBannerRef}
          tabIndex={-1}
          className="rounded-ql outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
        >
          <ErrorBanner message={error} details={details} locale={locale} />
        </div>
      ) : null}
      {notice ? <Notice message={notice} tone="success" /> : null}

      <div className="ql-sheet-meta md:grid-cols-3">
        <div className="ql-sheet-meta-cell">
          <label htmlFor="ob-date" className="ql-sheet-meta-label">
            {localized(locale, 'Opening-balance date', 'প্রারম্ভিক ব্যালেন্সের তারিখ')} *
          </label>
          <input
            id="ob-date"
            className="ql-num"
            type="date"
            value={batchDate}
            onChange={(event) => setBatchDate(event.target.value)}
            disabled={busy}
            title={localized(
              locale,
              'The date must fall inside a configured OPEN period.',
              'তারিখটি অবশ্যই একটি খোলা (OPEN) হিসাবকালের মধ্যে হতে হবে।',
            )}
          />
        </div>
        <div className="ql-sheet-meta-cell">
          <label htmlFor="ob-ref" className="ql-sheet-meta-label">
            {localized(locale, 'Evidence reference', 'প্রমাণ সূত্র / রেফারেন্স')} *
          </label>
          <input
            id="ob-ref"
            value={evidenceReference}
            onChange={(event) => setEvidenceReference(event.target.value)}
            maxLength={200}
            disabled={busy}
            placeholder={localized(locale, 'Example: Board resolution 2025-01', 'যেমন: বোর্ড রেজোলিউশন ২০২৫-০১')}
            title={localized(
              locale,
              'Board resolution, signed schedule, bank confirmation or audit reference.',
              'বোর্ড রেজোলিউশন, স্বাক্ষরিত বিবরণী, ব্যাংক কনফার্মেশন বা অডিট রেফারেন্স।',
            )}
          />
        </div>
        <div className="ql-sheet-meta-cell">
          <label htmlFor="ob-note" className="ql-sheet-meta-label">
            {localized(locale, 'Evidence note', 'প্রমাণ সংক্রান্ত নোট')}
          </label>
          <input
            id="ob-note"
            value={evidenceNote}
            onChange={(event) => setEvidenceNote(event.target.value)}
            maxLength={1000}
            disabled={busy}
            placeholder={localized(locale, 'Optional note', 'ঐচ্ছিক নোট')}
          />
        </div>
      </div>

      <SpreadsheetGrid
        containerRef={sheetContainerRef}
        locale={locale}
        title={localized(locale, 'Opening Trial Balance Sheet', 'প্রারম্ভিক ট্রায়াল ব্যালেন্স স্প্রেডশিট')}
        onAddRow={!readOnly ? () => addOpeningRows(1) : undefined}
        onAddMultipleRows={!readOnly ? (n) => addOpeningRows(n) : undefined}
        toolbarRight={
          !readOnly && lines.length >= 2 ? (
            <button type="button" onClick={autoBalanceOpening} className="ql-btn ql-btn-secondary px-2.5 py-1.5 text-[12.5px]">
              <Scale size={13} aria-hidden="true" />
              {localized(locale, 'Auto-balance last row', 'শেষ সারি সমান করুন')}
            </button>
          ) : null
        }
      >
        <table className="ql-sheet min-w-[1080px]">
          <caption className="sr-only">
            {localized(locale, 'Opening balance journal lines', 'প্রারম্ভিক ব্যালেন্স জার্নাল সারিগুলো')}
          </caption>
          <thead>
            <tr>
              <th scope="col" className="w-10 text-center">#</th>
              <th scope="col" className="min-w-[230px]">{localized(locale, 'Account', 'হিসাব')}</th>
              <th scope="col" className="w-36">{localized(locale, 'Schedule', 'শিডিউল')}</th>
              <th scope="col" className="w-40">{localized(locale, 'Party / Item / Asset', 'পক্ষ / পণ্য / সম্পদ')}</th>
              <th scope="col" className="w-32">{localized(locale, 'Ref / Due / Qty / Dep', 'রেফ / তারিখ / পরিমাণ')}</th>
              <th scope="col" className="ql-sheet-num w-32">{localized(locale, 'Debit (BDT)', 'ডেবিট (টাকা)')}</th>
              <th scope="col" className="ql-sheet-num w-32">{localized(locale, 'Credit (BDT)', 'ক্রেডিট (টাকা)')}</th>
              <th scope="col" className="min-w-[140px]">{localized(locale, 'Memo', 'মেমো')}</th>
              <th scope="col" className="w-12 text-center">
                <span className="sr-only">{localized(locale, 'Actions', 'কার্যক্রম')}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line, index) => {
              const lineNumLabel = formatCount(index + 1, numeralScript);
              return (
                <tr key={line.key}>
                  <td className="ql-sheet-rownum">{lineNumLabel}</td>
                  <td>
                    <EntityCombobox
                      compact
                      options={accountOptions}
                      value={line.accountId}
                      onChange={(nextId) => setLine(line.key, 'accountId', nextId)}
                      placeholder={localized(locale, 'Choose account…', 'হিসাব নির্বাচন করুন…')}
                      emptyMessage={localized(locale, 'No matching active accounts', 'মিলে যাওয়া কোনো সক্রিয় হিসাব নেই')}
                      disabled={busy}
                      allowClear={!busy}
                      data-sheet-row={index}
                      data-sheet-col="account"
                      onGridKeyDown={(e) => handleCellKeyDown(index, 'account', e)}
                      ariaLabel={localized(locale, `Account for line ${lineNumLabel}`, `সারি ${lineNumLabel}-এর হিসাব`)}
                    />
                  </td>
                  <td>
                    <select
                      className="ql-sheet-select"
                      value={line.scheduleType}
                      onChange={(event) => setLine(line.key, 'scheduleType', event.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(index, 'scheduleType', e)}
                      disabled={busy}
                      data-sheet-row={index}
                      data-sheet-col="scheduleType"
                      aria-label={localized(locale, `Schedule type for line ${lineNumLabel}`, `সারি ${lineNumLabel}-এর শিডিউলের ধরন`)}
                    >
                      <option value="ACCOUNT">{localized(locale, 'Account', 'হিসাব')}</option>
                      <option value="PARTY">{localized(locale, 'Party (AR/AP)', 'গ্রাহক / সরবরাহকারী')}</option>
                      <option value="ITEM">{localized(locale, 'Inventory', 'ইনভেন্টরি পণ্য')}</option>
                      <option value="FIXED_ASSET">{localized(locale, 'Fixed Asset', 'স্থায়ী সম্পদ')}</option>
                    </select>
                  </td>
                  <td>
                    {line.scheduleType === 'ACCOUNT' ? (
                      <div className="px-2 text-[12px] text-ql-ink-subtle">—</div>
                    ) : (
                      <input
                        className="ql-sheet-input"
                        value={line.name}
                        onChange={(e) => setLine(line.key, 'name', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'name', e)}
                        onPaste={(e) => handleCellPaste(index, 'name', e)}
                        disabled={busy}
                        maxLength={200}
                        placeholder={
                          line.scheduleType === 'FIXED_ASSET'
                            ? localized(locale, 'Asset class…', 'সম্পদ শ্রেণি…')
                            : line.scheduleType === 'ITEM'
                              ? localized(locale, 'Item name…', 'পণ্যের নাম…')
                              : localized(locale, 'Party name…', 'পক্ষের নাম…')
                        }
                        data-sheet-row={index}
                        data-sheet-col="name"
                      />
                    )}
                  </td>
                  <td>
                    {line.scheduleType === 'PARTY' ? (
                      <input
                        className="ql-sheet-input ql-num"
                        type="date"
                        value={line.dueDate}
                        onChange={(e) => setLine(line.key, 'dueDate', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'reference', e)}
                        disabled={busy}
                        data-sheet-row={index}
                        data-sheet-col="reference"
                        title={localized(locale, 'Due date', 'নির্ধারিত তারিখ')}
                      />
                    ) : line.scheduleType === 'ITEM' ? (
                      <div className="flex divide-x divide-ql-border">
                        <input
                          className="ql-sheet-input ql-num w-1/2 text-right"
                          value={line.quantity}
                          onChange={(e) => setLine(line.key, 'quantity', e.target.value)}
                          placeholder={localized(locale, 'Qty', 'সংখ্যা')}
                          disabled={busy}
                          data-sheet-row={index}
                          data-sheet-col="reference"
                        />
                        <input
                          className="ql-sheet-input ql-num w-1/2 text-right"
                          value={line.unitCost}
                          onChange={(e) => setLine(line.key, 'unitCost', e.target.value)}
                          placeholder={localized(locale, 'Cost', 'দর')}
                          disabled={busy}
                        />
                      </div>
                    ) : line.scheduleType === 'FIXED_ASSET' ? (
                      <div className="flex divide-x divide-ql-border">
                        <input
                          className="ql-sheet-input ql-num w-1/2 text-right"
                          value={line.usefulLifeMonths}
                          onChange={(e) => setLine(line.key, 'usefulLifeMonths', e.target.value)}
                          placeholder={localized(locale, 'Mos', 'মাস')}
                          disabled={busy}
                          data-sheet-row={index}
                          data-sheet-col="reference"
                        />
                        <input
                          className="ql-sheet-input ql-num w-1/2 text-right"
                          value={line.accumulatedDepreciation}
                          onChange={(e) => setLine(line.key, 'accumulatedDepreciation', e.target.value)}
                          placeholder={localized(locale, 'Dep', 'অবচয়')}
                          disabled={busy}
                        />
                      </div>
                    ) : (
                      <input
                        className="ql-sheet-input"
                        value={line.reference}
                        onChange={(e) => setLine(line.key, 'reference', e.target.value)}
                        onKeyDown={(e) => handleCellKeyDown(index, 'reference', e)}
                        placeholder={localized(locale, 'Ref…', 'রেফ…')}
                        disabled={busy}
                        data-sheet-row={index}
                        data-sheet-col="reference"
                      />
                    )}
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num text-right font-semibold"
                      value={line.debit}
                      onChange={(event) => setAmount(line.key, 'debit', event.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(index, 'debit', e)}
                      onPaste={(e) => handleCellPaste(index, 'debit', e)}
                      inputMode="decimal"
                      placeholder="0.00"
                      disabled={busy}
                      data-sheet-row={index}
                      data-sheet-col="debit"
                      aria-label={localized(locale, `Debit (BDT) for line ${lineNumLabel}`, `সারি ${lineNumLabel}-এর ডেবিট (টাকা)`)}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input ql-num text-right font-semibold"
                      value={line.credit}
                      onChange={(event) => setAmount(line.key, 'credit', event.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(index, 'credit', e)}
                      onPaste={(e) => handleCellPaste(index, 'credit', e)}
                      inputMode="decimal"
                      placeholder="0.00"
                      disabled={busy}
                      data-sheet-row={index}
                      data-sheet-col="credit"
                      aria-label={localized(locale, `Credit (BDT) for line ${lineNumLabel}`, `সারি ${lineNumLabel}-এর ক্রেডিট (টাকা)`)}
                    />
                  </td>
                  <td>
                    <input
                      className="ql-sheet-input"
                      value={line.memo}
                      onChange={(event) => setLine(line.key, 'memo', event.target.value)}
                      onKeyDown={(e) => handleCellKeyDown(index, 'memo', e)}
                      onPaste={(e) => handleCellPaste(index, 'memo', e)}
                      maxLength={500}
                      disabled={busy}
                      placeholder={localized(locale, 'Note…', 'নোট…')}
                      data-sheet-row={index}
                      data-sheet-col="memo"
                      aria-label={localized(locale, `Memo for line ${lineNumLabel}`, `সারি ${lineNumLabel}-এর মেমো`)}
                    />
                  </td>
                  <td className="ql-sheet-no-ring text-center">
                    {!readOnly ? (
                      <SheetRemoveButton
                        disabled={lines.length <= 1}
                        onClick={() => setLines((current) => current.filter((entry) => entry.key !== line.key))}
                        label={localized(locale, `Remove line ${lineNumLabel}`, `সারি ${lineNumLabel} মুছুন`)}
                      />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </SpreadsheetGrid>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-ql-border bg-ql-surface-muted/60 px-4 py-3">
        <dl className="flex flex-wrap gap-x-6 gap-y-2 text-[13px]">
          <div>
            <dt className="text-ql-ink-muted">{localized(locale, 'Debit', 'ডেবিট')}</dt>
            <dd className="ql-num font-semibold text-ql-ink">
              {formatPoisha(totals.debit, { locale, numeral: numeralScript, grouping })}
            </dd>
          </div>
          <div>
            <dt className="text-ql-ink-muted">{localized(locale, 'Credit', 'ক্রেডিট')}</dt>
            <dd className="ql-num font-semibold text-ql-ink">
              {formatPoisha(totals.credit, { locale, numeral: numeralScript, grouping })}
            </dd>
          </div>
          <div>
            <dt className="text-ql-ink-muted">{localized(locale, 'Difference', 'পার্থক্য')}</dt>
            <dd className={`ql-num font-semibold ${totals.balanced ? 'text-ql-success' : 'text-ql-danger'}`}>
              {formatPoisha(totals.difference, { locale, numeral: numeralScript, grouping })}
            </dd>
          </div>
        </dl>
        <span
          role="status"
          aria-live="polite"
          className={`ql-badge text-[12px] ${
            totals.balanced ? 'ql-badge-success' : totals.invalid ? 'ql-badge-danger' : 'ql-badge-neutral'
          }`}
        >
          {totals.balanced ? <CheckCircle2 size={12} aria-hidden="true" /> : null}
          {totals.balanced
            ? localized(locale, 'Balanced', 'সুষম')
            : totals.invalid
              ? localized(locale, 'Invalid amount', 'অবৈধ অঙ্ক')
              : localized(locale, 'Not balanced', 'সুষম নয়')}
        </span>
      </div>

      {!readOnly ? (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void persist()}
            disabled={saving || submitting}
            className="ql-btn ql-btn-secondary min-h-11 text-[14px]"
          >
            {saving ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            {localized(locale, 'Save draft', 'খসড়া সংরক্ষণ করুন')}
          </button>
          {canSubmit ? (
            <button
              type="button"
              onClick={requestSubmit}
              disabled={saving || submitting || !batchDate}
              className="ql-btn ql-btn-primary min-h-11 text-[14px]"
            >
              {submitting ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Send size={16} aria-hidden="true" />}
              {localized(locale, 'Save and submit for approval', 'সংরক্ষণ করে অনুমোদনের জন্য জমা দিন')}
            </button>
          ) : (
            <span className="self-center text-[12.5px] text-ql-ink-muted">
              {localized(
                locale,
                'Your role can prepare the draft but cannot submit it for posting.',
                'আপনার ভূমিকা খসড়া প্রস্তুত করতে পারে, তবে পোস্টিংয়ের জন্য জমা দিতে পারে না।',
              )}
            </span>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={confirmSubmitOpen}
        locale={locale}
        tone="brand"
        title={localized(locale, 'Submit opening balances for approval', 'অনুমোদনের জন্য প্রারম্ভিক ব্যালেন্স জমা দিন')}
        description={localized(
          locale,
          'Submit these opening balances for review? Once submitted, an approver can post them from the Ledger workspace.',
          'পর্যালোচনার জন্য এই প্রারম্ভিক ব্যালেন্সগুলো জমা দেবেন? জমা দেওয়ার পর অনুমোদনকারী লেজার ওয়ার্কস্পেস থেকে এগুলো পোস্ট করতে পারবেন।',
        )}
        confirmLabel={localized(locale, 'Submit for approval', 'অনুমোদনের জন্য জমা দিন')}
        loading={saving || submitting}
        onCancel={() => {
          if (!saving && !submitting) setConfirmSubmitOpen(false);
        }}
        onConfirm={() => {
          void executeSubmit();
        }}
      />
    </div>
  );
}

function formatLineAmount(
  raw: string,
  locale: Locale,
  numeral: 'latin' | 'bn',
  grouping: 'LAKH_CRORE' | 'MILLIONS',
): string {
  try {
    return formatPoisha(bdtToPoisha(raw), { locale, numeral, grouping });
  } catch {
    return raw;
  }
}

function ReadOnlyBatch({ batch }: { batch: OpeningBatch }) {
  const { locale, numeralScript, grouping } = usePreferences();
  const statusTone =
    batch.status === 'POSTED'
      ? 'ql-badge-success'
      : batch.status === 'REVERSED'
        ? 'ql-badge-danger'
        : 'ql-badge-warning';

  return (
    <div className="space-y-4">
      <Notice
        tone={batch.status === 'POSTED' ? 'success' : 'info'}
        message={
          batch.status === 'POSTED'
            ? localized(
                locale,
                `Your opening balances are posted as journal ${batch.journalNumber ?? ''}, giving your general ledger a clean starting point.`,
                `আপনার প্রারম্ভিক ব্যালেন্স জার্নাল ${batch.journalNumber ?? ''} হিসেবে পোস্ট করা হয়েছে এবং সাধারণ লেজার শুরু করার জন্য প্রস্তুত।`,
              )
            : batch.status === 'REVERSED'
              ? localized(
                  locale,
                  `This opening batch was reversed by journal ${batch.reversalJournalNumber ?? ''}.`,
                  `এই প্রারম্ভিক ব্যাচটি জার্নাল ${batch.reversalJournalNumber ?? ''} দ্বারা রিভার্স করা হয়েছে।`,
                )
              : localized(
                  locale,
                  `This batch is ${humanizeEnumLabel(batch.status, locale)} and awaiting approval in the Ledger workspace.`,
                  `এই ব্যাচটির অবস্থা ${humanizeEnumLabel(batch.status, locale)} এবং এটি লেজার ওয়ার্কস্পেসে অনুমোদনের অপেক্ষায় রয়েছে।`,
                )
        }
      />
      <dl className="grid gap-3 rounded-2xl border border-ql-border bg-ql-surface-muted/60 p-4 text-[13px] sm:grid-cols-4">
        <div>
          <dt className="text-ql-ink-muted">{localized(locale, 'Date / period', 'তারিখ / হিসাবকাল')}</dt>
          <dd className="mt-1 font-semibold text-ql-ink">
            <span className="ql-num">{batch.batchDate}</span> · <span className="ql-num">{batch.periodCode}</span>
          </dd>
        </div>
        <div>
          <dt className="text-ql-ink-muted">{localized(locale, 'Debit total', 'মোট ডেবিট')}</dt>
          <dd className="ql-num mt-1 font-semibold text-ql-ink">
            {formatPoisha(BigInt(batch.totalDebitPoisha), { locale, numeral: numeralScript, grouping })}
          </dd>
        </div>
        <div>
          <dt className="text-ql-ink-muted">{localized(locale, 'Credit total', 'মোট ক্রেডিট')}</dt>
          <dd className="ql-num mt-1 font-semibold text-ql-ink">
            {formatPoisha(BigInt(batch.totalCreditPoisha), { locale, numeral: numeralScript, grouping })}
          </dd>
        </div>
        <div>
          <dt className="text-ql-ink-muted">{localized(locale, 'Status', 'অবস্থা')}</dt>
          <dd className="mt-1">
            <span className={`ql-badge ${statusTone} text-[12px]`}>{humanizeEnumLabel(batch.status, locale)}</span>
          </dd>
        </div>
      </dl>
      <div className="rounded-2xl border border-ql-border p-4 text-[13px]">
        <p className="font-semibold text-ql-ink">{localized(locale, 'Evidence', 'প্রমাণ সূত্র')}</p>
        <p className="mt-1 text-ql-ink-muted">
          {batch.evidenceReference ?? localized(locale, 'Not recorded', 'নথিভুক্ত নয়')}
        </p>
        {batch.evidenceNote ? <p className="mt-1 text-[12px] text-ql-ink-subtle">{batch.evidenceNote}</p> : null}
        {batch.journalNumber ? (
          <p className="mt-2 text-[12px] text-ql-ink-muted">
            {localized(locale, 'Posted journal:', 'পোস্টকৃত জার্নাল:')}{' '}
            <span className="ql-num text-ql-ink">{batch.journalNumber}</span>
          </p>
        ) : null}
      </div>
      <DataTableContainer>
        <table className="ql-table w-full text-left text-[12.5px]">
          <caption className="sr-only">
            {localized(locale, 'Submitted opening balance lines', 'জমা দেওয়া প্রারম্ভিক ব্যালেন্স সারিগুলো')}
          </caption>
          <thead>
            <tr>
              <th scope="col">{localized(locale, 'Account', 'হিসাব')}</th>
              <th scope="col">{localized(locale, 'Schedule', 'শিডিউল')}</th>
              <th scope="col" className="text-right">{localized(locale, 'Debit', 'ডেবিট')}</th>
              <th scope="col" className="text-right">{localized(locale, 'Credit', 'ক্রেডিট')}</th>
              <th scope="col">{localized(locale, 'Memo', 'মেমো')}</th>
            </tr>
          </thead>
          <tbody>
            {batch.lines.map((line) => (
              <tr key={line.id}>
                <td>
                  <span className="ql-num text-ql-ink">{line.accountCode}</span>
                  <span className="ml-2 text-ql-ink-muted">{line.accountName}</span>
                </td>
                <td className="text-ql-ink-muted">
                  {humanizeEnumLabel(line.scheduleType, locale)}
                  {line.schedule.name ? ` · ${line.schedule.name}` : ''}
                </td>
                <td className="ql-num text-right text-ql-ink">
                  {formatLineAmount(line.debitBdt, locale, numeralScript, grouping)}
                </td>
                <td className="ql-num text-right text-ql-ink">
                  {formatLineAmount(line.creditBdt, locale, numeralScript, grouping)}
                </td>
                <td className="text-ql-ink-subtle">{line.memo ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </DataTableContainer>
      <Link to="/app/ledger" className="ql-btn ql-btn-primary min-h-11 text-[14px]">
        {localized(locale, 'Open ledger to approve or post', 'অনুমোদন বা পোস্ট করতে লেজার খুলুন')}
      </Link>
    </div>
  );
}

const OpeningBalancesStep = forwardRef<
  SetupStepHandle,
  {
    companyId: string;
    accounts: SetupAccount[];
    periods: FiscalPeriod[];
    batches: OpeningBatch[];
    canDraft: boolean;
    canSubmit: boolean;
    onChanged: () => Promise<void>;
    onDirtyChange?: (dirty: boolean) => void;
  }
>(function OpeningBalancesStep(
  {
    companyId,
    accounts,
    periods,
    batches,
    canDraft,
    canSubmit,
    onChanged,
    onDirtyChange,
  },
  ref,
) {
  const { locale } = usePreferences();
  const batch = batches[0] ?? null;
  const editorRef = useRef<SetupStepHandle | null>(null);

  useEffect(() => {
    if (batch && batch.status !== 'DRAFT') {
      onDirtyChange?.(false);
    }
  }, [batch, onDirtyChange]);

  useImperativeHandle(
    ref,
    () => ({
      isDirty: () => (batch && batch.status !== 'DRAFT' ? false : editorRef.current?.isDirty() ?? false),
      save: async () => (batch && batch.status !== 'DRAFT' ? true : (await editorRef.current?.save()) ?? true),
    }),
    [batch],
  );

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[20px] font-semibold tracking-[-0.03em] text-ql-ink">
          {localized(locale, 'Opening balances', 'প্রারম্ভিক ব্যালেন্স')}
        </h2>
        <p className="mt-1 text-[13px] text-ql-ink-muted">
          {localized(
            locale,
            'Bring over your starting balances for cash, parties, inventory, or fixed assets in one balanced batch. Save your draft anytime—once debits equal credits, submit it so an approver can post it to your Ledger.',
            'নগদ, গ্রাহক-সরবরাহকারী, ইনভেন্টরি বা স্থায়ী সম্পদের প্রারম্ভিক জের একটি সুষম ব্যাচে নিয়ে আসুন। যেকোনো সময় খসড়া সংরক্ষণ করুন—ডেবিট ও ক্রেডিট সমান হলে অনুমোদনকারীর লেজার পোস্টিংয়ের জন্য জমা দিন।',
          )}
        </p>
      </div>

      {periods.length === 0 ? (
        <Notice
          tone="warning"
          message={localized(
            locale,
            'Create the fiscal year and periods before preparing opening balances.',
            'প্রারম্ভিক ব্যালেন্স প্রস্তুত করার আগে অর্থবছর ও হিসাবকাল তৈরি করুন।',
          )}
        />
      ) : null}

      {batch && batch.status !== 'DRAFT' ? (
        <ReadOnlyBatch batch={batch} />
      ) : (
        <BatchEditor
          companyId={companyId}
          accounts={accounts}
          periods={periods}
          batch={batch}
          canDraft={canDraft}
          canSubmit={canSubmit}
          onChanged={onChanged}
          stepRef={editorRef}
          onDirtyChange={onDirtyChange}
        />
      )}
    </div>
  );
});

export default OpeningBalancesStep;
