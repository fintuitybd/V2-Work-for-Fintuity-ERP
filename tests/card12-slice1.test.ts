import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AppPreferencesProvider } from '../src/preferences/AppPreferences';
import type { CompanyProfile } from '../src/setup/api';
import CompanyProfileStep from '../src/pages/setup/CompanyProfileStep';
import {
  coordinateSetupExit,
  isCompanyProfileDirty,
  profileToFormState,
  validateCompanyProfileForm,
} from '../src/pages/setup/setupExit';
import { formatTrialBalanceVerification } from '../src/pages/ledger/trialBalanceProof';
import { formatPoisha } from '../src/core/money';

function sampleProfile(): CompanyProfile {
  return {
    id: 'comp-1',
    organisationId: 'org-1',
    legalName: 'Padma Services Ltd',
    tradeName: 'Padma',
    entityType: 'PRIVATE_LIMITED',
    industry: 'SERVICES_IT',
    tin: '123456789012',
    bin: '001234567-0101',
    rjscNo: 'C-12345',
    address: 'House 10, Road 4, Banani, Dhaka',
    phone: '+8801711000000',
    email: 'accounts@padma.example',
    reportingFramework: 'IFRS_FOR_SMES_BFRS',
    baseCurrency: 'BDT',
    timezone: 'Asia/Dhaka',
    status: 'ACTIVE',
    onboardingCompletedAt: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('Card 12 Slice 1 · UX-01 setup save and exit', () => {
  it('tracks dirty company profile state accurately', () => {
    const profile = sampleProfile();
    const initial = profileToFormState(profile);
    expect(isCompanyProfileDirty(profile, initial)).toBe(false);
    expect(isCompanyProfileDirty(profile, { ...initial, legalName: 'Padma Updated Ltd' })).toBe(true);
    expect(isCompanyProfileDirty(profile, { ...initial, tradeName: '' })).toBe(true);
  });

  it('validates required profile fields and picks the first invalid field in EN and BN', () => {
    const base = profileToFormState(sampleProfile());

    const emptyLegal = validateCompanyProfileForm({ ...base, legalName: '   ' }, 'en-BD');
    expect(emptyLegal.valid).toBe(false);
    expect(emptyLegal.firstInvalidField).toBe('legalName');
    expect(emptyLegal.fieldErrors.legalName).toContain('Legal name');

    const emptyAddressBn = validateCompanyProfileForm({ ...base, address: '' }, 'bn-BD');
    expect(emptyAddressBn.valid).toBe(false);
    expect(emptyAddressBn.firstInvalidField).toBe('address');
    expect(emptyAddressBn.fieldErrors.address).toContain('ঠিকানা');

    const missingContact = validateCompanyProfileForm({ ...base, phone: '', email: '  ' }, 'en-BD');
    expect(missingContact.valid).toBe(false);
    expect(missingContact.firstInvalidField).toBe('phone');

    const badEmail = validateCompanyProfileForm({ ...base, email: 'not-an-email' }, 'bn-BD');
    expect(badEmail.valid).toBe(false);
    expect(badEmail.firstInvalidField).toBe('email');
    expect(badEmail.fieldErrors.email).toContain('ইমেইল');
  });

  it('coordinates setup exit without discarding dirty changes or exiting on failed save', async () => {
    const saveClean = vi.fn(async () => true);
    expect(await coordinateSetupExit({ isDirty: () => false, save: saveClean })).toBe('EXITED_CLEAN');
    expect(saveClean).not.toHaveBeenCalled();

    const saveOk = vi.fn(async () => true);
    expect(await coordinateSetupExit({ isDirty: () => true, save: saveOk })).toBe('SAVED_AND_EXITED');
    expect(saveOk).toHaveBeenCalledTimes(1);

    const saveFail = vi.fn(async () => false);
    expect(await coordinateSetupExit({ isDirty: () => true, save: saveFail })).toBe('BLOCKED');
    expect(saveFail).toHaveBeenCalledTimes(1);
  });

  it('renders CompanyProfileStep in EN without throwing', () => {
    const html = renderToString(
      createElement(AppPreferencesProvider, {
        applyDocument: false,
        children: createElement(CompanyProfileStep, {
          profile: sampleProfile(),
          canManage: true,
          onSaved: async () => undefined,
        }),
      }),
    );
    expect(html).toContain('Padma Services Ltd');
    expect(html).toContain('Save company identity');
  });
});

describe('Card 12 Slice 1 · UX-03 scoped trial balance verification', () => {
  it('returns null when trial balance is unavailable', () => {
    expect(formatTrialBalanceVerification(null)).toBeNull();
    expect(
      formatTrialBalanceVerification({
        generatedAt: null,
        differencePoisha: '0',
        balanced: true,
        locale: 'en-BD',
        money: (poisha, opts) => formatPoisha(poisha, { locale: 'en-BD', showSign: opts?.sign }),
      }),
    ).toBeNull();
  });

  it('formats EN and BN verification sentences including large negative differences', () => {
    const enProof = formatTrialBalanceVerification({
      generatedAt: '2026-11-24T10:30:00.000Z',
      differencePoisha: '0',
      balanced: true,
      locale: 'en-BD',
      money: (poisha, opts) => formatPoisha(poisha, { locale: 'en-BD', numeral: 'latin', showSign: opts?.sign }),
    });
    expect(enProof?.balanced).toBe(true);
    expect(enProof?.sentence).toMatch(/^Trial balance checked on .+\. Difference: .*0\.00\.$/);

    const bnProof = formatTrialBalanceVerification({
      generatedAt: '2026-11-24T10:30:00.000Z',
      differencePoisha: '-9007199254740993',
      balanced: false,
      locale: 'bn-BD',
      money: (poisha, opts) => formatPoisha(poisha, { locale: 'bn-BD', numeral: 'bn', showSign: opts?.sign }),
    });
    expect(bnProof?.balanced).toBe(false);
    expect(bnProof?.sentence).toContain('তারিখে রেওয়ামিল যাচাই করা হয়েছে। পার্থক্য:');
    expect(bnProof?.sentence).toContain('৯,০০,৭১,৯৯,২৫,৪৭,৪০৯.৯৩');
  });
});
