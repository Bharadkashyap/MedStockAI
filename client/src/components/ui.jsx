import { Loader2, Inbox } from 'lucide-react';

const TONES = {
  gray: 'bg-ink-100 text-ink-700', blue: 'bg-brand-50 text-brand-700', teal: 'bg-teal-50 text-teal-700', green: 'bg-emerald-50 text-emerald-700',
  amber: 'bg-amber-50 text-amber-700', red: 'bg-red-50 text-red-700', purple: 'bg-violet-50 text-violet-700',
};
export const Badge = ({ tone = 'gray', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ${TONES[tone]} ${className}`}>{children}</span>
);

export const ExpiryBadge = ({ status, children }) => {
  const tone = { expired: 'red', critical: 'red', near: 'amber', ok: 'green' }[status] || 'gray';
  return <Badge tone={tone}>{children || { expired: 'Expired', critical: 'Critical', near: 'Near expiry', ok: 'Good' }[status]}</Badge>;
};
export const StockBadge = ({ status }) => {
  const m = { out: ['red', 'Out of stock'], low: ['amber', 'Low stock'], ok: ['green', 'In stock'] }[status] || ['gray', status];
  return <Badge tone={m[0]}>{m[1]}</Badge>;
};

export const Spinner = ({ className = '' }) => <Loader2 className={`animate-spin ${className || 'h-5 w-5 text-brand-600'}`} />;
export const PageLoader = ({ text = 'Loading…' }) => (
  <div className="flex items-center justify-center gap-3 py-24 text-ink-500"><Spinner /> <span className="text-sm">{text}</span></div>
);

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="mb-6 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
    <div className="min-w-0 flex-1">
      <h1 className="text-xl sm:text-2xl font-extrabold text-ink-900 truncate sm:overflow-visible sm:whitespace-normal">{title}</h1>
      {subtitle && <p className="mt-1 max-w-2xl text-xs sm:text-sm text-ink-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>
);

const STAT_TONES = { blue: 'bg-brand-50 text-brand-600', teal: 'bg-teal-50 text-teal-600', amber: 'bg-amber-50 text-amber-600', red: 'bg-red-50 text-red-600', green: 'bg-emerald-50 text-emerald-600', purple: 'bg-violet-50 text-violet-600' };
export const StatCard = ({ icon: Icon, label, value, hint, tone = 'blue', onClick }) => (
  <div onClick={onClick} className={`card p-3.5 sm:p-4 ${onClick ? 'cursor-pointer transition hover:border-brand-200 hover:shadow-pop' : ''}`}>
    <div className="flex items-start justify-between gap-2.5 sm:gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs sm:text-[13px] font-medium text-ink-500 truncate">{label}</p>
        <p className="mt-1 truncate text-xl sm:text-2xl font-extrabold text-ink-900">{value}</p>
        {hint && <p className="mt-0.5 text-[11px] sm:text-xs text-ink-500 truncate">{hint}</p>}
      </div>
      {Icon && <div className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-lg ${STAT_TONES[tone]}`}><Icon className="h-4 w-4 sm:h-5 sm:w-5" /></div>}
    </div>
  </div>
);

export const EmptyState = ({ icon: Icon = Inbox, title, text, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
    <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-ink-100 text-ink-400"><Icon className="h-6 w-6" /></div>
    <p className="font-bold text-ink-800">{title}</p>
    {text && <p className="mt-1 max-w-sm text-sm text-ink-500">{text}</p>}
    {action && <div className="mt-4">{action}</div>}
  </div>
);

export const Field = ({ label, error, hint, children, className = '' }) => (
  <div className={className}>
    {label && <label className="label">{label}</label>}
    {children}
    {hint && !error && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
    {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
  </div>
);
export const Input = ({ label, error, hint, className = '', ...p }) => (
  <Field label={label} error={error} hint={hint} className={className}><input className={`input ${error ? 'input-error' : ''}`} {...p} /></Field>
);
export const Select = ({ label, error, hint, className = '', children, ...p }) => (
  <Field label={label} error={error} hint={hint} className={className}><select className={`input ${error ? 'input-error' : ''}`} {...p}>{children}</select></Field>
);
export const Textarea = ({ label, error, className = '', ...p }) => (
  <Field label={label} error={error} className={className}><textarea rows={3} className={`input ${error ? 'input-error' : ''}`} {...p} /></Field>
);
export const Checkbox = ({ label, ...p }) => (
  <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700"><input type="checkbox" className="h-4 w-4 rounded border-ink-300 text-brand-600" {...p} />{label}</label>
);

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="flex overflow-x-auto no-scrollbar sm:flex-wrap gap-1 rounded-lg bg-ink-100 p-1">
    {tabs.map((t) => (
      <button key={t.value} onClick={() => onChange(t.value)} className={`shrink-0 rounded-md px-3 py-1.5 text-xs sm:text-sm font-semibold transition ${value === t.value ? 'bg-white text-brand-700 shadow-sm' : 'text-ink-500 hover:text-ink-800'}`}>
        {t.label}{t.count !== undefined && <span className={`ml-1.5 rounded-full px-1.5 text-xs ${value === t.value ? 'bg-brand-50 text-brand-700' : 'bg-ink-200 text-ink-600'}`}>{t.count}</span>}
      </button>
    ))}
  </div>
);

// Pass extra text for light-weight notes inside cards
export const Note = ({ tone = 'blue', children }) => {
  const c = { blue: 'bg-brand-50 border-brand-100 text-brand-800', amber: 'bg-amber-50 border-amber-200 text-amber-800', teal: 'bg-teal-50 border-teal-100 text-teal-800', red: 'bg-red-50 border-red-100 text-red-800' }[tone];
  return <div className={`rounded-lg border px-4 py-3 text-sm ${c}`}>{children}</div>;
};
