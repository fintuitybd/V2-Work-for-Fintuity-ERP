import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { SalesDocumentsView } from './SalesDocumentsView';
import { salesPaths } from './salesWorkstation';

export function SalesInvoicesView({ documentId }: { documentId?: string }) {
  const { locale } = usePreferences();
  return (
    <SalesDocumentsView
      base={salesPaths.invoices}
      documentId={documentId}
      title={localized(locale, 'Invoices', 'চালান')}
      types={['SALES_INVOICE', 'DEBIT_NOTE']}
      newPath="/app/sales/new"
      newLabel={localized(locale, 'New invoice', 'নতুন চালান')}
      invoiceStatuses
    />
  );
}
