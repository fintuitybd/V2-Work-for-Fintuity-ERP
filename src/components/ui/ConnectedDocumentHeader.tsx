import { isValidElement, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { Check, ChevronDown, ChevronRight, X } from 'lucide-react';

export type DocumentStepState = 'complete' | 'current' | 'upcoming' | 'cancelled';
export type DocumentBadgeTone = 'neutral' | 'brand' | 'accent' | 'success' | 'warning' | 'danger' | 'info';
export interface DocumentBreadcrumb { label: string; href?: string }
export interface DocumentStatusBadge { label: string; tone?: DocumentBadgeTone }

export interface DocumentStatusStep { id?: string; label: string; state: DocumentStepState; hint?: string }
export interface DocumentAction {
  label: string; onClick?: () => void; href?: string; icon?: ReactNode;
  disabled?: boolean; tone?: 'primary' | 'accent' | 'danger' | 'secondary' | 'ghost';
}
export interface SmartButtonItem {
  id?: string; label: string; value?: ReactNode; count?: ReactNode;
  icon?: ReactNode; href?: string; onClick?: () => void; active?: boolean; badge?: string;
}

export interface ConnectedDocumentHeaderProps {
  breadcrumbs?: DocumentBreadcrumb[];
  eyebrow?: string;
  title: ReactNode;
  documentNumber?: string;
  status?: ReactNode | DocumentStatusBadge;
  statusBadge?: ReactNode | DocumentStatusBadge;
  primaryAction?: DocumentAction | ReactNode;
  secondaryActions?: DocumentAction[] | ReactNode;
  steps?: DocumentStatusStep[];
  smartButtons?: SmartButtonItem[];
  meta?: ReactNode;
  className?: string;
}

const STEP_STYLES: Record<DocumentStepState, { pill: string; dot: string; line: string }> = {
  complete: { pill: 'border-ql-accent/40 bg-ql-accent-soft/60 text-ql-ink', dot: 'bg-ql-accent text-ql-ink-inverse', line: 'bg-ql-accent/55' },
  current: { pill: 'border-ql-brand/45 bg-ql-brand-soft text-ql-brand font-semibold', dot: 'bg-ql-brand text-ql-brand-ink', line: 'bg-ql-border' },
  upcoming: { pill: 'border-ql-border bg-ql-surface-muted/65 text-ql-ink-muted', dot: 'border border-ql-border-strong bg-ql-surface text-ql-ink-subtle', line: 'bg-ql-border' },
  cancelled: { pill: 'border-ql-danger/40 bg-ql-danger-soft text-ql-danger', dot: 'bg-ql-danger text-ql-ink-inverse', line: 'bg-ql-danger/45' },
};
const BADGE_CLASS: Record<DocumentBadgeTone, string> = {
  neutral: 'ql-badge ql-badge-neutral', brand: 'ql-badge ql-badge-brand', accent: 'ql-badge ql-badge-accent',
  success: 'ql-badge ql-badge-success', warning: 'ql-badge ql-badge-warning', danger: 'ql-badge ql-badge-danger', info: 'ql-badge ql-badge-info',
};
const ACTION_CLASS: Record<NonNullable<DocumentAction['tone']>, string> = {
  primary: 'ql-btn ql-btn-primary', accent: 'ql-btn ql-btn-accent', danger: 'ql-btn ql-btn-danger',
  secondary: 'ql-btn ql-btn-secondary', ghost: 'ql-btn ql-btn-ghost',
};
const FOCUSABLE = 'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function renderHref(href: string, className: string, children: ReactNode, key?: string) {
  return href.startsWith('/') ? <Link key={key} to={href} className={className}>{children}</Link> : <a key={key} href={href} className={className}>{children}</a>;
}

