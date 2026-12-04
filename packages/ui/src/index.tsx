import type { UserRole } from '@wfm/shared-types';
import React from 'react';

export const ROLE_LABELS: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Admin',
  team_lead: 'Team Lead',
  employee: 'Employee',
};

const ROLE_COLORS: Record<UserRole, { bg: string; text: string; border: string }> = {
  super_admin: { bg: '#ede9fe', text: '#5b21b6', border: '#c4b5fd' },
  admin: { bg: '#dbeafe', text: '#1e40af', border: '#93c5fd' },
  team_lead: { bg: '#d1fae5', text: '#065f46', border: '#6ee7b7' },
  employee: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1' },
};

export function RoleBadge({ role }: { role: UserRole }) {
  const palette = ROLE_COLORS[role];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        padding: '2px 10px',
        borderRadius: '9999px',
        fontSize: '12px',
        fontWeight: 600,
        backgroundColor: palette.bg,
        color: palette.text,
        border: `1px solid ${palette.border}`,
      }}
    >
      {ROLE_LABELS[role]}
    </span>
  );
}

export type StatusTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info';

const TONE_COLORS: Record<StatusTone, { bg: string; text: string; border: string; dot: string }> = {
  neutral: { bg: '#f1f5f9', text: '#334155', border: '#cbd5e1', dot: '#64748b' },
  success: { bg: '#dcfce7', text: '#166534', border: '#86efac', dot: '#16a34a' },
  warning: { bg: '#fef3c7', text: '#92400e', border: '#fcd34d', dot: '#d97706' },
  danger: { bg: '#fee2e2', text: '#991b1b', border: '#fca5a5', dot: '#dc2626' },
  info: { bg: '#dbeafe', text: '#1e40af', border: '#93c5fd', dot: '#2563eb' },
};

export function StatusPill({ label, tone = 'neutral' }: { label: string; tone?: StatusTone }) {
  const palette = TONE_COLORS[tone];
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '6px',
        padding: '3px 10px',
        borderRadius: '9999px',
        fontSize: '12px',
        fontWeight: 600,
        backgroundColor: palette.bg,
        color: palette.text,
        border: `1px solid ${palette.border}`,
      }}
    >
      <span
        aria-hidden="true"
        style={{
          width: '7px',
          height: '7px',
          borderRadius: '9999px',
          backgroundColor: palette.dot,
        }}
      />
      {label}
    </span>
  );
}

export function Card({
  title,
  subtitle,
  children,
  style,
}: {
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  style?: React.CSSProperties;
}) {
  return (
    <section
      style={{
        backgroundColor: '#ffffff',
        border: '1px solid #e2e8f0',
        borderRadius: '10px',
        padding: '20px',
        boxShadow: '0 1px 2px rgba(15, 23, 42, 0.04)',
        ...style,
      }}
    >
      {(title || subtitle) && (
        <header style={{ marginBottom: '14px' }}>
          {title && (
            <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#0f172a' }}>
              {title}
            </h2>
          )}
          {subtitle && (
            <p style={{ margin: '4px 0 0', fontSize: '13px', color: '#475569' }}>{subtitle}</p>
          )}
        </header>
      )}
      {children}
    </section>
  );
}

export function Alert({
  tone = 'info',
  title,
  children,
}: {
  tone?: StatusTone;
  title?: string;
  children: React.ReactNode;
}) {
  const palette = TONE_COLORS[tone];
  return (
    <div
      role="alert"
      style={{
        padding: '12px 14px',
        borderRadius: '8px',
        backgroundColor: palette.bg,
        border: `1px solid ${palette.border}`,
        color: palette.text,
        fontSize: '13px',
        lineHeight: 1.45,
      }}
    >
      {title && <div style={{ fontWeight: 700, marginBottom: '4px' }}>{title}</div>}
      <div>{children}</div>
    </div>
  );
}

export function Button({
  variant = 'primary',
  children,
  style,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
}) {
  const colors =
    variant === 'primary'
      ? { bg: '#1d4ed8', color: '#ffffff', border: '#1d4ed8' }
      : variant === 'danger'
        ? { bg: '#dc2626', color: '#ffffff', border: '#dc2626' }
        : { bg: '#ffffff', color: '#0f172a', border: '#cbd5e1' };

  return (
    <button
      {...rest}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '6px',
        padding: '8px 14px',
        borderRadius: '7px',
        fontSize: '13px',
        fontWeight: 600,
        cursor: rest.disabled ? 'not-allowed' : 'pointer',
        opacity: rest.disabled ? 0.6 : 1,
        backgroundColor: colors.bg,
        color: colors.color,
        border: `1px solid ${colors.border}`,
        ...style,
      }}
    >
      {children}
    </button>
  );
}

export function TextField({
  label,
  id,
  error,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  id: string;
  error?: string | undefined;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '5px' }}>
      <label htmlFor={id} style={{ fontSize: '13px', fontWeight: 600, color: '#1e293b' }}>
        {label}
      </label>
      <input
        id={id}
        {...rest}
        style={{
          padding: '8px 11px',
          borderRadius: '7px',
          border: `1px solid ${error ? '#dc2626' : '#cbd5e1'}`,
          fontSize: '13px',
          color: '#0f172a',
          backgroundColor: '#ffffff',
        }}
      />
      {error && <span style={{ fontSize: '12px', color: '#dc2626' }}>{error}</span>}
    </div>
  );
}
