import { useState } from 'react';
import { CalendarClock, ShieldAlert, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { RemoveStockModal } from './Inventory';
import { Badge, ExpiryBadge, Note, PageHeader, StatCard, Tabs } from '../../components/ui';
import { expiryText, fmtDate, money } from '../../utils/format';

export default function Expiry() {
  const { can, isAdmin } = useAuth();
  const nav = useNavigate();
  const { data, loading, reload } = useFetch('/stock/expiry');
  const [tab, setTab] = useState('all');
  const [target, setTarget] = useState(null);
  const s = data?.summary;
  const rows = (data?.rows || []).filter((r) => tab === 'all' || r.status === tab);

  const columns = [
    { key: 'med', header: 'Medicine', accessor: (b) => `${b.medicine?.name} ${b.medicine?.strength || ''}`, cell: (b) => <span className="font-semibold">{b.medicine?.name} <span className="font-normal text-ink-500">{b.medicine?.strength}</span></span> },
    { key: 'batchNumber', header: 'Batch', cell: (b) => <span className="font-mono text-[13px]">{b.batchNumber}</span> },
    { key: 'expiryDate', header: 'Expiry date', accessor: (b) => b.expiryDate, cell: (b) => fmtDate(b.expiryDate) },
    { key: 'daysLeft', header: 'Time left', accessor: (b) => b.daysLeft, cell: (b) => <ExpiryBadge status={b.status}>{expiryText(b.daysLeft, b.status)}</ExpiryBadge> },
    { key: 'quantity', header: 'Total Qty', align: 'right', cell: (b) => <span className="font-medium text-ink-700">{b.quantity}</span> },
    {
      key: 'availableQuantity',
      header: 'Available',
      align: 'right',
      cell: (b) => {
        const avail = b.availableQuantity ?? Math.max(0, b.quantity - (b.reservedQuantity || 0));
        return <span className={`font-bold ${avail > 0 ? 'text-emerald-700' : 'text-rose-600'}`}>{avail}</span>;
      },
    },
    { key: 'valueAtRisk', header: 'Cost value', align: 'right', accessor: (b) => b.valueAtRisk, cell: (b) => money(b.valueAtRisk) },
    { key: 'supplier', header: 'Supplier', accessor: (b) => b.supplier?.name || '-' },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (b) => can('stockOut') && (
      <button className={`btn btn-sm ${b.status === 'expired' ? 'btn-danger' : 'btn-outline'}`} onClick={() => setTarget(b)}><Trash2 className="h-4 w-4" />{b.status === 'expired' ? 'Write off' : 'Remove'}</button>) },
  ];

  return (
    <>
      <PageHeader title="Expiry tracking" subtitle={`Batches that are expired or will expire within ${data?.settings.nearExpiryDays ?? 90} days. Expired batches are blocked from sale automatically.`}
        actions={isAdmin && <button className="btn btn-outline" onClick={() => nav('/profile')}>Change alert period</button>} />
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <StatCard icon={ShieldAlert} tone="red" label="Expired" value={`${s?.expired.units ?? 0} units`} hint={`${s?.expired.batches ?? 0} batch(es) · ${money(s?.expired.value)} at cost`} />
        <StatCard icon={CalendarClock} tone="red" label={`Critical (≤ ${data?.settings.criticalExpiryDays ?? 30} days)`} value={`${s?.critical.units ?? 0} units`} hint={`${s?.critical.batches ?? 0} batch(es) · ${money(s?.critical.value)}`} />
        <StatCard icon={CalendarClock} tone="amber" label={`Near expiry (≤ ${data?.settings.nearExpiryDays ?? 90} days)`} value={`${s?.near.units ?? 0} units`} hint={`${s?.near.batches ?? 0} batch(es) · ${money(s?.near.value)}`} />
      </div>
      {s?.expired.batches > 0 && <div className="mb-5"><Note tone="red"><b>{s.expired.units} expired unit(s)</b> are still on your shelves. They cannot be billed. Write them off or return them to the supplier.</Note></div>}
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'all', label: 'All', count: data?.rows.length }, { value: 'expired', label: 'Expired', count: s?.expired.batches }, { value: 'critical', label: 'Critical', count: s?.critical.batches }, { value: 'near', label: 'Near expiry', count: s?.near.batches }]} /></div>
      <DataTable columns={columns} rows={rows} loading={loading} exportName="expiry-report" initialSort={{ key: 'daysLeft', dir: 'asc' }} emptyTitle="Nothing to show" emptyText="No batches in this expiry group. Nice work." />
      <RemoveStockModal batch={target ? { ...target, quantity: target.quantity } : null} defaultReason="expired" onClose={() => setTarget(null)} onDone={reload} />
    </>
  );
}
