import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { MarketingUiContext } from '../src/marketing/MarketingApp';
import { text, type MarketingLocale } from '../src/marketing/content';
import LegalPage from '../src/marketing/pages/LegalPage';
import SecurityPage from '../src/marketing/pages/SecurityPage';

function renderMarketingPage(Page: typeof SecurityPage | typeof LegalPage, locale: MarketingLocale): string {
  return renderToString(
    createElement(
      MarketingUiContext.Provider,
      {
        value: {
          locale,
          setLocale: () => undefined,
          t: (value) => text(value, locale),
        },
      },
      createElement(Page),
    ),
  );
}

describe('marketing security and legal governance copy', () => {
  it.each(['en-BD', 'bn-BD'] as const)(
    'renders SecurityPage and LegalPage cleanly in %s without stale or unapproved claims',
    (locale) => {
      const securityHtml = renderMarketingPage(SecurityPage, locale);
      const legalHtml = renderMarketingPage(LegalPage, locale);

      expect(securityHtml).not.toContain('undefined');
      expect(legalHtml).not.toContain('undefined');

      // Old COMM-001 contradiction removed
      expect(securityHtml).not.toContain(
        'Payroll, fixed assets, statutory filing integrations and group consolidation are not in scope.',
      );

      // Honest availability matrix + tenant exit + pending legal boundaries present
      expect(securityHtml).toContain(
        locale === 'en-BD' ? 'Release availability and scope matrix' : 'সংস্করণ প্রাপ্যতা ও পরিধি তালিকা',
      );
      expect(securityHtml).toContain(
        locale === 'en-BD' ? 'Scoped portable company exit bundle' : 'সীমাবদ্ধ পোর্টেবল কোম্পানি এক্সিট বান্ডেল',
      );
      expect(legalHtml).toContain(
        locale === 'en-BD'
          ? 'Data portability, governance and recovery boundaries'
          : 'ডেটা পোর্টেবিলিটি, পরিচালনা ও পুনরুদ্ধার সীমা',
      );
      expect(legalHtml).toContain(locale === 'en-BD' ? 'pending legal review' : 'আইনি পর্যালোচনার অপেক্ষায়');
    },
  );
});
