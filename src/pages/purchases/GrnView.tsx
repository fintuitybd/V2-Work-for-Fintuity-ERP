import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router-dom';
import { Plus, Trash2, PackageCheck } from 'lucide-react';
import { purchaseApi, type GoodsReceivedNote, type GoodsReceivedNoteInput, type PurchaseOrder } from '../../purchases/api';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { apiErrorMessage, ErrorBanner, Field, INPUT_CLASS, Notice, SELECT_CLASS } from '../setup/setupUi';
import { PurchaseQueryError, EmptyState, SectionCard, TERRA_THEAD_ROW_CLASS, formatDate, thLabelClass, todayIso } from './purchasesUi';
import { usePurchaseWorkspace, orderOptions, grnOptions, useChangedPurchases } from './purchaseWorkspace';
import { blankGrnLine, buildGrnLinesFromPo, formatQtyScaled4, parseQtyScaled4, poStatusTone } from './purchaseOrderMatching';

export function GrnCreateBillAction({
  grn,
  L,
  onCreateBill,
}: {
  grn: GoodsReceivedNote;
  L: (en: string, bn: string) => string;
  onCreateBill: (grn: GoodsReceivedNote) => void;
}) {
  return (
    <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
      {grn.status === 'BILLED' ? (
        <span
          className="ql-badge ql-badge-neutral"
          title={L(
            'This GRN has already been billed and cannot be billed again.',
            'এই জিআরএন-এর বিপরীতে ইতিমধ্যেই বিল তৈরি হয়েছে; পুনরায় বিল করা যাবে না।',
          )}
        >
          {L('Already billed', 'ইতিমধ্যে বিলকৃত')}
        </span>
      ) : grn.status === 'CANCELLED' ? (
        <span
          className="ql-badge ql-badge-danger"
          title={L(
            'Cancelled GRNs cannot be billed.',
            'বাতিলকৃত জিআরএন থেকে বিল তৈরি করা যাবে না।',
          )}
        >
          {L('Cancelled', 'বাতিল')}
        </span>
      ) : null}
      <button
        type="button"
        disabled={grn.status === 'BILLED' || grn.status === 'CANCELLED'}
        title={
          grn.status === 'BILLED'
            ? L(
                'This GRN has already been billed and cannot be billed again.',
                'এই জিআরএন-এর বিপরীতে ইতিমধ্যেই বিল তৈরি হয়েছে; পুনরায় বিল করা যাবে না।',
              )
            : grn.status === 'CANCELLED'
              ? L(
                  'Cancelled GRNs cannot be billed.',
                  'বাতিলকৃত জিআরএন থেকে বিল তৈরি করা যাবে না।',
                )
              : undefined
        }
        className="ql-btn ql-btn-primary min-h-8 px-2.5 text-[12px] disabled:cursor-not-allowed disabled:opacity-45"
        onClick={() => onCreateBill(grn)}
      >
        {L('Create Bill', 'বিল তৈরি')}
      </button>
    </div>
  );
}


export function GrnView() {
  const { companyId, locale } = usePurchaseWorkspace();

  const { state } = useLocation();
  const orders = useQuery(orderOptions(companyId));
  const receipts = useQuery(grnOptions(companyId));
  const purchaseOrders = orders.data?.entries;
  const grns = receipts.data?.entries ?? [];
  const error = orders.error ?? receipts.error;
  const seededPo = purchaseOrders?.find((po) => po.id === state?.poId);
  if (orders.isPending || receipts.isPending) return <div className="ql-skeleton h-28 rounded-ql-card" aria-busy="true" />;
  if (error) return <PurchaseQueryError error={error} locale={locale} retry={() => { void orders.refetch(); void receipts.refetch(); }} />;
  return <GrnWorkspace key={seededPo?.id ?? companyId} seededPo={seededPo} purchaseOrders={purchaseOrders ?? []} grns={grns} />;
}

