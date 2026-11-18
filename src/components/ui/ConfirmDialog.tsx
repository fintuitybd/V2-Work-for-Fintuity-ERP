import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { Dialog } from './Dialog';

export type ConfirmDialogTone = 'danger' | 'warning' | 'brand';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description?: string;
  children?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  locale?: 'en-BD' | 'bn-BD';
  tone?: ConfirmDialogTone;
  loading?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel?: () => void;
  onClose?: () => void;
}

const CONFIRM_STYLES: Record<ConfirmDialogTone, string> = {
  danger: 'bg-ql-danger text-ql-ink-inverse hover:opacity-95',
  warning: 'border border-ql-warning/50 bg-ql-warning-soft text-ql-ink hover:border-ql-warning',
  brand: 'bg-ql-brand text-ql-brand-ink hover:bg-ql-brand-hover',
};

const CALLOUT_STYLES: Record<ConfirmDialogTone, string> = {
  danger: 'border-ql-danger/35 bg-ql-danger-soft text-ql-ink',
  warning: 'border-ql-warning/35 bg-ql-warning-soft text-ql-ink',
  brand: 'border-ql-border bg-ql-surface-muted text-ql-ink',
};

/**
 * Standardized destructive/reversible action confirmation modal built on `Dialog`.
 * Replaces native `window.confirm` dialogs with keyboard-trapped, bilingual confirmation UI.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  children,
  confirmLabel,
  cancelLabel,
  locale,
  tone = 'danger',
  loading = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  onClose,
}: ConfirmDialogProps) {
  const isBangla =
    locale === 'bn-BD' ||
    (locale === undefined && typeof document !== 'undefined' && document.documentElement.lang === 'bn-BD');
  const handleDismiss = onCancel ?? onClose ?? (() => undefined);

  const resolvedConfirm = confirmLabel ?? (isBangla ? 'নিশ্চিত করুন' : 'Confirm');
  const resolvedCancel = cancelLabel ?? (isBangla ? 'বাতিল করুন' : 'Cancel');
  const ToneIcon = tone === 'danger' ? ShieldAlert : tone === 'warning' ? AlertTriangle : CheckCircle2;

  return (
    <Dialog
      open={open}
      onClose={loading ? () => undefined : handleDismiss}
      title={title}
      size="sm"
      closeLabel={resolvedCancel}
      footer={
        <>
          <button
            type="button"
            disabled={loading}
            onClick={handleDismiss}
            className="min-h-11 rounded-ql-control border border-ql-border bg-ql-surface px-4 py-2 text-[13.5px] font-medium text-ql-ink transition-colors hover:bg-ql-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-50"
          >
            {resolvedCancel}
          </button>
          <button
            type="button"
            disabled={loading || confirmDisabled}
            onClick={() => void onConfirm()}
            className={`min-h-11 rounded-ql-control px-4 py-2 text-[13.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus disabled:opacity-50 ${CONFIRM_STYLES[tone]}`}
          >
            {loading ? (isBangla ? 'প্রক্রিয়াধীন…' : 'Working…') : resolvedConfirm}
          </button>
        </>
      }
    >
      {description || children ? (
        <div className="space-y-3">
          {description ? (
            <div className={`flex items-start gap-2.5 rounded-ql-control border p-3 text-[13.5px] leading-5 ${CALLOUT_STYLES[tone]}`}>
              <ToneIcon
                size={16}
                aria-hidden="true"
                className={`mt-0.5 shrink-0 ${
                  tone === 'danger' ? 'text-ql-danger' : tone === 'warning' ? 'text-ql-warning' : 'text-ql-accent'
                }`}
              />
              <p className="min-w-0 flex-1">{description}</p>
            </div>
          ) : null}
          {children}
        </div>
      ) : null}
    </Dialog>
  );
}

export default ConfirmDialog;
