import type { Locale } from './i18n';

export interface RootRecoveryCopy {
  title: string;
  body: string;
  retry: string;
  home: string;
}

const ROOT_RECOVERY_DICTIONARY: Record<Locale, RootRecoveryCopy> = {
  'en-BD': {
    title: 'Fintuity Accounting Suite could not load',
    body: 'Refresh the page. If the problem continues, contact your organisation administrator.',
    retry: 'Try again',
    home: 'Return to the home page',
  },
  'bn-BD': {
    title: 'ফিনটুইটি অ্যাকাউন্টিং স্যুট লোড করা যায়নি',
    body: 'পৃষ্ঠাটি পুনরায় লোড করুন। সমস্যা চলতে থাকলে আপনার প্রতিষ্ঠানের প্রশাসকের সাথে যোগাযোগ করুন।',
    retry: 'আবার চেষ্টা করুন',
    home: 'মূল পৃষ্ঠায় ফিরে যান',
  },
};

export function getRootRecoveryCopy(locale: Locale): RootRecoveryCopy {
  return ROOT_RECOVERY_DICTIONARY[locale] ?? ROOT_RECOVERY_DICTIONARY['en-BD'];
}
