import { normalizeDigits } from '../../core/money';
import type { GoodsReceivedNote, PurchaseDocument, PurchaseDocumentLine, PurchaseOrder } from '../../purchases/api';
import { toBigIntSafe } from '../../components/ui/WorkstationVisuals';
import { newKey } from './purchasesUi';

interface GrnFormLine {
  key: string;
  poLineId: string;
  itemId: string;
  quantityReceived: string;
  quantityAccepted: string;
  unitCost: string;
}
export function parseQtyScaled4(raw: string): bigint {
  const cleaned = normalizeDigits(raw).replace(/[,\s]/g, '').trim();
  if (!cleaned || !/^\d*(\.\d*)?$/.test(cleaned) || cleaned === '.') return 0n;
  const [wholeRaw = '0', fracRaw = ''] = cleaned.split('.');
  const whole = wholeRaw === '' ? 0n : BigInt(wholeRaw);
  const frac = BigInt((fracRaw + '0000').slice(0, 4));
  return whole * 10_000n + frac;
}

export function formatQtyScaled4(scaled: bigint): string {
  const safe = scaled < 0n ? 0n : scaled;
  const whole = safe / 10_000n;
  const frac = safe % 10_000n;
  if (frac === 0n) return whole.toString();
  return `${whole.toString()}.${frac.toString().padStart(4, '0').replace(/0+$/, '')}`;
}
export function blankGrnLine(): GrnFormLine {
  return { key: newKey('grn-line'), poLineId: '', itemId: '', quantityReceived: '1', quantityAccepted: '1', unitCost: '' };
}

export function buildGrnLinesFromPo(po: PurchaseOrder, fallbackItemId = ''): {
  lines: GrnFormLine[];
  hasRemainingQuantity: boolean;
} {
  const mapped = po.lines.map((line) => {
    const ord = parseQtyScaled4(line.quantityOrdered);
    const rec = parseQtyScaled4(line.quantityReceived);
    const rem = ord > rec ? ord - rec : 0n;
    const qtyText = formatQtyScaled4(rem);
    return {
      rem,
      line: {
        key: newKey('grn-line'),
        poLineId: line.id,
        itemId: line.itemId ?? fallbackItemId,
        quantityReceived: qtyText,
        quantityAccepted: qtyText,
        unitCost: line.unitPriceBdt,
      },
    };
  });
  const pending = mapped.filter((entry) => entry.rem > 0n).map((entry) => entry.line);
  if (pending.length > 0) {
    return { lines: pending, hasRemainingQuantity: true };
  }
  return {
    lines: mapped.length > 0 ? mapped.map((entry) => entry.line) : [blankGrnLine()],
    hasRemainingQuantity: false,
  };
}
export function poStatusTone(status: string): string {
  if (status === 'BILLED' || status === 'RECEIVED' || status === 'APPROVED') return 'ql-badge ql-badge-success';
  if (status === 'PARTIALLY_RECEIVED' || status === 'OPEN') return 'ql-badge ql-badge-info';
  if (status === 'CANCELLED') return 'ql-badge ql-badge-danger';
  return 'ql-badge ql-badge-neutral';
}


type MatchBillLine = Pick<PurchaseDocumentLine, 'itemId' | 'descriptionEn' | 'quantity' | 'unit' | 'unitPricePoisha'>;
type MatchBill = Pick<PurchaseDocument, 'poId' | 'grnId' | 'partyId' | 'status' | 'grossPoisha'> & {
  lines: readonly MatchBillLine[];
};

type MatchBadge = { label: string; className: string };

function matchText(text: string): string {
  return text.trim().toLowerCase();
}

function sameUnit(a: string, b: string): boolean {
  return Boolean(a.trim()) && matchText(a) === matchText(b);
}

function findMatchingPoLine(docLine: MatchBillLine, poLines: PurchaseOrder['lines']) {
  const unitMatches = (line: PurchaseOrder['lines'][number]) => sameUnit(line.unit, docLine.unit);
  const descriptionMatches = (line: PurchaseOrder['lines'][number]) =>
    matchText(line.descriptionEn) === matchText(docLine.descriptionEn);
  const sameItem = docLine.itemId ? poLines.filter((line) => line.itemId === docLine.itemId && unitMatches(line)) : [];
  return sameItem.find(descriptionMatches) ?? sameItem[0] ??
    poLines.find((line) => line.itemId === null && descriptionMatches(line) && unitMatches(line));
}

