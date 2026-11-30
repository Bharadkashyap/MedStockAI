import { useMemo, useState } from 'react';
import { MinusCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Badge, ExpiryBadge, Input, PageHeader, Select, Spinner, Textarea } from '../components/ui';
import { expiryText, fmtDate, money } from '../utils/format';

export const OUT_REASONS = [['damage', 'Damaged / broken'], ['expired', 'Expired - write off'], ['supplier_return', 'Returned to supplier'], ['adjustment', 'Stock count correction']];

export function RemoveStockModal({ batch, onClose, onDone, defaultReason = 'damage' }) {
  const [f, setF] = useState({ quantity: '', reason: defaultReason, note: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!batch) return null;
  const submit = async () => {
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) return setErr('Enter a whole number of at least 1');
    if (q > batch.quantity) return setErr(`This batch only has ${batch.quantity}`);
    setBusy(true);
    try { const r = await api.post('/stock/out', { batchId: batch._id, quantity: q, reason: f.reason, note: f.note }); toast.success(r.data.message); onDone(); onClose(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title="Remove stock from batch" subtitle={`${batch.medicine?.name} · batch ${batch.batchNumber} · ${batch.quantity} in stock`}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-danger" onClick={submit} disabled={busy}>{busy && <Spinner className="h-4 w-4 text-white" />}Remove stock</button></>}>
      <div className="space-y-4">
        <Input label="Quantity *" type="number" min="1" max={batch.quantity} value={f.quantity} error={err} onChange={(e) => { setErr(''); setF({ ...f, quantity: e.target.value }); }} />
        <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{OUT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Textarea label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Modal>
  );
}

export default function Inventory() {
  const { can } = useAuth();
  const [status, setStatus] = useState('');
  const { data, loading, reload } = useFetch('/stock/batches', { status });
  const [target, setTarget] = useState(null);

  // The earliest-expiring sellable batch of each medicine is the "sell first" batch
  const firstIds = useMemo(() => {
    const seen = new Set(); const ids = new Set();
    (data || []).filter((b) => b.status !== 'expired' && b.quantity > 0).forEach((b) => { const k = b.medicine?._id; if (!seen.has(k)) { seen.add(k); ids.add(b._id); } });
    return ids;
  }, [data]);

  const columns = [
    { key: 'med', header: 'Medicine', accessor: (b) => `${b.medicine?.name} ${b.medicine?.strength || ''}`, cell: (b) => <div><p className="font-semibold">{b.medicine?.name} <span className="font-normal text-ink-500">{b.medicine?.strength}</span></p><p className="text-xs text-ink-500">{b.medicine?.dosageForm}</p></div> },
    { key: 'batchNumber', header: 'Batch', cell: (b) => <span className="font-mono text-[13px] font-semibold">{b.batchNumber}</span> },
    { key: 'expiryDate', header: 'Expiry', accessor: (b) => b.expiryDate, cell: (b) => <div>{fmtDate(b.expiryDate)}<p className="text-xs text-ink-500">{expiryText(b.daysLeft, b.status)}</p></div> },
    { key: 'quantity', header: 'Qty', align: 'right', cell: (b) => <span className="font-bold">{b.quantity}</span> },
    { key: 'purchasePrice', header: 'Cost', align: 'right', accessor: (b) => b.purchasePrice, cell: (b) => money(b.purchasePrice) },
    { key: 'mrp', header: 'MRP', align: 'right', cell: (b) => money(b.mrp) },
    { key: 'supplier', header: 'Supplier', accessor: (b) => b.supplier?.name || '-' },
    { key: 'status', header: 'Status', accessor: (b) => b.status, cell: (b) => <div className="flex flex-wrap gap-1">{firstIds.has(b._id) && <Badge tone="teal">Sell first</Badge>}<ExpiryBadge status={b.status} /></div> },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (b) => can('stockOut') && <button className="btn btn-ghost btn-sm" title="Remove stock" onClick={() => setTarget(b)}><MinusCircle className="h-4 w-4" /></button> },
  ];

  return (
    <>
      <PageHeader title="Batch inventory" subtitle="Every batch with its own expiry date, cost and quantity. Medicines are sold from the batch marked “Sell first” (FEFO)." />
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="batches" searchPlaceholder="Search medicine or batch number…" initialSort={{ key: 'expiryDate', dir: 'asc' }}
        emptyTitle="No batches found" emptyText="Add stock from the Stock In page to create batches."
        toolbar={<select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by expiry status"><option value="">All batches with stock</option><option value="ok">Good</option><option value="near">Near expiry</option><option value="critical">Critical</option><option value="expired">Expired</option><option value="empty">Sold out</option></select>} />
      <RemoveStockModal batch={target} onClose={() => setTarget(null)} onDone={reload} />
    </>
  );
}
