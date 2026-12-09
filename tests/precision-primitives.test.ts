import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DataGrid,
  KpiStrip,
  SlideOverDrawer,
  StatusPill,
  computeNextRowIndex,
  resolveVisibleColumns,
  sortGridRows,
  statusToneFor,
  toggleAllVisibleSelection,
  toggleRowSelection,
  type DataGridColumn,
  type KpiMetricItem,
} from '../src/components/precision';

interface LedgerSampleRow {
  id: string;
  code: string;
  customer: string;
  amount: number;
  status: string;
}

function makeRows(count: number): LedgerSampleRow[] {
  return Array.from({ length: count }, (_, index) => ({
    id: `row-${index}`,
    code: `INV-${String(index + 1).padStart(4, '0')}`,
    customer: `Customer ${index}`,
    amount: (index + 1) * 1250,
    status: index % 3 === 0 ? 'POSTED' : index % 3 === 1 ? 'PENDING' : 'OVERDUE',
  }));
}

const SAMPLE_COLUMNS: readonly DataGridColumn<LedgerSampleRow>[] = [
  {
    id: 'code',
    header: 'Document',
    sortable: true,
    hideable: false,
    width: '140px',
    accessor: (row) => row.code,
    cell: (row) => row.code,
  },
  {
    id: 'customer',
    header: 'Customer',
    sortable: true,
    width: 'minmax(180px, 1fr)',
    accessor: (row) => row.customer,
    cell: (row) => row.customer,
  },
  {
    id: 'amount',
    header: 'Amount',
    numeric: true,
    sortable: true,
    width: '140px',
    accessor: (row) => row.amount,
    cell: (row) => `৳${row.amount.toLocaleString('en-US')}`,
  },
  {
    id: 'status',
    header: 'Status',
    width: '130px',
    accessor: (row) => row.status,
    cell: (row) =>
      createElement(StatusPill, {
        tone: statusToneFor(row.status),
        children: row.status,
      }),
  },
];

describe('StatusPill', () => {
  it('maps ERP statuses via statusToneFor', () => {
    expect(statusToneFor('POSTED')).toBe('success');
    expect(statusToneFor('PAID')).toBe('success');
    expect(statusToneFor('ACTIVE')).toBe('success');
    expect(statusToneFor('APPROVED')).toBe('success');
    expect(statusToneFor('RECONCILED')).toBe('success');
    expect(statusToneFor('COMPLETED')).toBe('success');
    expect(statusToneFor('VERIFIED')).toBe('success');
    expect(statusToneFor('BALANCED')).toBe('success');

    expect(statusToneFor('PENDING')).toBe('warning');
    expect(statusToneFor('SUBMITTED')).toBe('warning');
    expect(statusToneFor('PARTIAL')).toBe('warning');
    expect(statusToneFor('DUE_SOON')).toBe('warning');
    expect(statusToneFor('UNMATCHED')).toBe('warning');
    expect(statusToneFor('IN_PROGRESS')).toBe('warning');

    expect(statusToneFor('OVERDUE')).toBe('danger');
    expect(statusToneFor('FAILED')).toBe('danger');
    expect(statusToneFor('REJECTED')).toBe('danger');
    expect(statusToneFor('ERROR')).toBe('danger');
    expect(statusToneFor('VOID')).toBe('danger');
    expect(statusToneFor('REVERSED')).toBe('danger');
    expect(statusToneFor('CANCELLED')).toBe('danger');
    expect(statusToneFor('UNBALANCED')).toBe('danger');

    expect(statusToneFor('OPEN')).toBe('info');
    expect(statusToneFor('INFO')).toBe('info');
    expect(statusToneFor('LOCKED')).toBe('info');

    expect(statusToneFor('DRAFT')).toBe('neutral');
    expect(statusToneFor('NOT_STARTED')).toBe('neutral');
    expect(statusToneFor('something_unknown')).toBe('neutral');
  });

  it('renders all 5 semantic tones with >=12px text, tabular-nums, and WCAG contrast tokens', () => {
    const tones = ['success', 'warning', 'danger', 'neutral', 'info'] as const;
    for (const tone of tones) {
      const html = renderToString(
        createElement(StatusPill, { tone, size: 'sm', dot: true }, tone.toUpperCase()),
      );
      expect(html).toContain('text-[12px]');
      expect(html).toContain('leading-4');
      expect(html).toContain('tabular-nums');
      expect(html).toContain('rounded-full');
      expect(html).not.toContain('uppercase');
    }

    const successHtml = renderToString(createElement(StatusPill, { tone: 'success' }, 'Posted'));
    expect(successHtml).toContain('bg-ql-success-soft');
    expect(successHtml).toContain('--ql-success-ink');

    const dangerHtml = renderToString(createElement(StatusPill, { tone: 'danger' }, 'Overdue'));
    expect(dangerHtml).toContain('bg-ql-danger-soft');
    expect(dangerHtml).toContain('--ql-danger-ink');
  });
});

