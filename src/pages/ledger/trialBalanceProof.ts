import type { Locale } from '../../core/i18n';

export interface TrialBalanceProofResult {
  balanced: boolean;
  checkedLabel: string;
  differenceLabel: string;
  sentence: string;
}

export function formatTrialBalanceVerification(
  params: {
    generatedAt: string | null | undefined;
    differencePoisha: string | bigint;
    balanced: boolean;
    locale: Locale;
    money: (poisha: bigint, opts?: { sign?: boolean }) => string;
  } | null,
): TrialBalanceProofResult | null {
  if (!params || !params.generatedAt) return null;

  const parsedDate = new Date(params.generatedAt);
  const checkedLabel = Number.isNaN(parsedDate.getTime())
    ? params.generatedAt
    : new Intl.DateTimeFormat(params.locale === 'bn-BD' ? 'bn-BD' : 'en-GB', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(parsedDate);

  const differencePoisha =
    typeof params.differencePoisha === 'bigint'
      ? params.differencePoisha
      : BigInt(params.differencePoisha || '0');
  const differenceLabel = params.money(differencePoisha, { sign: differencePoisha !== 0n });

  const sentence =
    params.locale === 'bn-BD'
      ? `${checkedLabel} তারিখে রেওয়ামিল যাচাই করা হয়েছে। পার্থক্য: ${differenceLabel}।`
      : `Trial balance checked on ${checkedLabel}. Difference: ${differenceLabel}.`;

  return {
    balanced: params.balanced && differencePoisha === 0n,
    checkedLabel,
    differenceLabel,
    sentence,
  };
}
