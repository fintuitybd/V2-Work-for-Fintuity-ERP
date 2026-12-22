import { bdtToPoisha } from '../../core/money';
import { parseQtyScaled4 } from './purchaseOrderMatching';

export interface FormLine {
  key: string;
  itemId: string;
  descriptionEn: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discount: string;
  taxCategory: string;
  accountId: string;
  warehouseId: string;
}

export function safeBdtToPoisha(raw: string): bigint {
  try {
    const val = bdtToPoisha(raw.trim() || '0');
    return val < 0n ? 0n : val;
  } catch {
    return 0n;
  }
}

export function computeLineBasePoisha(line: FormLine): bigint {
  const qtyScaled = parseQtyScaled4(line.quantity);
  const unitPricePoisha = safeBdtToPoisha(line.unitPrice);
  const discountPoisha = safeBdtToPoisha(line.discount);
  const gross = (qtyScaled * unitPricePoisha + 5_000n) / 10_000n;
  return gross > discountPoisha ? gross - discountPoisha : 0n;
}
