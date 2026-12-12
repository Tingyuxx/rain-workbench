import type { ReactNode } from 'react';

interface CardProps {
  title?: string;
  extra?: ReactNode;
  className?: string;
  testId?: string;
  children: ReactNode;
}

export function Card({ title, extra, className, testId, children }: CardProps) {
  return (
    <section
      className={`card${className ? ` ${className}` : ''}`}
      data-testid={testId}
    >
      {(title || extra) && (
        <div className="card-header">
          {title ? <h2>{title}</h2> : <span />}
          {extra ? <div className="card-extra">{extra}</div> : null}
        </div>
      )}
      {children}
    </section>
  );
}

interface PageHeaderProps {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
}

export function PageHeader({ title, subtitle, actions }: PageHeaderProps) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}

export function Switch({ checked, onChange, label }: SwitchProps) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        aria-label={label}
      />
      <span className="switch-track">
        <span className="switch-thumb" />
      </span>
    </label>
  );
}

interface TextFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: 'text' | 'password';
  disabled?: boolean;
  hint?: string;
  testId?: string;
  onBlur?: () => void;
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  disabled,
  hint,
  testId,
  onBlur,
}: TextFieldProps) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input
        className="field-input"
        type={type}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        data-testid={testId}
        autoComplete="off"
        spellCheck={false}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
      />
      {hint && <small className="field-hint">{hint}</small>}
    </label>
  );
}

type PillTone = 'neutral' | 'accent' | 'success' | 'warning' | 'danger';

interface StatusPillProps {
  tone?: PillTone;
  children: ReactNode;
}

export function StatusPill({ tone = 'neutral', children }: StatusPillProps) {
  return <span className={`pill pill-${tone}`}>{children}</span>;
}

interface EmptyStateProps {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: EmptyStateProps) {
  return (
    <div className="empty-state">
      {icon && <div className="empty-icon">{icon}</div>}
      <strong>{title}</strong>
      {description && <p>{description}</p>}
      {action}
    </div>
  );
}