function renderActionButton(action: DocumentAction | ReactNode, defaultTone: 'primary' | 'secondary', key?: string) {
  if (!action) return null;
  if (isValidElement(action) || typeof action !== 'object' || !('label' in action)) return action;
  const cls = ACTION_CLASS[action.tone ?? defaultTone];
  const content = (<>{action.icon}<span>{action.label}</span></>);
  if (action.href && !action.disabled) return renderHref(action.href, cls, content, key);
  return <button key={key} type="button" onClick={action.onClick} disabled={action.disabled} className={cls}>{content}</button>;
}

/** Connected horizontal status progression ribbon (complete / current / upcoming / cancelled). */
export function StatusStepperRibbon({ steps, ariaLabel = 'Document lifecycle', className = '' }: {
  steps: DocumentStatusStep[]; ariaLabel?: string; className?: string;
}) {
  if (steps.length === 0) return null;
  return (
    <nav aria-label={ariaLabel} className={className}>
      <ol className="flex flex-wrap items-center gap-1.5 sm:gap-2">
        {steps.map((step, index) => {
          const style = STEP_STYLES[step.state];
          return (
            <li key={step.id ?? `${step.label}-${index}`} className="flex items-center gap-1.5 sm:gap-2">
              <div aria-current={step.state === 'current' ? 'step' : undefined} className={`inline-flex items-center gap-2 rounded-ql-control border px-2.5 py-1.5 text-[12.5px] leading-4 ${style.pill}`}>
                <span aria-hidden="true" className={`ql-num grid h-5 w-5 shrink-0 place-items-center rounded-full text-[12px] font-bold ${style.dot}`}>
                  {step.state === 'complete' ? <Check size={12} /> : step.state === 'cancelled' ? <X size={12} /> : index + 1}
                </span>
                <span>{step.label}</span>
                {step.hint ? <span className="ql-num text-[12px] opacity-80">{step.hint}</span> : null}
              </div>
              {index < steps.length - 1 ? <span aria-hidden="true" className={`hidden h-px w-4 shrink-0 sm:block ${style.line}`} /> : null}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Odoo-style linked summary/navigation bar with `.ql-num` figures and `<Link>` or `onClick`. */
export function SmartButtonBar({ items, className = '' }: { items: SmartButtonItem[]; className?: string }) {
  if (items.length === 0) return null;
  return (
    <div className={`flex flex-wrap items-stretch gap-2 ${className}`}>
      {items.map((item, index) => {
        const displayValue = item.value ?? item.count;
        const baseCls = `inline-flex min-h-11 items-center gap-2.5 rounded-ql-control border px-3 py-1.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus ${
          item.active ? 'border-ql-accent/55 bg-ql-accent-soft/50 text-ql-ink' : 'border-ql-border bg-ql-surface text-ql-ink hover:border-ql-border-strong hover:bg-ql-surface-muted/70'
        }`;
        const inner = (
          <>
            {item.icon ? <span aria-hidden="true" className={item.active ? 'text-ql-accent' : 'text-ql-brand'}>{item.icon}</span> : null}
            <span className="min-w-0">
              {displayValue !== undefined && displayValue !== null ? <span className="ql-num block text-[14px] font-bold leading-tight text-ql-ink">{displayValue}</span> : null}
              <span className="block text-[12px] font-medium leading-tight text-ql-ink-muted">{item.label}</span>
            </span>
            {item.badge ? <span className="ql-badge ql-badge-accent text-[12px]">{item.badge}</span> : null}
          </>
        );
        const key = item.id ?? `${item.label}-${index}`;
        if (item.href) return renderHref(item.href, baseCls, inner, key);
        if (item.onClick) return <button key={key} type="button" onClick={item.onClick} className={baseCls}>{inner}</button>;
        return <div key={key} className={baseCls}>{inner}</div>;
      })}
    </div>
  );
}

/** Connected Quiet Ledger document header: breadcrumb, number, status, 1 primary CTA, stepper & smart buttons. */
export function ConnectedDocumentHeader({
  breadcrumbs, eyebrow, title, documentNumber, status, statusBadge,
  primaryAction, secondaryActions, steps, smartButtons, meta, className = '',
}: ConnectedDocumentHeaderProps) {
  const resolvedStatus = statusBadge ?? status;
  const statusNode = resolvedStatus && typeof resolvedStatus === 'object' && !isValidElement(resolvedStatus) && 'label' in resolvedStatus
    ? <span className={BADGE_CLASS[resolvedStatus.tone ?? 'neutral']}>{resolvedStatus.label}</span>
    : resolvedStatus;
  const crumbCls = 'rounded-ql-control px-1.5 py-0.5 transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus';

  return (
    <header className={`ql-card rounded-ql-card p-4 sm:p-5 ${className}`}>
      {breadcrumbs && breadcrumbs.length > 0 ? (
        <nav aria-label="Breadcrumb" className="mb-2.5">
          <ol className="flex flex-wrap items-center gap-1 text-[12.5px] font-semibold text-ql-ink-muted">
            {breadcrumbs.map((crumb, idx) => {
              const last = idx === breadcrumbs.length - 1;
              return (
                <li key={`${crumb.label}-${idx}`} className="flex items-center gap-1">
                  {crumb.href && !last ? renderHref(crumb.href, crumbCls, crumb.label) : (
                    <span className={last ? 'font-bold text-ql-ink' : undefined} aria-current={last ? 'page' : undefined}>{crumb.label}</span>
                  )}
                  {last ? null : <ChevronRight size={13} aria-hidden="true" className="text-ql-ink-subtle" />}
                </li>
              );
            })}
          </ol>
        </nav>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          {eyebrow ? <p className="ql-terra-eyebrow mb-1.5"><span className="ql-terra-diamond" aria-hidden="true" /><span>{eyebrow}</span></p> : null}
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-balance text-[22px] font-semibold leading-[1.2] tracking-[-0.03em] text-ql-ink sm:text-[25px]">{title}</h1>
            {documentNumber ? <span className="ql-badge ql-badge-neutral ql-num">{documentNumber}</span> : null}
            {statusNode}
          </div>
          {meta ? <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[12.5px] text-ql-ink-muted">{meta}</div> : null}
        </div>
        {primaryAction || secondaryActions ? (
          <div className="flex flex-wrap items-center gap-2">
            {Array.isArray(secondaryActions)
              ? secondaryActions.map((act, idx) => renderActionButton(act, 'secondary', `${act.label}-${idx}`))
              : secondaryActions}
            {renderActionButton(primaryAction, 'primary')}
          </div>
        ) : null}
      </div>
      {(steps && steps.length > 0) || (smartButtons && smartButtons.length > 0) ? (
        <div className="mt-4 flex flex-col gap-3 border-t border-ql-border pt-3.5">
          {steps && steps.length > 0 ? <StatusStepperRibbon steps={steps} /> : null}
          {smartButtons && smartButtons.length > 0 ? <SmartButtonBar items={smartButtons} /> : null}
        </div>
      ) : null}
    </header>
  );
}

/** 1-line summary bar expanding to reveal GL / statutory compliance details. */
export function CollapsibleStatutoryGlDrawer({
  title, summary, badge, defaultOpen = false, open: controlledOpen, onOpenChange, children, className = '',
}: {
  title: ReactNode; summary?: ReactNode; badge?: ReactNode; defaultOpen?: boolean;
  open?: boolean; onOpenChange?: (open: boolean) => void; children: ReactNode; className?: string;
}) {
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const panelId = useId();
  const isOpen = controlledOpen ?? uncontrolledOpen;
  const toggle = () => {
    const next = !isOpen;
    if (controlledOpen === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };
  return (
    <section className={`ql-card overflow-hidden rounded-ql-card ${className}`}>
      <button
        type="button" aria-expanded={isOpen} aria-controls={panelId} onClick={toggle}
        className="flex min-h-11 w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-ql-surface-muted/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ql-focus"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ChevronDown size={16} aria-hidden="true" className={`shrink-0 text-ql-ink-muted transition-transform duration-ql-fast ${isOpen ? 'rotate-180' : ''}`} />
          <span className="truncate text-[13.5px] font-semibold text-ql-ink">{title}</span>
          {badge}
        </span>
        {summary ? <span className="ql-num shrink-0 text-[12.5px] text-ql-ink-muted">{summary}</span> : null}
      </button>
      {isOpen ? <div id={panelId} className="border-t border-ql-border bg-ql-surface-muted/35 p-4">{children}</div> : <div id={panelId} hidden />}
    </section>
  );
}

/** Accessible right-anchored slide-over drawer with portal, Escape, scroll lock, and focus restoration. */
export function InlineSlideOverDrawer({
  open, onClose, title, subtitle, children, footer, widthClass = 'max-w-xl', closeLabel, className = '',
}: {
  open: boolean; onClose: () => void; title: string; subtitle?: ReactNode;
  children: ReactNode; footer?: ReactNode; widthClass?: string; closeLabel?: string; className?: string;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => (panelRef.current?.querySelector<HTMLElement>(FOCUSABLE) ?? panelRef.current)?.focus(), 0);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); return; }
      if (event.key !== 'Tab') return;
      const items = Array.from(panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
      if (items.length === 0) { event.preventDefault(); panelRef.current?.focus(); return; }
      if (event.shiftKey && document.activeElement === items[0]) { event.preventDefault(); items[items.length - 1].focus(); }
      else if (!event.shiftKey && document.activeElement === items[items.length - 1]) { event.preventDefault(); items[0].focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (previous?.isConnected) previous.focus();
    };
  }, [open, onClose]);

  if (!open || typeof document === 'undefined') return null;
  const resolvedCloseLabel = closeLabel ?? (document.documentElement.lang === 'bn-BD' ? 'প্যানেল বন্ধ করুন' : 'Close drawer');
  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end">
      <div className="absolute inset-0 bg-ql-ink/45 backdrop-blur-[2px] [.hc_&]:backdrop-blur-none" aria-hidden="true" onMouseDown={onClose} />
      <div
        ref={panelRef} role="dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={subtitle ? subtitleId : undefined} tabIndex={-1}
        className={`relative flex h-full w-full flex-col rounded-l-ql-modal border-l border-ql-border bg-ql-surface shadow-ql-popover outline-none ${widthClass} ${className}`}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-ql-border px-5 py-4">
          <div className="min-w-0">
            <h2 id={titleId} className="text-[18px] font-semibold tracking-[-0.02em] text-ql-ink">{title}</h2>
            {subtitle ? <p id={subtitleId} className="mt-1 text-[13px] leading-5 text-ql-ink-muted">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label={resolvedCloseLabel} className="grid h-11 w-11 shrink-0 place-items-center rounded-ql-control text-ql-ink-muted transition-colors hover:bg-ql-surface-muted hover:text-ql-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ql-focus">
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer ? <div className="sticky bottom-0 flex shrink-0 flex-wrap justify-end gap-2 border-t border-ql-border bg-ql-surface px-5 py-3.5">{footer}</div> : null}
      </div>
    </div>,
    document.body,
  );
}

/** Responsive 2-pane split: 320px/340px master rail on desktop, stacked cleanly on smaller screens. */
export function MasterDetailSplitLayout({
  master, detail, masterAriaLabel, className = '',
}: { master: ReactNode; detail: ReactNode; masterAriaLabel?: string; className?: string }) {
  return (
    <div className={`flex flex-col gap-4 lg:flex-row lg:items-start ${className}`}>
      <aside aria-label={masterAriaLabel} className="w-full shrink-0 lg:w-[320px] xl:w-[340px]">{master}</aside>
      <div className="min-w-0 flex-1">{detail}</div>
    </div>
  );
}
