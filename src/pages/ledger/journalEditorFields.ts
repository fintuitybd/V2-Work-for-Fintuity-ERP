import type { JournalDetail } from '../../ledger/api';
import type { FiscalPeriod } from '../../setup/api';
import { dateToday, dateWithin } from './ledgerUi';

export interface EditorLine {
  key: string;
  accountId: string;
  debit: string;
  credit: string;
  partyReference: string;
  partyName: string;
  costCenter: string;
  projectCode: string;
  memo: string;
}

function lineKey(): string {
  return `jl-${Math.random().toString(36).slice(2, 10)}`;
}

export function blankLine(): EditorLine {
  return {
    key: lineKey(),
    accountId: '',
    debit: '',
    credit: '',
    partyReference: '',
    partyName: '',
    costCenter: '',
    projectCode: '',
    memo: '',
  };
}

export function fromJournal(journal: JournalDetail): EditorLine[] {
  return journal.lines.map((line) => ({
    key: line.id,
    accountId: line.accountId,
    debit: line.debitBdt === '0.00' ? '' : line.debitBdt,
    credit: line.creditBdt === '0.00' ? '' : line.creditBdt,
    partyReference: line.partyReference ?? '',
    partyName: line.partyName ?? '',
    costCenter: line.costCenter ?? '',
    projectCode: line.projectCode ?? '',
    memo: line.memo ?? '',
  }));
}

export function defaultDate(periods: FiscalPeriod[]): string {
  const today = dateToday();
  const current = periods.find((period) => dateWithin(period, today));
  if (current) return today;
  return periods.find((period) => period.status === 'OPEN')?.startDate ?? periods[0]?.startDate ?? today;
}

export function asOptional(value: string): string | null {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}