function GrnWorkspace({ seededPo, purchaseOrders, grns }: { seededPo?: PurchaseOrder; purchaseOrders: PurchaseOrder[]; grns: GoodsReceivedNote[] }) {
  const { companyId, refs, L, locale, canCreateDraft } = usePurchaseWorkspace();
  const onChanged = useChangedPurchases(companyId);
  const navigate = useNavigate();

  const createGrn = useMutation({ mutationFn: (input: GoodsReceivedNoteInput) => purchaseApi.createGoodsReceivedNote(companyId, input) });
  const [grnFormOpen, setGrnFormOpen] = useState(Boolean(seededPo));
  const [poGrnError, setPoGrnError] = useState<string | null>(null);
  const [poGrnNotice, setPoGrnNotice] = useState<string | null>(null);
  const grnSaving = createGrn.isPending;
  const suppliers = useMemo(
    () => refs.suppliers.filter((party) => party.type === 'SUPPLIER' || party.type === 'BOTH'),
    [refs.suppliers],
  );
  const activeItems = useMemo(() => refs.items.filter((it) => it.status === 'ACTIVE'), [refs.items]);
  const activeWarehouses = useMemo(() => refs.warehouses.filter((w) => w.status === 'ACTIVE'), [refs.warehouses]);

  const poById = useMemo(() => new Map(purchaseOrders.map((po) => [po.id, po])), [purchaseOrders]);
  const warehouseById = useMemo(() => new Map(refs.warehouses.map((w) => [w.id, w])), [refs.warehouses]);
  const [grnPoId, setGrnPoId] = useState(seededPo?.id ?? '');
  const [grnPartyId, setGrnPartyId] = useState(seededPo?.partyId ?? '');
  const [grnWarehouseId, setGrnWarehouseId] = useState(seededPo ? activeWarehouses[0]?.id ?? '' : '');
  const [grnReceivedDate, setGrnReceivedDate] = useState(todayIso());
  const [grnChallanNo, setGrnChallanNo] = useState('');
  const [grnNumberInput, setGrnNumberInput] = useState('');
  const [grnNotes, setGrnNotes] = useState('');
  const [grnLines, setGrnLines] = useState(() => seededPo ? buildGrnLinesFromPo(seededPo, activeItems[0]?.id).lines : [blankGrnLine()]);

  const populateGrnFromPo = (po: PurchaseOrder | undefined) => {
    if (!po) return;
    setGrnPartyId(po.partyId);
    const { lines, hasRemainingQuantity } = buildGrnLinesFromPo(po, activeItems[0]?.id ?? '');
    setGrnLines(lines);
    if (po.lines.length > 0 && !hasRemainingQuantity) {
      setPoGrnError(
        L(
          'All ordered quantities on this Purchase Order have already been received (remaining unreceived quantity is 0).',
          'এই ক্রয় আদেশের (পিও) অর্ডারকৃত সব পরিমাণ ইতিমধ্যেই গৃহীত হয়েছে (অবশিষ্ট পরিমাণ ০)।',
        ),
      );
    } else {
      setPoGrnError(null);
    }
  };

  const openGrnForm = (po?: PurchaseOrder) => {
    setPoGrnError(null);
    setPoGrnNotice(null);
    setGrnPoId(po?.id ?? '');
    setGrnPartyId(po?.partyId ?? suppliers[0]?.id ?? '');
    setGrnWarehouseId(activeWarehouses[0]?.id ?? '');
    setGrnReceivedDate(todayIso());
    setGrnChallanNo('');
    setGrnNumberInput('');
    setGrnNotes('');
    if (po) {
      populateGrnFromPo(po);
    } else {
      setGrnLines([blankGrnLine()]);
      setGrnFormOpen((prev) => !prev);
      return;
    }
    setGrnFormOpen(true);
  };

  const submitGrn = async () => {
    if (!grnPartyId) return setPoGrnError(L('Select a supplier for the GRN.', 'জিআরএন-এর জন্য সরবরাহকারী নির্বাচন করুন।'));
    if (!grnWarehouseId) return setPoGrnError(L('Select a receiving warehouse.', 'গ্রহণকারী গুদাম নির্বাচন করুন।'));
    if (grnLines.some((l) => !l.itemId || parseQtyScaled4(l.quantityReceived) <= 0n)) {
      return setPoGrnError(L('Each GRN line requires an item and positive received quantity.', 'প্রতিটি জিআরএন সারিতে পণ্য ও ধনাত্মক প্রাপ্ত পরিমাণ আবশ্যক।'));
    }
    if (grnLines.some((l) => parseQtyScaled4(l.quantityAccepted.trim() || l.quantityReceived.trim()) > parseQtyScaled4(l.quantityReceived))) {
      return setPoGrnError(L('Accepted quantity cannot exceed received quantity.', 'গৃহীত পরিমাণ প্রাপ্ত পরিমাণের চেয়ে বেশি হতে পারবে না।'));
    }
    if (grnPoId) {
      const linkedPo = poById.get(grnPoId);
      if (linkedPo) {
        const pendingByPoLine = new Map<string, bigint>();
        for (const line of grnLines) {
          const poLine = line.poLineId
            ? linkedPo.lines.find((pl) => pl.id === line.poLineId)
            : linkedPo.lines.find((pl) => pl.itemId && pl.itemId === line.itemId);
          if (!poLine) continue;
          const ord = parseQtyScaled4(poLine.quantityOrdered);
          const alreadyRec = parseQtyScaled4(poLine.quantityReceived);
          const accepted = parseQtyScaled4(line.quantityAccepted.trim() || line.quantityReceived.trim());
          const priorPending = pendingByPoLine.get(poLine.id) ?? 0n;
          if (alreadyRec + priorPending + accepted > ord) {
            const remaining = ord > alreadyRec ? ord - alreadyRec : 0n;
            return setPoGrnError(
              L(
                `GRN accepted quantity exceeds remaining PO quantity (${formatQtyScaled4(remaining)}) for ${poLine.descriptionEn}.`,
                `${poLine.descriptionEn}-এর জন্য জিআরএন গৃহীত পরিমাণ অবশিষ্ট পিও পরিমাণ (${formatQtyScaled4(remaining)}) অতিক্রম করেছে।`,
              ),
            );
          }
          pendingByPoLine.set(poLine.id, priorPending + accepted);
        }
      }
    }
    setPoGrnError(null);
    setPoGrnNotice(null);
    try {
      const input: GoodsReceivedNoteInput = {
        poId: grnPoId || null,
        partyId: grnPartyId,
        warehouseId: grnWarehouseId,
        grnNumber: grnNumberInput.trim() || null,
        receivedDate: grnReceivedDate,
        supplierChallanNo: grnChallanNo.trim() || null,
        notes: grnNotes.trim() || null,
        lines: grnLines.map((line) => ({
          poLineId: line.poLineId || null,
          itemId: line.itemId,
          quantityReceived: line.quantityReceived.trim(),
          quantityAccepted: line.quantityAccepted.trim() || line.quantityReceived.trim(),
          unitCost: line.unitCost.trim() || '0.00',
        })),
      };
      const res = await createGrn.mutateAsync(input);
      setGrnFormOpen(false);
      setPoGrnNotice(L(`Goods Received Note ${res.grn.grnNumber} recorded.`, `মালামাল গ্রহণ নোট ${res.grn.grnNumber} রেকর্ড হয়েছে।`));
      onChanged();
    } catch (caught) {
      setPoGrnError(apiErrorMessage(caught, locale));
    }
  };


  return (
    <div className="space-y-3">
      {poGrnError ? <ErrorBanner message={poGrnError} locale={locale} /> : null}
      {poGrnNotice ? <Notice message={poGrnNotice} tone="success" /> : null}
          <SectionCard
            title={L('Goods Received Notes (GRN)', 'মালামাল গ্রহণ নোট (GRN)')}
            action={
              canCreateDraft ? (
                <button type="button" className="ql-btn ql-btn-secondary" onClick={() => openGrnForm()}>
                  <PackageCheck size={15} aria-hidden="true" /> {grnFormOpen ? L('Close GRN form', 'ফর্ম বন্ধ করুন') : L('Record GRN', 'জিআরএন রেকর্ড করুন')}
                </button>
              ) : null
            }
          >
            {grnFormOpen ? (
              <div className="mb-5 space-y-4 rounded-ql-card border border-ql-border bg-ql-surface-muted/40 p-4">
                <h3 className="text-[15px] font-semibold text-ql-ink">{L('Record Goods Received Note', 'মালামাল গ্রহণ নোট রেকর্ড')}</h3>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field label={L('Linked PO (optional)', 'সংযুক্ত পিও (ঐচ্ছিক)')}>
                    <select
                      className={SELECT_CLASS}
                      value={grnPoId}
                      onChange={(e) => {
                        const nextPoId = e.target.value;
                        setGrnPoId(nextPoId);
                        populateGrnFromPo(poById.get(nextPoId));
                      }}
                    >
                      <option value="">{L('Direct receipt (no PO)', 'সরাসরি গ্রহণ (পিও নেই)')}</option>
                      {purchaseOrders.map((po) => (
                        <option key={po.id} value={po.id}>{po.poNumber} · {po.partyNameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Supplier', 'সরবরাহকারী')} required>
                    <select className={SELECT_CLASS} value={grnPartyId} onChange={(e) => setGrnPartyId(e.target.value)}>
                      <option value="">{L('Select supplier', 'সরবরাহকারী নির্বাচন')}</option>
                      {suppliers.map((s) => (
                        <option key={s.id} value={s.id}>{s.code} — {s.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Warehouse', 'গুদাম')} required>
                    <select className={SELECT_CLASS} value={grnWarehouseId} onChange={(e) => setGrnWarehouseId(e.target.value)}>
                      <option value="">{L('Select warehouse', 'গুদাম নির্বাচন')}</option>
                      {activeWarehouses.map((w) => (
                        <option key={w.id} value={w.id}>{w.code} — {w.nameEn}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label={L('Received date', 'গ্রহণের তারিখ')} required>
                    <input type="date" className={INPUT_CLASS} value={grnReceivedDate} onChange={(e) => setGrnReceivedDate(e.target.value)} />
                  </Field>
                  <Field label={L('Supplier challan no.', 'সরবরাহকারী চালান নং')}>
                    <input className={INPUT_CLASS} value={grnChallanNo} onChange={(e) => setGrnChallanNo(e.target.value)} />
                  </Field>
                  <Field label={L('GRN number (optional)', 'জিআরএন নম্বর (ঐচ্ছিক)')}>
                    <input className={INPUT_CLASS} value={grnNumberInput} onChange={(e) => setGrnNumberInput(e.target.value)} placeholder={L('Auto if blank', 'ফাঁকা রাখলে স্বয়ংক্রিয়')} />
                  </Field>
                </div>
                <Field label={L('Notes', 'নোট')}>
                  <input className={INPUT_CLASS} value={grnNotes} onChange={(e) => setGrnNotes(e.target.value)} />
                </Field>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold text-ql-ink">{L('Received Items', 'গৃহীত পণ্য')}</span>
                    <button type="button" className="ql-btn ql-btn-secondary min-h-9 px-3 text-[12px]" onClick={() => setGrnLines((cur) => [...cur, blankGrnLine()])}>
                      <Plus size={14} aria-hidden="true" /> {L('Add line', 'সারি যোগ')}
                    </button>
                  </div>
                  {grnLines.map((line, idx) => (
                    <div key={line.key} className="grid gap-2 rounded-ql-control border border-ql-border bg-ql-surface p-2.5 sm:grid-cols-12">
                      <div className="sm:col-span-5">
                        <select
                          className={SELECT_CLASS}
                          aria-label={L(`GRN line ${idx + 1} item`, `জিআরএন সারি ${idx + 1} পণ্য`)}
                          value={line.itemId}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, itemId: e.target.value } : x)))}
                        >
                          <option value="">{L('Select item *', 'পণ্য নির্বাচন *')}</option>
                          {activeItems.map((it) => (
                            <option key={it.id} value={it.id}>{it.sku} — {it.nameEn}</option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Qty rec *', 'প্রাপ্ত *')}
                          value={line.quantityReceived}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityReceived: e.target.value } : x)))}
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Accepted', 'গৃহীত')}
                          value={line.quantityAccepted}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, quantityAccepted: e.target.value } : x)))}
                        />
                      </div>
                      <div className="flex items-center gap-1 sm:col-span-3">
                        <input
                          inputMode="decimal"
                          className={`${INPUT_CLASS} ql-num`}
                          placeholder={L('Unit cost', 'একক খরচ')}
                          value={line.unitCost}
                          onChange={(e) => setGrnLines((cur) => cur.map((x) => (x.key === line.key ? { ...x, unitCost: e.target.value } : x)))}
                        />
                        <button
                          type="button"
                          className="ql-btn ql-btn-ghost min-h-9 px-2 text-ql-danger"
                          disabled={grnLines.length <= 1}
                          aria-label={L('Remove line', 'সারি মুছুন')}
                          onClick={() => setGrnLines((cur) => (cur.length <= 1 ? cur : cur.filter((x) => x.key !== line.key)))}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex justify-end gap-2 border-t border-ql-border pt-3">
                  <button type="button" className="ql-btn ql-btn-secondary" onClick={() => setGrnFormOpen(false)} disabled={grnSaving}>
                    {L('Cancel', 'বাতিল')}
                  </button>
                  <button type="button" className="ql-btn ql-btn-primary" onClick={() => void submitGrn()} disabled={grnSaving}>
                    {grnSaving ? L('Recording…', 'রেকর্ড হচ্ছে…') : L('Save GRN', 'জিআরএন সংরক্ষণ')}
                  </button>
                </div>
              </div>
            ) : null}

            {grns.length === 0 ? (
              <EmptyState title={L('No GRNs recorded yet', 'এখনো কোনো জিআরএন নেই')} hint={L('Record a goods receipt from a PO or directly into a warehouse.', 'পিও থেকে বা সরাসরি গুদামে মালামাল গ্রহণ রেকর্ড করুন।')} />
            ) : (
              <DataTableContainer>
                <table className="ql-table w-full min-w-[820px] text-left text-[13px]">
                  <thead>
                    <tr className={TERRA_THEAD_ROW_CLASS}>
                      <th scope="col" className={thLabelClass(locale)}>{L('GRN #', 'জিআরএন নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('PO #', 'পিও নং')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Supplier', 'সরবরাহকারী')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Warehouse', 'গুদাম')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Received Date', 'গ্রহণের তারিখ')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Challan', 'চালান')}</th>
                      <th scope="col" className={thLabelClass(locale)}>{L('Status', 'অবস্থা')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Lines', 'সারি')}</th>
                      <th scope="col" className={thLabelClass(locale, 'right')}>{L('Actions', 'কার্যক্রম')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {grns.map((grn) => {
                      const po = grn.poId ? poById.get(grn.poId) : undefined;
                      const wh = warehouseById.get(grn.warehouseId);
                      return (
                        <tr key={grn.id} className="hover:bg-ql-surface-muted/50">
                          <td className="ql-num font-semibold text-ql-ink">{grn.grnNumber}</td>
                          <td className="ql-num text-ql-ink-muted">{po?.poNumber ?? '—'}</td>
                          <td className="text-ql-ink">{grn.partyNameEn}</td>
                          <td className="text-ql-ink-muted">{wh?.nameEn ?? grn.warehouseId}</td>
                          <td className="ql-num text-ql-ink-muted">{formatDate(grn.receivedDate)}</td>
                          <td className="ql-num text-ql-ink-muted">{grn.supplierChallanNo ?? '—'}</td>
                          <td><span className={poStatusTone(grn.status)}>{humanizeEnumLabel(grn.status, locale)}</span></td>
                          <td className="ql-num text-right text-ql-ink">{grn.lines.length}</td>
                          <td className="text-right">
                            {canCreateDraft ? (
                              <GrnCreateBillAction
                                grn={grn}
                                L={L}
                                onCreateBill={(entry) =>
                                  navigate("/app/purchases/new", { state: {
                                    poId: entry.poId ?? null,
                                    grnId: entry.id,
                                    partyId: entry.partyId,
                                  } })
                                }
                              />
                            ) : null}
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
