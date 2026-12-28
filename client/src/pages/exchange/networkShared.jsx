// Small helpers shared by the Network page (kept local so shared files stay untouched)
export { BLOOD_COMPONENTS, BLOOD_GROUPS, fmtDate, num } from '../../utils/format';
export const PageHeaderLite = ({ title, subtitle }) => (
  <div className="mb-6">
    <h1 className="text-2xl font-extrabold text-ink-900">{title}</h1>
    {subtitle && <p className="mt-1 max-w-2xl text-sm text-ink-500">{subtitle}</p>}
  </div>
);
