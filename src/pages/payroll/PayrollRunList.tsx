import { Link } from 'react-router-dom';
import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { localized } from '../../core/i18n';
import type { PayrollRun } from '../../payroll/api';
import { usePreferences } from '../../preferences/AppPreferences';

export function PayrollRunList({ runs }: { runs: PayrollRun[] }) {
  const { locale, money } = usePreferences();
  const L = (en: string, bn: string) => localized(locale, en, bn);
  return (
    <DataTableContainer>
      <table className="ql-table w-full">
        <caption className="sr-only">{L('Payroll runs', 'পে-রোল রান')}</caption>
        <thead>
          <tr>
            <th scope="col">{L('Batch date', 'ব্যাচের তারিখ')}</th>
            <th scope="col">{L('Status', 'অবস্থা')}</th>
            <th scope="col" className="text-end">
              {L('Employees', 'কর্মী')}
            </th>
            <th scope="col" className="text-end">
              {L('Net payable', 'প্রদেয় বেতন')}
            </th>
          </tr>
        </thead>
        <tbody>
          {runs.length === 0 ? (
            <tr>
              <td colSpan={4}>{L('No payroll runs yet.', 'এখনও কোনো পে-রোল রান নেই।')}</td>
            </tr>
          ) : (
            runs.map((run) => (
              <tr key={run.id}>
                <td>
                  <Link
                    className="ql-num underline underline-offset-2"
                    to={`/app/payroll/runs/${encodeURIComponent(run.id)}`}
                  >
                    {run.batchDate}
                  </Link>
                </td>
                <td>{humanizeEnumLabel(run.status, locale)}</td>
                <td className="ql-num text-end">{run.linesCount}</td>
                <td className="ql-num text-end">
                  {run.netPayablePoisha === undefined ? '—' : money(BigInt(run.netPayablePoisha))}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </DataTableContainer>
  );
}
