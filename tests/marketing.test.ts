import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { MarketingUiContext, type MarketingUi } from '../src/marketing/MarketingApp';
import { text, type LocalizedText } from '../src/marketing/content';
import LandingPage from '../src/marketing/pages/LandingPage';
import LegalPage from '../src/marketing/pages/LegalPage';
import SecurityPage from '../src/marketing/pages/SecurityPage';

const englishUi: MarketingUi = {
  locale: 'en-BD',
  setLocale: () => undefined,
  t: (value: LocalizedText) => text(value, 'en-BD'),
};

const banglaUi: MarketingUi = {
  locale: 'bn-BD',
  setLocale: () => undefined,
  t: (value: LocalizedText) => text(value, 'bn-BD'),
};

function renderPage(page: ReturnType<typeof createElement>, ui: MarketingUi = englishUi): string {
  return renderToString(
    createElement(MarketingUiContext.Provider, { value: ui }, createElement(MemoryRouter, null, page)),
  );
}

describe('public marketing pages', () => {
  it('renders the landing page with the honest product story and working routes', () => {
    const html = renderPage(createElement(LandingPage));

    expect(html).toContain('Close the month without rebuilding it.');
    expect(html).toContain('id="contact"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('href="#workflows"');
    expect(html).toContain('/marketing/screens/sales-lines.jpg');
    expect(html).toContain('Illustrative management accounts layout');
    expect(html).toContain('Synthetic test data');
    expect(html).toContain('Unaudited');
    expect(html).toContain('does not file returns, issue audit opinions');
  });

  it('does not make unverified audit, certification or security claims', () => {
    const landing = renderPage(createElement(LandingPage));
    const security = renderPage(createElement(SecurityPage));
    const legal = renderPage(createElement(LegalPage));

    expect(landing).not.toMatch(/Independent Auditor/i);
    expect(landing).not.toMatch(/bank-grade/i);
    expect(landing).not.toMatch(/NBR-approved/i);
    expect(landing).not.toMatch(/Big-4/i);
    expect(landing).not.toMatch(/100% compliant/i);
    expect(security).toContain('No independent audit');
    expect(security).toContain('No guarantee that a VAT return');
    expect(legal).toContain('does not file a return');
    expect(legal).toContain('issue an audit opinion');
  });

  it('provides a labelled path to request a walkthrough', () => {
    const html = renderPage(createElement(LandingPage));
    expect(html).toContain('Request a walkthrough');
    expect(html).toContain('Work email');
    expect(html).toContain('Company');
    expect(html).toContain('Do not include financial records');
    expect(html).toContain('href="/legal"');
  });

  it('renders the 6 core enterprise pillars, interactive workstation switcher, and Bangladesh Statutory Coverage Matrix in English and Bangla', () => {
    const enHtml = renderPage(createElement(LandingPage), englishUi);
    const bnHtml = renderPage(createElement(LandingPage), banglaUi);

    // Statutory Coverage Matrix schedules
    expect(enHtml).toContain('Mushak 4.3');
    expect(enHtml).toContain('Mushak 6.2.1');
    expect(enHtml).toContain('Mushak 6.6');
    expect(enHtml).toContain('Mushak 6.8');
    expect(enHtml).toContain('Mushak 6.10');
    expect(enHtml).toContain('Mushak 9.1 (12-Part)');
    expect(enHtml).toContain('TR-6 Treasury Challan');
    expect(enHtml).toContain('Section 163');
    expect(enHtml).toContain('WPPF');
    expect(enHtml).toContain('RJSC Schedule XI');

    // Interactive workstation tabs
    expect(enHtml).toContain('Quote-to-Cash &amp; Mushak 6.3 Split Workbench');
    expect(enHtml).toContain('12-Part Mushak 9.1 &amp; Mushak 6.6 VDS Return Console');
    expect(enHtml).toContain('Import BoE Landed Cost &amp; IAS 2 Perpetual Inventory');
    expect(enHtml).toContain('ITA 2023 s.163 Minimum Tax, Payroll WPPF &amp; 9-Tab CA Audit Pack');
    expect(enHtml).toContain('Dr === Cr');

    // Bangla rendering verification
    expect(bnHtml).toContain('কোট-টু-ক্যাশ ও মূসক ৬.৩ স্প্লিট ওয়ার্কবেঞ্চ');
    expect(bnHtml).toContain('১২-পর্বের মূসক ৯.১ ও দ্বি-স্তরীয় মূসক ৬.৬ ভিডিএস কনসোল');
    expect(bnHtml).toContain('আমদানি বিল অব এন্ট্রি ল্যান্ডেড কস্ট ও আইএএস ২ ইনভেন্টরি');
    expect(bnHtml).toContain('Mushak 6.2.1');
    expect(bnHtml).toContain('Mushak 6.8');
  });
});
