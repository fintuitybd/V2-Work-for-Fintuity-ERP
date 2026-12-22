import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Plus, Trash2 } from 'lucide-react';
import { applyRateBps, bdtToPoisha } from '../../core/money';
import { purchaseApi, type PurchaseOrderInput } from '../../purchases/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { formatPoishaBdt, humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, SELECT_CLASS } from '../setup/setupUi';
import { PurchaseQueryError, EmptyState, SectionCard, TERRA_THEAD_ROW_CLASS, formatDate, newKey, thLabelClass, todayIso } from './purchasesUi';
import { usePurchaseWorkspace, orderOptions, useChangedPurchases } from './purchaseWorkspace';
import { formatQtyScaled4, parseQtyScaled4, poStatusTone } from './purchaseOrderMatching';

interface PoFormLine {
  key: string;
  itemId: string;
  descriptionEn: string;
  quantityOrdered: string;
  unitPrice: string;
  vatRateBps: number;
}

function safeBdtToPoisha(raw: string): bigint {
  try {
    const val = bdtToPoisha(raw.trim() || '0');
    return val < 0n ? 0n : val;
  } catch {
    return 0n;
  }
}

function computePoLineTotalPoisha(qtyText: string, priceText: string, vatRateBps: number): bigint {
  const base = (parseQtyScaled4(qtyText) * safeBdtToPoisha(priceText) + 5_000n) / 10_000n;
  const vat = vatRateBps > 0 ? applyRateBps(base, vatRateBps) : 0n;
  return base + vat;
}

function blankPoLine(): PoFormLine {
  return { key: newKey('po-line'), itemId: '', descriptionEn: '', quantityOrdered: '1', unitPrice: '', vatRateBps: 1500 };
}


