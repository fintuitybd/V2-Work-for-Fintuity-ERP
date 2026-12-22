import { DataTableContainer } from '../../components/ui/DataTable';
import { humanizeEnumLabel } from '../../components/ui/WorkstationVisuals';
import { SourceAttachments } from './SourceAttachments';

type Props = {
  L: (en: string, bn: string) => string;
  activeLevel: 3 | 1 | 2;
  companyId: string;
  drillData: import('../../reports/api').StatementDrillDown;
  locale: import('../../core/i18n').Locale;
  setSourceDocumentId: import('react').Dispatch<import('react').SetStateAction<string | null>>;
  sourceDocumentId: string | null;
};

export function StatementSourceDocuments({
  L,
  activeLevel,
  companyId,
  drillData,
  locale,
  setSourceDocumentId,
  sourceDocumentId,
}: Props) {
  return (
    <>
      {activeLevel === 3 ? (
        <>
          <DataTableContainer>
            <table className="ql-table min-w-[820px] text-[12px]">
              <caption className="sr-only">
                {L('Source Mushak and Treasury Challan documents', 'উৎস মূসক ও ট্রেজারি চালান নথি')}
              </caption>
              <thead>
                <tr>
                  <th scope="col">{L('Document Type', 'নথির ধরন')}</th>
                  <th scope="col">{L('Document No / Ref', 'নথি নং / রেফারেন্স')}</th>
                  <th scope="col">{L('Date', 'তারিখ')}</th>
                  <th scope="col">{L('Mushak 6.3 Serial', 'মূসক ৬.৩ সিরিয়াল')}</th>
                  <th scope="col">{L('Mushak 6.6 Cert #', 'মূসক ৬.৬ সনদ নং')}</th>
                  <th scope="col">{L('A-Challan / Code', 'এ-চালান / কোড')}</th>
                  <th scope="col" className="text-end">
                    {L('Tax Base', 'কর ভিত্তি')}
                  </th>
                  <th scope="col" className="text-end">
                    {L('VAT / TDS', 'ভ্যাট / টিডিএস')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {drillData.level3.sourceDocuments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-ql-ink-muted">
                      {L(
                        'No source statutory documents directly attached to this balance.',
                        'এই ব্যালেন্সের সাথে সরাসরি কোনো সংবিধিবদ্ধ উৎস নথি সংযুক্ত নেই।',
                      )}
                    </td>
                  </tr>
                ) : (
                  drillData.level3.sourceDocuments.map((doc, idx) => (
                    <tr key={`${doc.journalId}:${idx}`}>
                      <td className="font-semibold text-ql-ink">
                        <span className="ql-badge ql-badge-neutral text-[12px]">
                          {humanizeEnumLabel(doc.documentType, locale)}
                        </span>
                      </td>
                      <td className="ql-num font-medium text-ql-ink">
                        {doc.documentType === 'PURCHASE_BILL' && doc.sourceDocId ? (
                          <button
                            type="button"
                            className="underline underline-offset-2"
                            onClick={() => setSourceDocumentId(doc.sourceDocId)}
                          >
                            {doc.documentNo ?? L('View source files', 'উৎস ফাইল দেখুন')}
                          </button>
                        ) : (
                          doc.documentNo
                        )}
                      </td>
                      <td className="ql-num text-ql-ink-muted">{doc.documentDate}</td>
                      <td className="ql-num text-ql-ink">
                        {doc.mushak63Serial ? (
                          <span className="font-semibold text-ql-info">{doc.mushak63Serial}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="ql-num text-ql-ink">
                        {doc.mushak66Certificate ? (
                          <span className="font-semibold text-ql-success">{doc.mushak66Certificate}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="ql-num text-[12px]">
                        {doc.challanNumber ? (
                          <div>
                            <span className="font-bold text-ql-ink">{doc.challanNumber}</span>
                            <div className="text-[12px] text-ql-ink-muted">{doc.economicCode}</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="ql-num text-end text-ql-ink">{doc.baseBdt ? `৳${doc.baseBdt}` : '—'}</td>
                      <td className="ql-num text-end font-bold text-ql-ink">{doc.taxBdt ? `৳${doc.taxBdt}` : '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </DataTableContainer>
          {sourceDocumentId ? (
            <SourceAttachments
              key={sourceDocumentId}
              companyId={companyId}
              entityType="purchase_document"
              documentId={sourceDocumentId}
            />
          ) : null}
        </>
      ) : null}
    </>
  );
}
