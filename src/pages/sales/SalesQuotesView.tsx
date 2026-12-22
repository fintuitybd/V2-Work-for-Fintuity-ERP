import { localized } from '../../core/i18n';
import { usePreferences } from '../../preferences/AppPreferences';
import { SalesDocumentsView } from './SalesDocumentsView';
import { salesPaths } from './salesWorkstation';

export function SalesQuotesView({ documentId }: { documentId?: string }) {
  const { locale } = usePreferences();
  return (
    <SalesDocumentsView
      base={salesPaths.quotes}
      documentId={documentId}
      title={localized(locale, 'Quotes', 'কোটেশন')}
      types={['SALES_QUOTATION', 'PROFORMA_INVOICE']}
      newPath={`${salesPaths.quotes}/new`}
      newLabel={localized(locale, 'New quote', 'নতুন কোটেশন')}
    />
  );
}

export function SalesOrdersView({ documentId }: { documentId?: string }) {
  const { locale } = usePreferences();
  return (
    <SalesDocumentsView
      base={salesPaths.orders}
      documentId={documentId}
      title={localized(locale, 'Pro forma orders', 'প্রোফর্মা অর্ডার')}
      types={['PROFORMA_INVOICE']}
      newPath={`${salesPaths.orders}/new`}
      newLabel={localized(locale, 'New pro forma', 'নতুন প্রোফর্মা')}
    />
  );
}

export function SalesCreditNotesView({ documentId }: { documentId?: string }) {
  const { locale } = usePreferences();
  return (
    <SalesDocumentsView
      base={salesPaths.creditNotes}
      documentId={documentId}
      title={localized(locale, 'Credit notes', 'ক্রেডিট নোট')}
      types={['CREDIT_NOTE']}
      newPath={`${salesPaths.creditNotes}/new`}
      newLabel={localized(locale, 'New credit note', 'নতুন ক্রেডিট নোট')}
    />
  );
}
