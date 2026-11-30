import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Badge, Input, Note, PageHeader, Select, Spinner, Textarea } from '../components/ui';
import { fmtDate, fmtDateTime, money } from '../utils/format';

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const EMPTY = { batchId: '', quantity: '', reason: 'damaged', note: '' };

export default function Disposals() {
  const { isPharmacist } = useAuth();
  const { data, loading, reload } = useFetch('/disposals');
  const batches = useFetch('/stock/batches', {}, isPharmacist);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const batch = (batches.data || []).find((b) => b._id === f.batchId);

  const submit = async () => {
    const er = {};
    if (!f.batchId) er.batchId = 'Choose a batch';
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) er.quantity = 'Enter a whole number above 0';
    else if (batch && q > batch.quantity) er.quantity = `Only ${batch.quantity} in this batch`;
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try { await api.post('/disposals', { ...f, quantity: q }); toast.success('Reported. Waiting for the Hospital Admin.'); setOpen(false); setF(EMPTY); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const tone = { pending: 'amber', approved: 'green', rejected: 'red' };
  const columns = [
    { key: 'item', header: 'Item', accessor: (d) => (d.kind === 'medicine' ? d.medicineName : d.unitNumber), cell: (d) => d.kind === 'medicine'
      ? <div><p className="font-semibold">{d.medicineName}</p><p className="text-xs text-ink-500">Batch {d.batchNumber} · {d.quantity} unit(s) · {money(d.valueAtCost)}</p></div>
      : <div><p className="font-semibold">Unit {d.unitNumber}</p><p className="text-xs text-ink-500">{d.bloodGroup} {d.component}</p></div> },
    { key: 'reason', header: 'Reason', cell: (d) => <div><Badge tone="amber">{label(d.reason)}</Badge>{d.note && <p className="mt-1 text-xs text-ink-500">{d.note}</p>}</div> },
    { key: 'createdAt', header: 'Reported', accessor: (d) => d.createdAt, cell: (d) => fmtDateTime(d.createdAt) },
    { key: 'status', header: 'Status', cell: (d) => <Badge tone={tone[d.status]}>{label(d.status)}</Badge> },
    { key: 'decision', header: 'Decision', sortable: false, accessor: (d) => d.decidedBy?.name || '', cell: (d) => (d.decidedBy ? <div className="text-xs"><p className="font-semibold">{d.decidedBy.name}</p>{d.decisionNote && <p className="text-ink-500">{d.decisionNote}</p>}</div> : <span className="text-xs text-ink-400">Awaiting</span>) },
  ];

  return (
    <>
      <PageHeader title={isPharmacist ? 'Report damaged / expired stock' : 'Quarantine & disposal'}
        subtitle="You report the problem; the Hospital Admin must approve before any stock is removed."
        actions={isPharmacist && <button className="btn btn-primary" onClick={() => { setOpen(true); setErrors({}); setF(EMPTY); }}><Plus className="h-4 w-4" /> Report stock</button>} />
      <div className="mb-4">
        {isPharmacist
          ? <Note tone="amber">Reported stock stays in your inventory (and is still counted) until the Hospital Admin approves the disposal. Expired batches are already blocked from sale.</Note>
          : <Note tone="teal">Blood units are sent to quarantine from <Link to="/blood" className="font-semibold underline">Blood Inventory</Link>. Quarantined units cannot be issued; the Hospital Admin finalises disposal here.</Note>}
      </div>
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="disposal-reports" emptyTitle="No reports yet" emptyText="Reports you submit will be listed here with the admin's decision." />
      <Modal open={open} onClose={() => setOpen(false)} size="md" title="Report stock for disposal"
        footer={<><button className="btn btn-outline" onClick={() => setOpen(false)}>Cancel</button><button className="btn btn-primary" onClick={submit} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Send for approval</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Select className="sm:col-span-2" label="Batch *" value={f.batchId} error={errors.batchId} onChange={(e) => setF({ ...f, batchId: e.target.value })}>
            <option value="">Select a batch…</option>
            {(batches.data || []).map((b) => <option key={b._id} value={b._id}>{b.medicine?.name} {b.medicine?.strength || ''} · {b.batchNumber} · {b.quantity} left · exp {fmtDate(b.expiryDate)}</option>)}
          </Select>
          <Input label="Quantity *" type="number" min="1" value={f.quantity} error={errors.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} hint={batch ? `${batch.quantity} unit(s) in this batch` : undefined} />
          <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}><option value="damaged">Damaged</option><option value="expired">Expired</option><option value="other">Other</option></Select>
          <Textarea className="sm:col-span-2" label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        </div>
      </Modal>
    </>
  );
}
