import * as Dialog from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { useRef, type ReactNode } from 'react';

export type SlideOverDrawerSize = 'md' | 'lg';
export type SlideOverDrawerSide = 'end' | 'start';

export interface SlideOverDrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  size?: SlideOverDrawerSize;
  side?: SlideOverDrawerSide;
  closeLabel?: string;
  footer?: ReactNode;
  children: ReactNode;
  portal?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<SlideOverDrawerSize, string> = {
  md: 'max-w-[480px]',
  lg: 'max-w-[640px]',
};

const SIDE_CLASSES: Record<SlideOverDrawerSide, string> = {
  end: 'end-0 border-s',
  start: 'start-0 border-e',
};

/**
 * Accessible slide-over detail/drill-down drawer built on Radix Dialog.
 * Supports focus trapping, Esc dismissal, focus return, RTL logical edges, and SSR inspection via portal={false}.
 */
export function SlideOverDrawer({
  open,
  onOpenChange,
  title,
  description,
  size = 'md',
  side = 'end',
  closeLabel = 'Close drawer',
  footer,
  children,
  portal = true,
  className = '',
}: SlideOverDrawerProps) {
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const drawerNodes = (
    <>
      <Dialog.Overlay className="fixed inset-0 z-50 bg-ql-ink/30 transition-opacity duration-[200ms] ease-ql-out motion-reduce:transition-none [.hc_&]:bg-black/60" />
      <Dialog.Content
        {...(description ? {} : { 'aria-describedby': undefined })}
        onOpenAutoFocus={() => {
          const activeElement = document.activeElement;
          restoreFocusRef.current = activeElement instanceof HTMLElement ? activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          // Controlled drawers are opened by page controls outside the Radix root.
          event.preventDefault();
          restoreFocusRef.current?.focus({ preventScroll: true });
          restoreFocusRef.current = null;
        }}
        className={`fixed inset-y-0 z-50 flex w-full flex-col border-ql-border bg-ql-surface shadow-ql-popover outline-none transition-transform duration-[200ms] ease-ql-out motion-reduce:transition-none [.hc_&]:border-2 [.hc_&]:border-ql-border-strong ${SIZE_CLASSES[size]} ${SIDE_CLASSES[side]} ${className}`.trim()}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ql-border px-5 py-4">
          <div className="min-w-0">
            <Dialog.Title className="text-[16px] font-semibold leading-6 text-ql-ink">
              {title}
            </Dialog.Title>
            {description ? (
              <Dialog.Description className="mt-1 text-[13px] leading-5 text-ql-ink-muted">
                {description}
              </Dialog.Description>
            ) : null}
          </div>
          <Dialog.Close asChild>
            <button
              type="button"
              aria-label={closeLabel}
              className="grid h-9 w-9 shrink-0 place-items-center rounded-ql-control text-ql-ink-muted transition-colors duration-[150ms] hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus"
            >
              <X size={18} aria-hidden="true" />
            </button>
          </Dialog.Close>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4 text-[14px] leading-5 text-ql-ink">
          {children}
        </div>

        {footer ? (
          <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-ql-border bg-ql-surface px-5 py-3.5">
            {footer}
          </div>
        ) : null}
      </Dialog.Content>
    </>
  );

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      {portal ? <Dialog.Portal>{drawerNodes}</Dialog.Portal> : drawerNodes}
    </Dialog.Root>
  );
}

export default SlideOverDrawer;