export function PurchaseOrdersView() {
  const { companyId, refs, L, locale, canCreateDraft } = usePurchaseWorkspace();
  const onChanged = useChangedPurchases(companyId);
  const navigate = useNavigate();

  const orders = useQuery(orderOptions(companyId));
  const purchaseOrders = orders.data?.entries ?? [];
  const createPo = useMutation({ mutationFn: (input: PurchaseOrderInput) => purchaseApi.createPurchaseOrder(companyId, input) });
  const [poFormOpen, setPoFormOpen] = useState(false);
  const [poGrnError, setPoGrnError] = useState<string | null>(null);
  const [poGrnNotice, setPoGrnNotice] = useState<string | null>(null);
  const poSaving = createPo.isPending;
  const [poPartyId, setPoPartyId] = useState('');
  const [poOrderDate, setPoOrderDate] = useState(todayIso());
  const [poExpectedDate, setPoExpectedDate] = useState('');
  const [poNumberInput, setPoNumberInput] = useState('');
  const [poNotes, setPoNotes] = useState('');
  const [poLines, setPoLines] = useState<PoFormLine[]>([blankPoLine()]);

  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const activeItems = useMemo(() => refs.items.filter((it) => it.status === 'ACTIVE'), [refs.items]);
  const openNewPoForm = () => {
    setPoGrnError(null);
    setPoGrnNotice(null);
    setPoPartyId(suppliers[0]?.id ?? '');
    setPoOrderDate(todayIso());
    setPoExpectedDate('');
    setPoNumberInput('');
    setPoNotes('');
    setPoLines([blankPoLine()]);
    setPoFormOpen((prev) => !prev);
  };

  const submitPo = async () => {
    if (!poPartyId) return setPoGrnError(L('Select a supplier for the purchase order.', 'ক্রয় আদেশের জন্য সরবরাহকারী নির্বাচন করুন।'));
    if (poLines.some((l) => !l.descriptionEn.trim() || parseQtyScaled4(l.quantityOrdered) <= 0n || safeBdtToPoisha(l.unitPrice) <= 0n)) {
      return setPoGrnError(L('Each PO line requires a description, positive quantity, and positive unit price.', 'প্রতিটি পিও সারিতে বিবরণ, ধনাত্মক পরিমাণ ও একক মূল্য আবশ্যক।'));
    }
    setPoGrnError(null);
    setPoGrnNotice(null);
    try {
      const input: PurchaseOrderInput = {
        partyId: poPartyId,
        poNumber: poNumberInput.trim() || null,
        orderDate: poOrderDate,
        expectedDeliveryDate: poExpectedDate || null,
        notes: poNotes.trim() || null,
        lines: poLines.map((line) => ({
          itemId: line.itemId || null,
          descriptionEn: line.descriptionEn.trim(),
          quantityOrdered: line.quantityOrdered.trim(),
          unitPrice: line.unitPrice.trim(),
          vatRateBps: line.vatRateBps,
        })),
      };
      const res = await createPo.mutateAsync(input);
      setPoFormOpen(false);
      setPoGrnNotice(L(`Purchase Order ${res.order.poNumber} created.`, `ক্রয় আদেশ ${res.order.poNumber} তৈরি হয়েছে।`));
      onChanged();
    } catch (caught) {
      setPoGrnError(apiErrorMessage(caught, locale));
    }
  };


  if (orders.isPending) return <div className="ql-skeleton h-28 rounded-ql-card" aria-busy="true" />;
  if (orders.isError) return <PurchaseQueryError error={orders.error} locale={locale} retry={() => void orders.refetch()} />;

  return (
    <div className="space-y-3">
      {poGrnError ? <ErrorBanner message={poGrnError} locale={locale} /> : null}
      {poGrnNotice ? <Notice message={poGrnNotice} tone="success" /> : null}
          <SectionCard
            title={L('Purchase Orders (PO)', 'ক্রয় আদেশ (PO)')}
            action={
              canCreateDraft ? (
                <button type="button" className="ql-btn ql-btn-primary" onClick={openNewPoForm}>
                  <Plus size={15} aria-hidden="true" /> {poFormOpen ? L('Close PO form', 'ফর্ম বন্ধ করুন') : L('New Purchase Order', 'নতুন ক্রয় আদেশ')}
                </button>
              ) : null
            }
          >
            {poFormOpen ? (
              <div className="mb-5 space-y-4 rounded-ql-card border border-ql-border bg-ql-surface-muted/40 p-4">
                <h3 className="text-[15px] font-semibold text-ql-ink">{L('Create Purchase Order', 'নতুন ক্রয় আদেশ তৈরি')}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <Field label={L('Supplier', 'সরবরাহকারী')} required>
                    <select className={SELECT_CLASS} value={poPartyId} onChange={(e) => setPoPartyId(e.target.value)}>
                      <option value="">{L('Select supplier', 'সরবরাহকারী নির্বাচন')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Order date', 'আদেশের তারিখ')} required>
                    <input type="date" className={INPUT_CLASS} value={poOrderDate} onChange={(e) => setPoOrderDate(e.target.value)} />
                  </Field>
                  <Field label={L('Expected delivery', 'সম্ভাব্য ডেলিভারি')}>
                    <input type="date" className={INPUT_CLASS} value={poExpectedDate} onChange={(e) => setPoExpectedDate(e.target.value)} />
                  </Field>
                  <Field label={L('PO number (optional)', 'পিও নম্বর (ঐচ্ছিক)')}>
                    <input className={INPUT_CLASS} value={poNumberInput} onChange={(e) => setPoNumberInput(e.target.value)} placeholder={L('Auto if blank', 'ফাঁকা রাখলে স্বয়ংক্রিয়')} />
                  </Field>
                </div>
                <Field label={L('Notes', 'নোট')}>
                  <input className={INPUT_CLASS} value={poNotes} onChange={(e) => setPoNotes(e.target.value)} />
                </Field>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-ql-ink">{L('PO Lines', 'পিও সারি')}</span>
                    <button type="button" className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]" onClick={() => setPoLines((cur) => [...cur, blankPoLine()])}>
                      <Plus size={14} aria-hidden="true" /> {L('Add line', 'সারি যোগ')}
                    </button>
                  </div>
                  {poLines.map((line, idx) => (
                    <div key={line.key} className="grid gap-2 rounded-ql-control border border-ql-border bg-ql-surface p-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-3">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L(`PO line ${idx + 1} item`, `পিও সারি ${idx + 1} পণ্য`)}
                          value={line.itemId}
                          onChange={(e) => {
                            const item = activeItems.find((it) => it.id === e.target.value);
                            setPoLines((cur) =>
                              cur.map((entry) =>
                                entry.key === line.key
                                  ? { ...entry, itemId: e.target.value, descriptionEn: item ? item.nameEn : entry.descriptionEn }
                                  : entry,
                              ),
                            );
                          }}
                        >
                          <option value="">{L('Item (optional)', 'পণ্য (ঐচ্ছিক)')}</option>
                          {activeItems.map((it) => (
                            <option key={it.id} value={it.id}>{it.sku} — {it.nameEn}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          className={INPUT_CLASS}
                          placeholder={L('Description *', 'বিবরণ *')}
                          value={line.descriptionEn}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, descriptionEn: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Qty *', 'পরিমাণ *')}
                          value={line.quantityOrdered}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityOrdered: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Unit price *', 'একক মূল্য *')}
                          value={line.unitPrice}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, unitPrice: e.target.value } : x)))}
                        />
                      </div>
                      <div className="flex items-center gap-1 sm:col-span-2">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L('VAT rate', 'ভ্যাট হার')}
                          value={line.vatRateBps}
                          onChange={(e) => setPoLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, vatRateBps: Number(e.target.value) } : x)))}
                        >
                          <option value={1500}>15%</option>
                          <option value={750}>7.5%</option>
                          <option value={500}>5%</option>
                          <option value={0}>0%</option>
                        </select>
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2 text-ql-danger"
                          disabled={poLines.length <= 1}
                          aria-label={L('Remove line', 'সারি মুছুন')}
                          onClick={() => setPoLines((cur) => (cur.length <= 1 ? cur : cur.filter((x) => x.key !== line.key)))}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-ql-border pt-3">
                  <span className="ql-num text-[13px] font-semibold text-ql-ink">
                    {L('Estimated PO Total', 'আনুমানিক পিও মোট')}:{' '}
                    {formatPoishaBdt(
                      poLines.reduce((acc, l) => acc + computePoLineTotalPoisha(l.quantityOrdered, l.unitPrice, l.vatRateBps), 0n),
                      locale,
                    )}
                  </span>
                  <div className="flex gap-2">
                    <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setPoFormOpen(false)} disabled={poSaving}>
                      {L('Cancel', 'বাতিল')}
                    </button>
                    <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submitPo()} disabled={poSaving}>
                      {poSaving ? L('Saving…', 'সংরক্ষণ হচ্ছে…') : L('Save Purchase Order', 'পিও সংরক্ষণ করুন')}
                    </button>
                  </div>
                </div>
              </div>
            ) : null}

            {purchaseOrders.length === 0 ? (
              <EmptyState title={L('No purchase orders yet', 'এখনো কোনো ক্রয় আদেশ নেই')} hint={L('Create a PO to track ordered vs. received vs. billed quantities.', 'অর্ডার, গ্রহণ ও বিল পরিমাণ ট্র্যাক করতে একটি পিও তৈরি করুন।')} />
            ) : (
              <DataTableContainer>
                <table className="ql-table w-full min-w-[820px] text-left text-[13px]">
                  <thead>
                    <tr className={TERRA_THEAD_ROW_CLASS}>
                      <th scope="col" className={thLabelClass(locale)}>{L('PO #', 'পিও নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Order Date', 'আদেশ তারিখ')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Status', 'অবস্থা')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Total', 'মোট')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Rec / Ord / Billed', 'প্রাপ্ত / অর্ডার / বিল')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Actions', 'কার্যক্রম')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {purchaseOrders.map((po) => {
                      const ord = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityOrdered), 0n);
                      const rec = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityReceived), 0n);
                      const billed = po.lines.reduce((s, l) => s + parseQtyScaled4(l.quantityBilled), 0n);
                      return (
                        <tr key={po.id} className="hover:bg-ql-surface-muted/50">
                          <td className="ql-num font-semibold text-ql-ink">{po.poNumber}</td>
                          <td className="text-ql-ink">{po.partyNameEn}</td>
                          <td className="ql-num text-ql-ink-muted">{formatDate(po.orderDate)}</td>
                          <td><span className={poStatusTone(po.status)}>{humanizeEnumLabel(po.status, locale)}</span></td>
                          <td className="ql-num text-right font-semibold text-ql-ink">{formatPoishaBdt(po.totalPoisha, locale)}</td>
                          <td className="ql-num text-[12.5px] text-ql-ink-muted">
                            {formatQtyScaled4(rec)} / {formatQtyScaled4(ord)} / {formatQtyScaled4(billed)}
                          </td>
                          <td className="text-right">
                            <div className="inline-flex flex-wrap justify-end gap-1.5">
                              {canCreateDraft ? (
                                <>
                                  <button
                                    type="button"
                                    disabled={po.status === 'CANCELLED' || po.status === 'BILLED' || (ord > 0n && rec >= ord)}
                                    title={
                                      po.status === 'CANCELLED'
                                        ? L('Cancelled POs cannot receive goods.', 'বাতিলকৃত পিও-তে মালামাল গ্রহণ করা যাবে না।')
                                        : po.status === 'BILLED' || (ord > 0n && rec >= ord)
                                          ? L('All ordered quantities on this PO have already been received.', 'এই পিও-এর অর্ডারকৃত সব পরিমাণ ইতিমধ্যেই গৃহীত হয়েছে।')
                                          : undefined
                                    }
                                    className="ql-btn ql-btn-secondary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                                    onClick={() => navigate("/app/purchases/grn", { state: { poId: po.id } })}
                                  >
                                    {L('Record GRN', 'জিআরএন রেকর্ড')}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={po.status === 'CANCELLED' || po.status === 'BILLED'}
                                    title={
                                      po.status === 'CANCELLED'
                                        ? L('Cancelled POs cannot be billed.', 'বাতিলকৃত পিও থেকে বিল তৈরি করা যাবে না।')
                                        : po.status === 'BILLED'
                                          ? L('This PO is already fully billed.', 'এই পিও-এর সম্পূর্ণ বিল ইতিমধ্যেই তৈরি হয়েছে।')
                                          : undefined
                                    }
                                    className="ql-btn ql-btn-primary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
                                    onClick={() => navigate("/app/purchases/new", { state: { poId: po.id, partyId: po.partyId } })}
                                  >
                                    {L('Create Bill', 'বিল তৈরি')}
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </DataTableContainer>
            )}
          </SectionCard>

    </div>
  );
}
