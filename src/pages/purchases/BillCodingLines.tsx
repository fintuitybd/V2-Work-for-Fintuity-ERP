import { useMemo } from 'react';
import { AccountCombobox } from '../../components/ui/AccountCombobox';
import { EntityCombobox } from '../../components/ui/EntityCombobox';
import { SheetAutoChip, SheetRemoveButton, SpreadsheetGrid, type useSpreadsheetNavigation } from '../../components/ui/SpreadsheetGrid';
import { formatPoishaBdt } from '../../components/ui/WorkstationVisuals';
import { normalizeNumericPaste, suggestCodingFromDescription } from '../../core/automation/entryAutomation';
import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import type { PurchaseTdsNature } from '../../purchases/api';
import { computeLineBasePoisha, type FormLine } from './billCoding';
import type { PurchaseRefs } from './purchasesRefs';

const TAX_CATEGORY_OPTIONS = [
  ['STANDARD_15', 'Standard 15% VAT', 'স্ট্যান্ডার্ড ১৫% ভ্যাট'],
  ['TRADING_5', 'Truncated trading 5%', 'হ্রাসকৃত ট্রেডিং ৫%'],
  ['PROCUREMENT_7_5', 'Procurement provider 7.5%', 'প্রকিউরমেন্ট প্রোভাইডার ৭.৫%'],
  ['EXPORT_ZERO', 'Export / zero-rated', 'রপ্তানি / শূন্য-হার'],
  ['EXEMPT', 'Exempt', 'অব্যাহতিপ্রাপ্ত'],
  ['REVERSE_CHARGE', 'Reverse charge (imported service)', 'রিভার্স চার্জ (আমদানি সেবা)'],
  ['OUT_OF_SCOPE', 'Out of scope (blocked)', 'আওতার বাইরে (ব্লকড)'],
] as const;