describe('KpiStrip', () => {
  it('renders forced-error metrics with role="alert" and Retry button, never silent zeroes', () => {
    const items: KpiMetricItem[] = [
      {
        id: 'cash',
        label: 'Cash on hand',
        value: '৳124,512.45',
        sublabel: 'Updated just now',
        status: 'ok',
        tone: 'success',
      },
      {
        id: 'receivables',
        label: 'Accounts receivable',
        value: null,
        status: 'error',
        errorMessage: 'Ledger service unavailable',
        onRetry: vi.fn(),
      },
      {
        id: 'null-ok',
        label: 'Payables due',
        value: null,
        status: 'ok',
      },
      {
        id: 'pending',
        label: 'Pending approvals',
        value: null,
        status: 'loading',
      },
    ];

    const html = renderToString(createElement(KpiStrip, { items, ariaLabel: 'Summary KPIs' }));

    expect(html).toContain('৳124,512.45');
    expect(html).toContain('tabular-nums');
    expect(html).toContain('role="alert"');
    expect(html).toContain('Ledger service unavailable');
    expect(html).toContain('Retry');
    expect(html).toContain('ql-skeleton');
    expect(html).not.toContain('0.00');
    expect(html).not.toContain('৳0');
  });

  it('renders inaccessible and not_applicable states without zeroes', () => {
    const items: KpiMetricItem[] = [
      { id: 'sec', label: 'Payroll total', value: null, status: 'inaccessible' },
      { id: 'na', label: 'FX gain', value: null, status: 'not_applicable' },
    ];
    const html = renderToString(createElement(KpiStrip, { items }));
    expect(html).toContain('Restricted');
    expect(html).toContain('N/A');
    expect(html).not.toContain('0.00');
  });
});

describe('SlideOverDrawer', () => {
  it('renders md and lg drawers with logical positioning, accessible title/description, and close control', () => {
    const onOpenChange = vi.fn();
    const mdHtml = renderToString(
      createElement(SlideOverDrawer, {
        open: true,
        onOpenChange,
        title: 'Invoice INV-0042',
        description: 'Review posted ledger entries',
        size: 'md',
        portal: false,
        footer: createElement('button', { type: 'button' }, 'Post payment'),
        children: createElement('p', null, 'Line items content'),
      }),
    );

    expect(mdHtml).toContain('role="dialog"');
    expect(mdHtml).toContain('max-w-[480px]');
    expect(mdHtml).toContain('end-0');
    expect(mdHtml).toContain('<h2');
    expect(mdHtml).toContain('Invoice INV-0042');
    expect(mdHtml).toContain('Review posted ledger entries');
    expect(mdHtml).toContain('Close drawer');
    expect(mdHtml).toContain('Post payment');

    const lgHtml = renderToString(
      createElement(SlideOverDrawer, {
        open: true,
        onOpenChange,
        title: 'Journal Detail',
        size: 'lg',
        side: 'start',
        portal: false,
        children: createElement('p', null, 'Entries'),
      }),
    );
    expect(lgHtml).toContain('max-w-[640px]');
    expect(lgHtml).toContain('start-0');
  });
});