/** 3-way match (PO ↔ GRN ↔ Bill) checking GRN status and line quantities/prices. */
export function threeWayMatchBadge(
  po: PurchaseOrder | null,
  grn: GoodsReceivedNote | null,
  document: MatchBill,
  L: (en: string, bn: string) => string,
): MatchBadge {
  if (!document.poId && !document.grnId) {
    return {
      label: L('Direct Bill (No PO/GRN)', 'সরাসরি বিল (পিও/জিআরএন নেই)'),
      className: 'ql-badge ql-badge-neutral',
    };
  }
  if (po?.status === 'CANCELLED') {
    return {
      label: L('3-Way Variance (PO Cancelled)', '৩-পথ পার্থক্য (পিও বাতিল)'),
      className: 'ql-badge ql-badge-danger',
    };
  }
  if (grn?.status === 'CANCELLED') {
    return {
      label: L('3-Way Variance (GRN Cancelled)', '৩-পথ পার্থক্য (জিআরএন বাতিল)'),
      className: 'ql-badge ql-badge-danger',
    };
  }
  if (grn?.status === 'BILLED' && document.status === 'DRAFT') {
    return {
      label: L('3-Way Variance (GRN Already Billed)', '৩-পথ পার্থক্য (জিআরএন ইতিমধ্যে বিলকৃত)'),
      className: 'ql-badge ql-badge-warning',
    };
  }
  if (
    (po && po.partyId !== document.partyId) || (grn &&
    (grn.partyId !== document.partyId ||
      (po && grn.poId && grn.poId !== po.id) ||
      (!document.poId && grn.poId)))
  ) {
    return {
      label: L('3-Way Variance (PO/GRN Mismatch)', '৩-পথ পার্থক্য (পিও/জিআরএন অমিল)'),
      className: 'ql-badge ql-badge-warning',
    };
  }
  if (po && toBigIntSafe(document.grossPoisha) > toBigIntSafe(po.totalPoisha)) {
    return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
  }

  if (po || grn) {
    const addedByPoLine = new Map<string, bigint>();
    const addedByGrnKey = new Map<string, bigint>();

    for (const docLine of document.lines) {
      const qty = parseQtyScaled4(docLine.quantity);
      if (qty <= 0n) {
        return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
      }

      let matchedPoLine: PurchaseOrder['lines'][number] | undefined;
      if (po) {
        matchedPoLine = findMatchingPoLine(docLine, po.lines);
        if (!matchedPoLine) {
          return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
        }
        if (toBigIntSafe(docLine.unitPricePoisha) > toBigIntSafe(matchedPoLine.unitPricePoisha)) {
          return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
        }
        const nextAdded = (addedByPoLine.get(matchedPoLine.id) ?? 0n) + qty;
        addedByPoLine.set(matchedPoLine.id, nextAdded);
        const ordered = parseQtyScaled4(matchedPoLine.quantityOrdered);
        const received = parseQtyScaled4(matchedPoLine.quantityReceived);
        const priorBilled = parseQtyScaled4(matchedPoLine.quantityBilled);
        const cumulativeBilled = document.status === 'DRAFT' ? priorBilled + nextAdded : nextAdded;
        if (
          cumulativeBilled > ordered ||
          cumulativeBilled > received ||
          (document.status === 'POSTED' && (priorBilled > ordered || priorBilled > received))
        ) {
          return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
        }
      }

      if (grn) {
        const receipts = grn.lines.filter((receipt) =>
          docLine.itemId === receipt.itemId && sameUnit(docLine.unit, receipt.unit) &&
          (!matchedPoLine || !receipt.poLineId || receipt.poLineId === matchedPoLine.id),
        );
        const grnKey = matchedPoLine ? matchedPoLine.id : docLine.itemId + ':' + matchText(docLine.unit);
        const nextGrnAdded = (addedByGrnKey.get(grnKey) ?? 0n) + qty;
        addedByGrnKey.set(grnKey, nextGrnAdded);
        const grnAccepted = receipts.reduce((total, receipt) => total + parseQtyScaled4(receipt.quantityAccepted), 0n);
        if (grnAccepted <= 0n || nextGrnAdded > grnAccepted) {
          return { label: L('3-Way Variance', '৩-পথ পার্থক্য'), className: 'ql-badge ql-badge-warning' };
        }
      }
    }
  }

  if (document.poId && document.grnId) {
    if (po && grn) {
      if (document.status === 'DRAFT') {
        return {
          label: L('3-Way Match Preview', '৩-পথ মিলের প্রিভিউ'),
          className: 'ql-badge ql-badge-info',
        };
      }
      return { label: L('3-Way Matched', '৩-পথ মিলেছে'), className: 'ql-badge ql-badge-success' };
    }
    return { label: L('3-Way Linked', '৩-পথ সংযুক্ত'), className: 'ql-badge ql-badge-info' };
  }
  return { label: L('2-Way Linked', '২-পথ সংযুক্ত'), className: 'ql-badge ql-badge-info' };
}
