import { describe, expect, it } from 'vitest';
import {
  applyBatchBalanceRules,
  buildCsv,
  buildJournalsFromSimulation,
  buildSpreadsheetML,
  parseAndSimulateImport,
  parseSpreadsheetTextToObjects,
  parseSpreadsheetTextToRows,
  type ImportState,
} from '../src/core/import-export/xlsxEngine';
import {
  JournalPostingError,
  journalTotals,
  postJournal,
  type JournalPostContext,
} from '../src/core/ledger/ledgerEngine';
import { createSeedDataset } from '../src/core/ledger/seedData';
import {
  addDays,
  applyRateBps,
  bdtToPoisha,
  daysBetween,
  formatPoisha,
  numberToWordsBangla,
  numberToWordsEnglish,
  safeParseBdtToPoisha,
  safeParseBigInt,
  sumPoisha,
  takaInWords,
} from '../src/core/money';
import type { AccountingPeriod } from '../src/core/types';

const dataset = createSeedDataset('APEX');
const periods: AccountingPeriod[] = [
  { code: '2026-10', label: 'October 2026', start_date: '2026-10-01', end_date: '2026-10-31', status: 'OPEN' },
];

function makeRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1_664_525, state) + 1_013_904_223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

describe('money invariants (deterministic property cases)', () => {
  it('round-trips decimal BDT strings through integer poisha without floating point', () => {
    const random = makeRng(0x51f15e);
    for (let index = 0; index < 500; index += 1) {
      const whole = Math.floor(random() * 10_000_000);
      const paisa = Math.floor(random() * 100);
      const text = `${whole}.${String(paisa).padStart(2, '0')}`;
      expect(bdtToPoisha(text)).toBe(BigInt(whole) * 100n + BigInt(paisa));
      expect(bdtToPoisha(`(${text})`)).toBe(-(BigInt(whole) * 100n + BigInt(paisa)));
    }
  });

  it('keeps floor <= half-up <= ceiling for positive bases and rates', () => {
    const random = makeRng(0xb4d6e7);
    for (let index = 0; index < 500; index += 1) {
      const base = BigInt(Math.floor(random() * 1_000_000_000) + 1);
      const rateBps = Math.floor(random() * 2_000);
      const floor = applyRateBps(base, rateBps, 'FLOOR');
      const halfUp = applyRateBps(base, rateBps, 'HALF_UP');
      const ceiling = applyRateBps(base, rateBps, 'CEIL');
      expect(floor).toBeLessThanOrEqual(halfUp);
      expect(halfUp).toBeLessThanOrEqual(ceiling);
      expect(ceiling - floor).toBeLessThanOrEqual(1n);
    }
  });

  it('formats each parsed amount with two deterministic decimal places', () => {
    const random = makeRng(0x1ed6e7);
    for (let index = 0; index < 200; index += 1) {
      const poisha = BigInt(Math.floor(random() * 1_000_000_000));
      const formatted = formatPoisha(poisha, { showSymbol: false });
      expect(formatted).toMatch(/^-?[0-9,]+\.\d{2}$/);
      expect(bdtToPoisha(formatted)).toBe(poisha);
    }
  });

  it('posts generated journals that are exactly balanced and preserve every poisha', () => {
    const random = makeRng(0xba1a4ce);
    for (let index = 0; index < 200; index += 1) {
      const amount = BigInt(Math.floor(random() * 100_000_000) + 1);
      const context: JournalPostContext = {
        journals: [],
        periods,
        accounts: dataset.accounts,
        actor: 'property-test',
      };
      const journal = postJournal(
        {
          book_type: 'STATUTORY_BD',
          bin_unit_id: 'BU-DHK',
          document_date: '2026-10-15',
          posting_date: '2026-10-15',
          source_module: 'MANUAL_JOURNAL',
          narration_en: `Generated balanced journal ${index}`,
          narration_bn: `তৈরি সুষম জার্নাল ${index}`,
          created_by: 'property-test',
          lines: [
            { account_code: '5200', debit_poisha: amount },
            { account_code: '1110', credit_poisha: amount },
          ],
        },
        context,
      );
      expect(journal.lines).toHaveLength(2);
      const totals = journalTotals(journal.lines);
      expect(totals.debit_poisha).toBe(amount);
      expect(totals.credit_poisha).toBe(amount);
      expect(totals.balanced).toBe(true);
      expect(sumPoisha(journal.lines.map((line) => line.debit_poisha - line.credit_poisha))).toBe(0n);
      expect(journal.audit_hash).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('never posts a one-poisha unbalanced journal', () => {
    const context: JournalPostContext = {
      journals: [],
      periods,
      accounts: dataset.accounts,
      actor: 'property-test',
    };
    try {
      postJournal(
        {
          book_type: 'STATUTORY_BD',
          bin_unit_id: 'BU-DHK',
          document_date: '2026-10-15',
          posting_date: '2026-10-15',
          source_module: 'MANUAL_JOURNAL',
          narration_en: 'Unbalanced property case',
          narration_bn: 'অসুষম পরীক্ষা',
          created_by: 'property-test',
          lines: [
            { account_code: '5200', debit_poisha: 100_000n },
            { account_code: '1110', credit_poisha: 99_999n },
          ],
        },
        context,
      );
      throw new Error('A one-poisha imbalance must be rejected.');
    } catch (error) {
      expect(error).toBeInstanceOf(JournalPostingError);
      expect((error as JournalPostingError).code).toBe('UNBALANCED');
    }
  });

  it('parses CSV/XLSX BDT strings like "1000" as 100000n poisha while keeping safeParseBigInt raw', () => {
    expect(bdtToPoisha('1000')).toBe(100_000n);
    expect(safeParseBdtToPoisha('1000')).toBe(100_000n);
    expect(safeParseBdtToPoisha('1,250.50')).toBe(125_050n);
    expect(safeParseBdtToPoisha('৳ ১,০০০')).toBe(100_000n);
    expect(safeParseBdtToPoisha('')).toBe(0n);
    expect(safeParseBdtToPoisha('invalid')).toBe(0n);

    // Explicit raw poisha/integer parser must NOT multiply by 100 or coerce BDT decimals
    expect(safeParseBigInt('1000')).toBe(1_000n);
    expect(safeParseBigInt('100000n')).toBe(100_000n);
    expect(safeParseBigInt(1000)).toBe(1_000n);
    expect(safeParseBigInt('1000.50')).toBe(0n);
    expect(safeParseBigInt(12.34)).toBe(0n);

    const importState: ImportState = {
      tenant: dataset.tenant,
      accounts: dataset.accounts,
      journals: [],
      commercialDocs: [],
      periods,
      parties: dataset.parties,
      bankAccounts: dataset.bankAccounts,
    };

    const bulkCsv = [
      'journal_no,date,account_code,debit,credit,narration,party,book_type',
      'CSV-JE-001,2026-10-15,5200,1000,0,Office rent,,STATUTORY_BD',
      'CSV-JE-001,2026-10-15,1110,0,1000,Cash paid,,STATUTORY_BD',
    ].join('\n');
    const bulkRows = parseSpreadsheetTextToObjects(bulkCsv);
    const bulkSim = applyBatchBalanceRules(parseAndSimulateImport(bulkRows, importState, { pipeline: 'BULK_JOURNAL' }));
    expect(bulkSim.valid_rows).toBe(2);
    expect(bulkSim.total_debit_poisha).toBe(100_000n);
    expect(bulkSim.total_credit_poisha).toBe(100_000n);
    expect(bulkSim.rows[0]?.amount_poisha).toBe(100_000n);
    const bulkCommit = buildJournalsFromSimulation(bulkSim, {
      state: importState,
      batchId: 'BATCH-CSV-BULK',
      committedBy: 'tester',
    });
    expect(bulkCommit.drafts).toHaveLength(1);
    expect(bulkCommit.drafts[0]?.lines[0]?.debit_poisha).toBe(100_000n);
    expect(bulkCommit.drafts[0]?.lines[1]?.credit_poisha).toBe(100_000n);

    const salesCsv = [
      'doc_type,doc_no,date,party_name,party_bin,party_tin,base_amount,tax_category,tds_nature,payment_method',
      'SALES_INVOICE,CSV-INV-001,2026-10-15,Meghna Distribution Ltd.,004271836-0203,138547291063,1000,STANDARD_15,NONE,BANK',
    ].join('\n');
    const salesRows = parseSpreadsheetTextToObjects(salesCsv);
    const salesSim = parseAndSimulateImport(salesRows, importState, { pipeline: 'SALES_PURCHASE' });
    expect(salesSim.rows[0]?.amount_poisha).toBe(100_000n);
    expect(salesSim.output_vat_poisha).toBe(15_000n);

    const bankCsv = [
      'bank_account,date,description,reference,receipt,payment,fee',
      '1110,2026-10-15,Customer transfer,REF-1,1000,0,15.50',
    ].join('\n');
    const bankRows = parseSpreadsheetTextToObjects(bankCsv);
    const bankSim = parseAndSimulateImport(bankRows, importState, { pipeline: 'BANK_MFS' });
    expect(bankSim.rows[0]?.amount_poisha).toBe(100_000n);
    const bankCommit = buildJournalsFromSimulation(bankSim, {
      state: importState,
      batchId: 'BATCH-CSV-BANK',
      committedBy: 'tester',
    });
    expect(bankCommit.totalDebit).toBe(101_550n);
  });

  it('keeps addDays pure UTC across Asia/Dhaka, month, year, and leap-year boundaries', () => {
    expect(addDays('2026-10-15', 0)).toBe('2026-10-15');
    expect(addDays('2026-10-15', 1)).toBe('2026-10-16');
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-01-01', -1)).toBe('2025-12-31');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    expect(addDays('2025-02-28', 1)).toBe('2025-03-01');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
    expect(daysBetween('2026-10-15', addDays('2026-10-15', 45))).toBe(45);
  });

  it('formats takaInWords recursively for >= 1,000 crore without undefined output', () => {
    const oneThousandCrorePoisha = 1_000n * 10_000_000n * 100n;
    expect(takaInWords(oneThousandCrorePoisha, 'en-BD')).toBe('One Thousand Crore Taka Only');
    expect(takaInWords(oneThousandCrorePoisha, 'bn-BD')).toBe('এক হাজার কোটি টাকা মাত্র');

    const largeCrorePoisha = 125_432n * 10_000_000n * 100n;
    expect(takaInWords(largeCrorePoisha, 'en-BD')).toBe(
      'One Lakh Twenty Five Thousand Four Hundred Thirty Two Crore Taka Only',
    );
    expect(takaInWords(largeCrorePoisha, 'bn-BD')).toBe('এক লক্ষ পঁচিশ হাজার চারশত বত্রিশ কোটি টাকা মাত্র');

    const mixedLargePoisha = oneThousandCrorePoisha + 5_025_000n * 100n + 50n;
    expect(takaInWords(mixedLargePoisha, 'en-BD')).toBe(
      'One Thousand Crore Fifty Lakh Twenty Five Thousand Taka and Fifty Poisha Only',
    );
    expect(takaInWords(-oneThousandCrorePoisha, 'en-BD')).toBe('Minus One Thousand Crore Taka Only');
    expect(numberToWordsEnglish(1_000 * 10_000_000)).toBe('One Thousand Crore');
    expect(numberToWordsBangla(1_000 * 10_000_000)).toBe('এক হাজার কোটি');

    const oneCroreCrorePoisha = 10_000_000n * 10_000_000n * 100n;
    expect(takaInWords(oneCroreCrorePoisha, 'en-BD')).toBe('One Crore Crore Taka Only');
    expect(takaInWords(oneCroreCrorePoisha, 'bn-BD')).toBe('এক কোটি কোটি টাকা মাত্র');
    expect(takaInWords(largeCrorePoisha, 'en-BD')).not.toContain('undefined');
    expect(takaInWords(largeCrorePoisha, 'bn-BD')).not.toContain('undefined');
  });

  it('round-trips signed 9,007,199,254,740,993 poisha through UI money formatting, CSV, and SpreadsheetML XLSX (REP-003)', () => {
    const pos = 9_007_199_254_740_993n;
    const neg = -9_007_199_254_740_993n;

    const posUi = formatPoisha(pos, { locale: 'en-BD', grouping: 'LAKH_CRORE' });
    const negUi = formatPoisha(neg, { locale: 'en-BD', grouping: 'LAKH_CRORE' });
    expect(posUi).toContain('.93');
    expect(negUi).toContain('.93');
    expect(bdtToPoisha(posUi)).toBe(pos);
    expect(bdtToPoisha(negUi)).toBe(neg);

    const csv = buildCsv([
      ['label', 'poisha', 'bdt'],
      ['Positive boundary', pos.toString(), '90071992547409.93'],
      ['Negative boundary', neg.toString(), '-90071992547409.93'],
      ['Formula injection', '=cmd|calc', '-cmd|calc'],
    ]);
    expect(csv).toContain(',9007199254740993,90071992547409.93');
    expect(csv).toContain(',-9007199254740993,-90071992547409.93');
    expect(csv).toContain("'=cmd|calc,'-cmd|calc");

    const csvRows = parseSpreadsheetTextToRows(csv);
    const xml = buildSpreadsheetML([{ name: 'Report', rows: csvRows }]);
    expect(xml).toContain('<Data ss:Type="String">90071992547409.93</Data>');
    expect(xml).toContain('<Data ss:Type="String">-90071992547409.93</Data>');
    expect(xml).not.toContain('90071992547409.94');
    const parsedXml = parseSpreadsheetTextToRows(xml);
    expect(parsedXml[1]).toEqual(['Positive boundary', '9007199254740993', '90071992547409.93']);
    expect(parsedXml[2]).toEqual(['Negative boundary', '-9007199254740993', '-90071992547409.93']);
  });
});
