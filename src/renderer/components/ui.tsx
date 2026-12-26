import { useEffect, useId, useRef } from 'react';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { AlertCircle, CheckCircle2, CircleAlert, Info, LoaderCircle, X } from 'lucide-react';
import type { Notice } from '../state/AppContext';
import { useApp } from '../state/AppContext';

export function Button({
  children, variant = 'secondary', size = 'regular', busy, className = '', disabled, type = 'button', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'play' | 'danger';
  size?: 'regular' | 'small' | 'icon';
  busy?: boolean;
}) {
  return <button {...props} type={type} disabled={disabled || busy} aria-busy={busy || undefined} className={'button button--' + variant + ' button--' + size + ' ' + className}>
    {busy && <LoaderCircle className="spin" aria-hidden="true" />}
    {children}
  </button>;
}

export function Modal({
  title, onClose, children, footer, drawer = false, closeDisabled = false,
}: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; drawer?: boolean; closeDisabled?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  const { notices, dismiss } = useApp();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={'modal ' + (drawer ? 'modal--drawer' : '')}
      aria-labelledby={label}
      onCancel={(event) => { event.preventDefault(); if (!closeDisabled) onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget && !closeDisabled) onClose(); }}
    >
      <div className="modal-inner">
        <header className="modal-header">
          <h2 id={label}>{title}</h2>
          <Button size="icon" variant="ghost" aria-label="Close dialog" onClick={onClose} disabled={closeDisabled}><X /></Button>
        </header>
        <div className="modal-content">{children}</div>
        {footer && <footer className="modal-footer">{footer}</footer>}
      </div>
      <div className="toast-stack">{notices.map((notice) => <Toast key={notice.id} notice={notice} dismiss={dismiss} />)}</div>
    </dialog>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="empty-state">
    {icon && <span className="empty-icon">{icon}</span>}
    <h3>{title}</h3>
    {children && <div>{children}</div>}
    {action}
  </div>;
}

export function ErrorBanner({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return <div className="error-banner" role="alert">
    <AlertCircle aria-hidden="true" size={17} /><div>{children}</div>{action}
  </div>;
}

export function ProgressBar({ value, label }: { value: number; label: string }) {
  const percent = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  return <div className="progress-track" role="progressbar" aria-label={label} aria-valuenow={Math.round(percent)} aria-valuemin={0} aria-valuemax={100}>
    <div className="progress-fill" style={{ width: percent + '%' }} />
  </div>;
}

export function StatusPill({ children, tone = 'neutral', dot = false }: { children: ReactNode; tone?: 'neutral' | 'amber' | 'mint' | 'error'; dot?: boolean }) {
  return <span className={'pill pill--' + tone}>{dot && <span className="pill-dot" />}{children}</span>;
}

export function Toast({ notice, dismiss }: { notice: Notice; dismiss: (id: number) => void }) {
  useEffect(() => {
    const timeout = window.setTimeout(() => dismiss(notice.id), notice.tone === 'error' ? 8500 : 4200);
    return () => window.clearTimeout(timeout);
  }, [notice, dismiss]);
  const Icon = { error: CircleAlert, success: CheckCircle2, info: Info }[notice.tone];
  return <div className={'toast toast--' + notice.tone} role={notice.tone === 'error' ? 'alert' : 'status'}>
    <Icon aria-hidden="true" size={19} /><span>{notice.message}</span>
    <Button size="icon" variant="ghost" onClick={() => dismiss(notice.id)} aria-label="Dismiss notification"><X /></Button>
  </div>;
}

export function PageHeading({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return <header className="page-heading">
    <div><h1>{title}</h1>{description && <p>{description}</p>}</div>
    {action}
  </header>;
}

export function Field({ label, children, hint, className = '' }: { label: string; children: ReactNode; hint?: string; className?: string }) {
  return <label className={'field ' + className}><span>{label}</span>{children}{hint && <small>{hint}</small>}</label>;
}