export function BillCodingLines({
  refs, lines, lineAccounts, tdsNature, setTdsNature, addLine, addMultipleLines, removeLine, updateLine, onItemChange, sheetNav,
}: {
  refs: PurchaseRefs;
  lines: FormLine[];
  lineAccounts: PurchaseRefs['accounts'];
  tdsNature: PurchaseTdsNature;
  setTdsNature: (value: PurchaseTdsNature) => void;
  addLine: () => void;
  addMultipleLines: (count: number) => void;
  removeLine: (key: string) => void;
  updateLine: (key: string, patch: Partial<FormLine>) => void;
  onItemChange: (key: string, itemId: string) => void;
  sheetNav: ReturnType<typeof useSpreadsheetNavigation>;
}) {
  const { locale } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  const itemComboboxOptions = useMemo(
    () =>
      refs.items
        .filter((entry) => entry.status === 'ACTIVE')
        .map((entry) => ({
          id: entry.id,
          code: entry.sku,
          label: entry.nameEn,
          labelBn: entry.nameBn,
          badge: entry.unit,
        })),
    [refs.items],
  );

  return (
    <SpreadsheetGrid
      locale={locale}
      containerRef={sheetNav.containerRef}
      title={L('Purchase Line Sheet', 'ক্রয় লাইন শিট')}
      onAddRow={addLine}
      addRowLabel={L('Add Line', 'নতুন সারি')}
      onAddMultipleRows={addMultipleLines}
      pasteHint={L(
        'Paste from Excel: Item/Description | Qty | Unit | Price | Discount | Tax · Alt+D fills down · Enter adds row',
        'এক্সেল পেস্ট: পণ্য/বিবরণ | পরিমাণ | একক | মূল্য | ছাড় | কর · Alt+D নিচে কপি · Enter নতুন সারি',
      )}
    >
      <table className="ql-sheet min-w-[1140px] w-full text-[13px]">
        <caption className="sr-only">{L('Purchase line items', 'ক্রয় আইটেম সারি')}</caption>
        <thead>
          <tr>
            <th scope="col" className="w-9 text-center">#</th>
            <th scope="col" className="w-48 text-left">{L('Item / SKU', 'পণ্য / কোড')}</th>
            <th scope="col" className="min-w-[200px] text-left">{L('Description', 'বিবরণ')}</th>
            <th scope="col" className="w-24 text-right">{L('Qty', 'পরিমাণ')}</th>
            <th scope="col" className="w-20 text-left">{L('Unit', 'একক')}</th>
            <th scope="col" className="w-28 text-right">{L('Unit price', 'একক মূল্য')}</th>
            <th scope="col" className="w-24 text-right">{L('Discount', 'ছাড়')}</th>
            <th scope="col" className="w-40 text-left">{L('Tax category', 'কর শ্রেণি')}</th>
            <th scope="col" className="w-48 text-left">{L('Inventory / expense GL', 'মজুদ / ব্যয় খাতা')}</th>
            <th scope="col" className="w-36 text-left">{L('Warehouse', 'গুদাম')}</th>
            <th scope="col" className="w-28 text-right">{L('Net Total', 'নিট মোট')}</th>
            <th scope="col" className="w-10 text-center" />
          </tr>
        </thead>
        <tbody>
          {lines.map((line, index) => {
            const item = refs.items.find((entry) => entry.id === line.itemId);
            const stock = Boolean(item?.isStockItem);
            const lineNetPoisha = computeLineBasePoisha(line);
            const suggestion =
              line.descriptionEn.trim().length >= 3
                ? suggestCodingFromDescription(line.descriptionEn, lineAccounts, 'PURCHASE')
                : null;
            const showSuggestionChip =
              !stock &&
              Boolean(suggestion) &&
              ((suggestion!.accountId && suggestion!.accountId !== line.accountId) ||
                (suggestion!.tdsNature && suggestion!.tdsNature !== 'NONE' && tdsNature === 'NONE'));

            return (
              <tr key={line.key}>
                <td className="ql-sheet-rownum">{index + 1}</td>
                <td>
                  <EntityCombobox
                    id={`purchase-line-item-${index}`}
                    compact
                    options={itemComboboxOptions}
                    value={line.itemId}
                    onChange={(nextItemId) => onItemChange(line.key, nextItemId)}
                    allowClear
                    placeholder={L('SKU / Item…', 'SKU / পণ্য…')}
                    ariaLabel={L('Item', 'পণ্য')}
                    data-sheet-row={index}
                    data-sheet-col="item"
                    onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'item', e)}
                  />
                </td>
                <td>
                  <div className="flex items-center gap-1 pr-1">
                    <input
                      className="ql-sheet-input"
                      placeholder={L(`Line ${index + 1} description`, `সারি ${index + 1} বিবরণ`)}
                      aria-label={L(`Line ${index + 1} description`, `সারি ${index + 1} বিবরণ`)}
                      value={line.descriptionEn}
                      onChange={(event) => {
                        const val = event.target.value;
                        const coding = suggestCodingFromDescription(val, lineAccounts, 'PURCHASE');
                        updateLine(line.key, {
                          descriptionEn: val,
                          ...(!stock && !line.accountId && coding?.accountId
                            ? { accountId: coding.accountId }
                            : {}),
                        });
                      }}
                      data-sheet-row={index}
                      data-sheet-col="desc"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'desc', e)}
                      onPaste={(e) => sheetNav.handleCellPaste(index, 'desc', e)}
                    />
                    {showSuggestionChip && suggestion ? (
                      <SheetAutoChip
                        label={suggestion.accountCode ?? suggestion.tdsNature ?? 'Auto'}
                        title={L(
                          'Apply suggested Expense GL & TDS/VAT rule',
                          'প্রস্তাবিত ব্যয় খাতা ও টিডিএস/ভ্যাট নিয়ম প্রয়োগ করুন',
                        )}
                        onApply={() => {
                          updateLine(line.key, {
                            ...(suggestion.accountId ? { accountId: suggestion.accountId } : {}),
                            ...(suggestion.taxCategory ? { taxCategory: suggestion.taxCategory } : {}),
                          });
                          if (suggestion.tdsNature && suggestion.tdsNature !== 'NONE') {
                            setTdsNature(suggestion.tdsNature as PurchaseTdsNature);
                          }
                        }}
                      />
                    ) : null}
                  </div>
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num text-right"
                    inputMode="decimal"
                    value={line.quantity}
                    onChange={(event) => updateLine(line.key, { quantity: normalizeNumericPaste(event.target.value) })}
                    data-sheet-row={index}
                    data-sheet-col="qty"
                    onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'qty', e)}
                    onPaste={(e) => sheetNav.handleCellPaste(index, 'qty', e)}
                    aria-label={L('Quantity', 'পরিমাণ')}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input"
                    value={line.unit}
                    onChange={(event) => updateLine(line.key, { unit: event.target.value })}
                    data-sheet-row={index}
                    data-sheet-col="unit"
                    onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unit', e)}
                    aria-label={L('Unit', 'একক')}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num text-right"
                    inputMode="decimal"
                    value={line.unitPrice}
                    onChange={(event) => updateLine(line.key, { unitPrice: normalizeNumericPaste(event.target.value) })}
                    data-sheet-row={index}
                    data-sheet-col="unitPrice"
                    onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'unitPrice', e)}
                    onPaste={(e) => sheetNav.handleCellPaste(index, 'unitPrice', e)}
                    aria-label={L('Unit price', 'একক মূল্য')}
                  />
                </td>
                <td>
                  <input
                    className="ql-sheet-input ql-num text-right"
                    inputMode="decimal"
                    value={line.discount}
                    onChange={(event) => updateLine(line.key, { discount: normalizeNumericPaste(event.target.value) })}
                    data-sheet-row={index}
                    data-sheet-col="discount"
                    onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'discount', e)}
                    onPaste={(e) => sheetNav.handleCellPaste(index, 'discount', e)}
                    aria-label={L('Discount', 'ছাড়')}
                  />
                </td>
                <td>
                  <select
                    className="ql-sheet-select"
                    value={line.taxCategory}
                    onChange={(event) => updateLine(line.key, { taxCategory: event.target.value })}
                    data-sheet-row={index}
                    data-sheet-col="tax"
                    onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'tax', e)}
                    aria-label={L('Tax category', 'কর শ্রেণি')}
                  >
                    {TAX_CATEGORY_OPTIONS.map(([value, labelEn, labelBn]) => (
                      <option key={value} value={value}>
                        {L(labelEn, labelBn)}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {stock ? (
                    <div className="ql-sheet-cell-pad text-[12px] text-ql-ink-muted">
                      {item?.inventoryAccountCode ?? L('Missing', 'নেই')} · {item?.inventoryAccountName ?? L('Configure item', 'পণ্য সেটআপ')}
                    </div>
                  ) : (
                    <AccountCombobox
                      compact
                      accounts={lineAccounts}
                      value={line.accountId}
                      onChange={(nextId) => updateLine(line.key, { accountId: nextId })}
                      placeholder={L('Expense / Asset GL…', 'ব্যয় / সম্পদ খাতা…')}
                      ariaLabel={L('Inventory or expense account', 'মজুদ বা ব্যয় হিসাব')}
                      data-sheet-row={index}
                      data-sheet-col="account"
                      onGridKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'account', e)}
                    />
                  )}
                </td>
                <td>
                  {stock ? (
                    <select
                      className="ql-sheet-select"
                      value={line.warehouseId}
                      onChange={(event) => updateLine(line.key, { warehouseId: event.target.value })}
                      data-sheet-row={index}
                      data-sheet-col="warehouse"
                      onKeyDown={(e) => sheetNav.handleCellKeyDown(index, 'warehouse', e)}
                      aria-label={L('Warehouse', 'গুদাম')}
                    >
                      <option value="">{L('Choose warehouse', 'গুদাম নির্বাচন করুন')}</option>
                      {refs.warehouses
                        .filter((warehouse) => warehouse.status === 'ACTIVE')
                        .map((warehouse) => (
                          <option key={warehouse.id} value={warehouse.id}>
                            {warehouse.code} — {warehouse.nameEn}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <span className="ql-sheet-cell-pad block text-[12px] text-ql-ink-muted">{L('No stock', 'স্টক নেই')}</span>
                  )}
                </td>
                <td className="ql-sheet-cell-pad ql-num text-right font-semibold text-ql-ink">
                  {formatPoishaBdt(lineNetPoisha, locale)}
                </td>
                <td className="text-center">
                  <SheetRemoveButton
                    label={L(`Remove line ${index + 1}`, `সারি ${index + 1} মুছুন`)}
                    disabled={lines.length <= 1}
                    onClick={() => removeLine(line.key)}
                  />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </SpreadsheetGrid>
  );
}