describe('DataGrid', () => {
  it('virtualizes 500 rows using @tanstack/react-virtual (row 0 rendered, row 499 not in DOM)', () => {
    const rows = makeRows(500);
    const html = renderToString(
      createElement(DataGrid<LedgerSampleRow>, {
        columns: SAMPLE_COLUMNS,
        rows,
        getRowKey: (row) => row.id,
        ariaLabel: 'Sales invoices',
        rowHeight: 40,
        containerHeight: 400,
        sort: { columnId: 'code', direction: 'asc' },
        filterBar: createElement('span', null, 'All statuses'),
      }),
    );

    expect(html).toContain('aria-rowcount="501"');
    expect(html).toContain('aria-sort="ascending"');
    expect(html).toContain('All statuses');
    expect(html).toContain('Columns');
    expect(html).toContain('INV-0001');
    expect(html).toContain('Customer 0');
    expect(html).not.toContain('INV-0500');
    expect(html).not.toContain('Customer 499');
  });

  it('supports bulk selection helpers across 500 rows and renders bulk action bar', () => {
    const rows = makeRows(500);
    const allKeys = rows.map((row) => row.id);

    const step1 = toggleRowSelection(new Set(), 'row-0');
    expect(step1.has('row-0')).toBe(true);
    expect(step1.size).toBe(1);

    const step2 = toggleRowSelection(step1, 'row-0');
    expect(step2.size).toBe(0);

    const allSelected = toggleAllVisibleSelection(new Set(), allKeys);
    expect(allSelected.size).toBe(500);

    const cleared = toggleAllVisibleSelection(allSelected, allKeys);
    expect(cleared.size).toBe(0);

    const html = renderToString(
      createElement(DataGrid<LedgerSampleRow>, {
        columns: SAMPLE_COLUMNS,
        rows: rows.slice(0, 20),
        getRowKey: (row) => row.id,
        selectable: true,
        selectedRowKeys: new Set(['row-0', 'row-1']),
        onSelectedRowKeysChange: vi.fn(),
        bulkActions: createElement('button', { type: 'button' }, 'Approve selected'),
      }),
    );

    expect(html).toContain('2 selected');
    expect(html).toContain('Approve selected');
    expect(html).toContain('Clear');
    expect(html).toContain('aria-checked="mixed"');
  });

  it('sorts rows via sortGridRows and filters hideable columns via resolveVisibleColumns', () => {
    const rows = makeRows(5);
    const sortedDesc = sortGridRows(rows, SAMPLE_COLUMNS, {
      columnId: 'amount',
      direction: 'desc',
    });
    expect(sortedDesc.map((r) => r.id)).toEqual(['row-4', 'row-3', 'row-2', 'row-1', 'row-0']);

    const sortedAsc = sortGridRows(sortedDesc, SAMPLE_COLUMNS, {
      columnId: 'code',
      direction: 'asc',
    });
    expect(sortedAsc.map((r) => r.id)).toEqual(['row-0', 'row-1', 'row-2', 'row-3', 'row-4']);

    const visible = resolveVisibleColumns(
      SAMPLE_COLUMNS,
      new Set(['code', 'customer']),
    );
    expect(visible.map((c) => c.id)).toEqual(['code', 'amount', 'status']);
  });

  it('computes keyboard navigation row indices within bounds', () => {
    expect(computeNextRowIndex(-1, 'ArrowDown', 10)).toBe(0);
    expect(computeNextRowIndex(0, 'ArrowDown', 10)).toBe(1);
    expect(computeNextRowIndex(9, 'ArrowDown', 10)).toBe(9);
    expect(computeNextRowIndex(0, 'ArrowUp', 10)).toBe(0);
    expect(computeNextRowIndex(5, 'ArrowUp', 10)).toBe(4);
    expect(computeNextRowIndex(5, 'Home', 10)).toBe(0);
    expect(computeNextRowIndex(2, 'End', 10)).toBe(9);
    expect(computeNextRowIndex(0, 'ArrowDown', 0)).toBe(-1);
  });

  it('renders layout-matched skeleton rows when loading, alert banner on error, and empty state', () => {
    const loadingHtml = renderToString(
      createElement(DataGrid<LedgerSampleRow>, {
        columns: SAMPLE_COLUMNS,
        rows: [],
        getRowKey: (row) => row.id,
        loading: true,
        skeletonRowCount: 6,
      }),
    );
    expect(loadingHtml).toContain('ql-skeleton');
    expect(loadingHtml).not.toContain('ql-spinner');

    const errorHtml = renderToString(
      createElement(DataGrid<LedgerSampleRow>, {
        columns: SAMPLE_COLUMNS,
        rows: [],
        getRowKey: (row) => row.id,
        error: 'Failed to fetch invoices',
        onRetry: vi.fn(),
      }),
    );
    expect(errorHtml).toContain('role="alert"');
    expect(errorHtml).toContain('Failed to fetch invoices');
    expect(errorHtml).toContain('Retry');

    const emptyHtml = renderToString(
      createElement(DataGrid<LedgerSampleRow>, {
        columns: SAMPLE_COLUMNS,
        rows: [],
        getRowKey: (row) => row.id,
        emptyTitle: 'No invoices yet',
        emptyDescription: 'Create your first invoice to start tracking receivables.',
        emptyAction: createElement('button', { type: 'button' }, 'New invoice'),
      }),
    );
    expect(emptyHtml).toContain('No invoices yet');
    expect(emptyHtml).toContain('New invoice');
  });
});
