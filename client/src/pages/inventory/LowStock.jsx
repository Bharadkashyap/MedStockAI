import { useNavigate } from 'react-router-dom';
import { ClipboardPlus } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { Badge, PageHeader, StockBadge } from '../../components/ui';

export default function LowStock() {
  const { isAdmin } = useAuth();
  const nav = useNavigate();
  const { data, loading } = useFetch('/stock/low');
  const rows = data || [];

  const columns = [
    { key: 'name', header: 'Medicine', accessor: (m) => `${m.name} ${m.strength || ''}`, cell: (m) => <div><p className="font-semibold">{m.name} <span className="font-normal text-ink-500">{m.strength}</span></p><p className="text-xs text-ink-500">{m.category?.name}</p></div> },
    { key: 'status', header: 'Status', cell: (m) => <StockBadge status={m.status} /> },
    { key: 'sellable', header: 'Sellable', align: 'right', cell: (m) => <b className={m.status === 'out' ? 'text-red-600' : 'text-amber-600'}>{m.sellable}</b> },
    { key: 'reorderLevel', header: 'Reorder level', align: 'right' },
    { key: 'expiredStock', header: 'Expired on shelf', align: 'right', cell: (m) => (m.expiredStock ? <Badge tone="red">{m.expiredStock}</Badge> : '-') },
    { key: 'suggestedQty', header: 'Quick suggestion', align: 'right', accessor: (m) => m.suggestedQty, cell: (m) => `${m.suggestedQty} ${m.unit}(s)` },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (m) => isAdmin && (
      <button className="btn btn-outline btn-sm" onClick={() => nav('/purchase-orders', { state: { prefill: [{ medicine: m._id, quantity: m.suggestedQty }] } })}><ClipboardPlus className="h-4 w-4" /> Create order</button>) },
  ];

  return (
    <>
      <PageHeader title="Low stock alerts" subtitle="Medicines whose sellable (non-expired) stock is at or below the reorder level. The quick suggestion tops stock up to twice the reorder level; see AI Insights for demand-based quantities." />
      <DataTable columns={columns} rows={rows} loading={loading} exportName="low-stock" emptyTitle="Everything is above its reorder level" emptyText="Low-stock medicines will appear here automatically." initialSort={{ key: 'sellable', dir: 'asc' }} />
    </>
  );
}
