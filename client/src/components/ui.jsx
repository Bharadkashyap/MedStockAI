import { Loader2, Inbox } from 'lucide-react';

const TONES = {
  gray: 'bg-ink-100 text-ink-700 ring-ink-200',
  blue: 'bg-info-50 text-info-700 ring-info-200',
  teal: 'bg-ice-50 text-teal-800 ring-ice-200',
  pink: 'bg-blossom-50 text-blossom-700 ring-blossom-200',
  green: 'bg-success-50 text-success-700 ring-success-200',
  amber: 'bg-warning-50 text-warning-700 ring-warning-200',
  red: 'bg-danger-50 text-danger-700 ring-danger-200',
  purple: 'bg-lavender-50 text-brand-700 ring-lavender-200',
};
export const Badge = ({ tone = 'gray', children, className = '' }) => (
  <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold leading-4 ring-1 ring-inset whitespace-nowrap ${TONES[tone]} ${className}`}>{children}</span>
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
export const Skeleton = ({ className = 'h-4 w-full' }) => <div className={`skeleton ${className}`} aria-hidden="true" />;
export const PageLoader = ({ text = 'Loading…' }) => (
  <div className="space-y-4 py-2" aria-busy="true" aria-label={text}>
    <div className="flex items-center justify-between">
      <div className="space-y-2"><Skeleton className="h-7 w-48" /><Skeleton className="h-4 w-72 max-w-[70vw]" /></div>
      <div className="hidden sm:flex gap-2"><Skeleton className="h-9 w-24 rounded-lg" /></div>
    </div>
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((i) => <div key={i} className="card p-4 space-y-2.5"><Skeleton className="h-3.5 w-24" /><Skeleton className="h-7 w-28" /><Skeleton className="h-3 w-36" /></div>)}
    </div>
    <div className="card p-5 space-y-3">
      <Skeleton className="h-4 w-40" />
      <Skeleton className="h-48 w-full rounded-lg" />
    </div>
  </div>
);

export const Panel = ({ title, action, children, className = '', bodyClassName = 'p-5' }) => (
  <div className={`card min-w-0 overflow-hidden ${className}`}>
    <div className="flex items-center justify-between gap-3 border-b border-ink-100 px-5 py-3.5">
      <h3 className="text-[15px] font-bold text-ink-900">{title}</h3>
      {action}
    </div>
    <div className={bodyClassName}>{children}</div>
  </div>
);

export const PageHeader = ({ title, subtitle, actions }) => (
  <div className="mb-5 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
    <div className="min-w-0 flex-1">
      <h1 className="text-xl sm:text-[22px] font-bold tracking-tight text-ink-900 truncate sm:overflow-visible sm:whitespace-normal">{title}</h1>
      {subtitle && <p className="mt-1 max-w-2xl text-[13px] leading-relaxed text-ink-500">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
  </div>
);

const STAT_TONES = {
  blue: 'bg-info-50 text-info-600 ring-info-200/80',
  teal: 'bg-ice-50 text-teal-700 ring-ice-200',
  pink: 'bg-blossom-50 text-blossom-600 ring-blossom-200',
  amber: 'bg-warning-50 text-warning-600 ring-warning-200/80',
  red: 'bg-danger-50 text-danger-600 ring-danger-200/80',
  green: 'bg-success-50 text-success-600 ring-success-200/80',
  purple: 'bg-lavender-50 text-brand-600 ring-lavender-200',
};
const STAT_ACCENTS = {
  blue: 'accent-strip-ice',
  teal: 'accent-strip-sky',
  pink: 'accent-strip-pink',
  amber: 'bg-gradient-to-r from-[#F9E3B6] to-[#F2C678]',
  red: 'accent-strip-pink',
  green: 'bg-gradient-to-r from-[#AEE1CE] to-[#D5F0E6]',
  purple: 'accent-strip-lavender',
};
export const StatCard = ({ icon: Icon, label, value, hint, tone = 'blue', onClick }) => (
  <div
    onClick={onClick}
    className={`card relative overflow-hidden p-4 transition duration-150 ${onClick ? 'cursor-pointer hover:border-lavender-200 hover:shadow-card-hover' : ''}`}
  >
    <span className={`pointer-events-none absolute inset-x-0 top-0 h-[2.5px] opacity-80 ${STAT_ACCENTS[tone] || STAT_ACCENTS.purple}`} aria-hidden="true" />
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-ink-500 truncate">{label}</p>
        <p className="mt-1.5 truncate text-[22px] leading-tight font-bold tracking-tight text-ink-900 tabular-nums">{value}</p>
        {hint && <p className="mt-1 text-[11.5px] text-ink-500 truncate">{hint}</p>}
      </div>
      {Icon && (
        <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${STAT_TONES[tone] || STAT_TONES.purple}`}>
          <Icon className="h-[18px] w-[18px]" />
        </div>
      )}
    </div>
  </div>
);

export const EmptyState = ({ icon: Icon = Inbox, title, text, action }) => (
  <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
    <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-lavender-50 text-brand-500 ring-1 ring-inset ring-lavender-200/70"><Icon className="h-5 w-5" /></div>
    <p className="text-sm font-semibold text-ink-800">{title}</p>
    {text && <p className="mt-1 max-w-sm text-[13px] text-ink-500">{text}</p>}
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
export { default as SearchableSelect } from './SearchableSelect';
export const Textarea = ({ label, error, className = '', ...p }) => (
  <Field label={label} error={error} className={className}><textarea rows={3} className={`input ${error ? 'input-error' : ''}`} {...p} /></Field>
);
export const Checkbox = ({ label, ...p }) => (
  <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-700"><input type="checkbox" className="h-4 w-4 rounded border-ink-300 text-brand-600 accent-brand-600" {...p} />{label}</label>
);

export const Tabs = ({ tabs, value, onChange }) => (
  <div className="inline-flex max-w-full overflow-x-auto no-scrollbar sm:flex-wrap gap-1 rounded-lg border border-ink-200 bg-ink-100/80 p-1">
    {tabs.map((t) => (
      <button key={t.value} onClick={() => onChange(t.value)} className={`shrink-0 rounded-md px-3 py-1.5 text-xs sm:text-[13px] font-semibold transition duration-150 ${value === t.value ? 'bg-grad-lavender-soft text-brand-800 shadow-sm ring-1 ring-lavender-200' : 'text-ink-500 hover:text-ink-900 hover:bg-white/60'}`}>
        {t.label}{t.count !== undefined && <span className={`ml-1.5 rounded-full px-1.5 py-0.5 text-[10.5px] tabular-nums ${value === t.value ? 'bg-white text-brand-700 ring-1 ring-lavender-200/70' : 'bg-ink-200/80 text-ink-600'}`}>{t.count}</span>}
      </button>
    ))}
  </div>
);

// Pass extra text for light-weight notes inside cards
export const Note = ({ tone = 'blue', children }) => {
  const c = {
    blue: 'bg-lavender-50/90 border-lavender-200 text-ink-800',
    amber: 'bg-warning-50/90 border-warning-200 text-warning-700',
    teal: 'bg-ice-50 border-ice-200 text-teal-900',
    pink: 'bg-blossom-50 border-blossom-200 text-blossom-800',
    red: 'bg-danger-50/90 border-danger-200 text-danger-700',
  }[tone] || 'bg-lavender-50/90 border-lavender-200 text-ink-800';
  return <div className={`rounded-lg border px-4 py-3 text-[13px] leading-relaxed ${c}`}>{children}</div>;
};
