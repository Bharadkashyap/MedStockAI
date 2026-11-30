import { useEffect, useState } from 'react';
import { MinusCircle, PackagePlus } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import { Badge, Input, Note, PageHeader, Select, Spinner, Tabs, Textarea } from '../components/ui';
import { OUT_REASONS } from './Inventory';
import { expiryText, fmtDate, fmtDateTime, MOVEMENT_LABELS, toInputDate } from '../utils/format';

const EMPTY_IN = { medicineId: '', batchNumber: '', expiryDate: '', manufactureDate: '', quantity: '', purchasePrice: '', mrp: '', supplierId: '', note: '' };

function StockIn({ meds, suppliers, onDone }) {
  const [f, setF] = useState(EMPTY_IN);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const med = meds.find((m) => m._id === f.medicineId);
  const set = (k) => (e) => { setErrors({ ...errors, [k]: undefined }); setF({ ...f, [k]: e.target.value }); };
  const today = toInputDate(new Date());

  useEffect(() => { if (med && !f.mrp) setF((x) => ({ ...x, mrp: med.mrp })); }, [f.medicineId]); // eslint-disable-line

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!f.medicineId) er.medicineId = 'Choose a medicine';
    if (!f.batchNumber.trim()) er.batchNumber = 'Batch number is required';
    if (!f.expiryDate) er.expiryDate = 'Expiry date is required';
    else if (f.expiryDate <= today) er.expiryDate = 'Expiry date must be in the future';
    if (f.manufactureDate && f.expiryDate && f.manufactureDate >= f.expiryDate) er.manufactureDate = 'Must be before expiry date';
    if (!Number.isInteger(Number(f.quantity)) || Number(f.quantity) < 1) er.quantity = 'Enter a whole number, 1 or more';
    if (f.purchasePrice === '' || Number(f.purchasePrice) < 0) er.purchasePrice = 'Enter the purchase price';
    if (f.mrp !== '' && Number(f.mrp) < Number(f.purchasePrice)) er.mrp = 'MRP should not be less than purchase price';
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/stock/in', { ...f, quantity: Number(f.quantity), purchasePrice: Number(f.purchasePrice), mrp: Number(f.mrp) || undefined, supplierId: f.supplierId || undefined });
      toast.success(r.data.message);
      setF(EMPTY_IN);
      onDone();
    } catch (e2) { toast.error(errMsg(e2)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card p-6" noValidate>
      <h3 className="mb-1 font-bold text-ink-800">Receive stock</h3>
      <p className="mb-5 text-sm text-ink-500">Use this for deliveries that did not come through a purchase order. If the batch number already exists with the same expiry date, the quantity is added to it.</p>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Select className="lg:col-span-2" label="Medicine *" value={f.medicineId} error={errors.medicineId} onChange={(e) => { setErrors({ ...errors, medicineId: undefined }); setF({ ...f, medicineId: e.target.value, mrp: '' }); }}>
          <option value="">Select medicine…</option>{meds.map((m) => <option key={m._id} value={m._id}>{m.name} {m.strength} - {m.manufacturer || m.dosageForm}</option>)}
        </Select>
        <Input label="Batch number *" value={f.batchNumber} error={errors.batchNumber} onChange={set('batchNumber')} placeholder="e.g. PCM-C310" />
        <Input label="Expiry date *" type="date" min={today} value={f.expiryDate} error={errors.expiryDate} onChange={set('expiryDate')} />
        <Input label="Manufacture date" type="date" max={today} value={f.manufactureDate} error={errors.manufactureDate} onChange={set('manufactureDate')} />
        <Input label={`Quantity (${med?.unit || 'units'}) *`} type="number" min="1" value={f.quantity} error={errors.quantity} onChange={set('quantity')} />
        <Input label="Purchase price per unit (₹) *" type="number" min="0" step="0.01" value={f.purchasePrice} error={errors.purchasePrice} onChange={set('purchasePrice')} />
        <Input label="MRP per unit (₹)" type="number" min="0" step="0.01" value={f.mrp} error={errors.mrp} onChange={set('mrp')} hint="Defaults to the medicine MRP" />
        <Select label="Supplier" value={f.supplierId} onChange={set('supplierId')}><option value="">Not specified</option>{suppliers.map((s) => <option key={s._id} value={s._id}>{s.name}</option>)}</Select>
        <Textarea className="sm:col-span-2 lg:col-span-3" label="Note" value={f.note} onChange={set('note')} />
      </div>
      <div className="mt-5 flex justify-end"><button className="btn btn-primary" disabled={busy}>{busy ? <Spinner className="h-4 w-4 text-white" /> : <PackagePlus className="h-4 w-4" />} Add to stock</button></div>
    </form>
  );
}

function StockOut({ meds, onDone }) {
  const [medId, setMedId] = useState('');
  const [batches, setBatches] = useState([]);
  const [f, setF] = useState({ batchId: '', quantity: '', reason: 'damage', note: '' });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);

  const loadBatches = async (id) => {
    setMedId(id); setF((x) => ({ ...x, batchId: '' }));
    if (!id) return setBatches([]);
    try { setBatches((await api.get('/stock/batches', { params: { medicine: id } })).data.data); } catch (e) { toast.error(errMsg(e)); }
  };
  const batch = batches.find((b) => b._id === f.batchId);

  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!medId) er.medId = 'Choose a medicine';
    if (!f.batchId) er.batchId = 'Choose a batch';
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) er.quantity = 'Enter a whole number, 1 or more';
    else if (batch && q > batch.quantity) er.quantity = `Only ${batch.quantity} available in this batch`;
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    try {
      const r = await api.post('/stock/out', { batchId: f.batchId, quantity: q, reason: f.reason, note: f.note });
      toast.success(r.data.message);
      setF({ batchId: '', quantity: '', reason: 'damage', note: '' });
      await loadBatches(medId);
      onDone();
    } catch (e2) { toast.error(errMsg(e2)); } finally { setBusy(false); }
  };

  return (
    <form onSubmit={submit} className="card p-6" noValidate>
      <h3 className="mb-1 font-bold text-ink-800">Remove stock</h3>
      <p className="mb-5 text-sm text-ink-500">For damaged, expired or returned stock and count corrections. Sales are recorded through billing, not here.</p>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Medicine *" value={medId} error={errors.medId} onChange={(e) => loadBatches(e.target.value)}><option value="">Select medicine…</option>{meds.map((m) => <option key={m._id} value={m._id}>{m.name} {m.strength}</option>)}</Select>
        <Select label="Batch *" value={f.batchId} error={errors.batchId} onChange={(e) => setF({ ...f, batchId: e.target.value })} disabled={!medId}>
          <option value="">{medId ? (batches.length ? 'Select batch…' : 'No batches with stock') : 'Choose a medicine first'}</option>
          {batches.map((b) => <option key={b._id} value={b._id}>{b.batchNumber} · {b.quantity} units · {expiryText(b.daysLeft, b.status)}</option>)}
        </Select>
        <Input label="Quantity *" type="number" min="1" value={f.quantity} error={errors.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} hint={batch ? `Available: ${batch.quantity} (expires ${fmtDate(batch.expiryDate)})` : undefined} />
        <Select label="Reason *" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })}>{OUT_REASONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Textarea className="sm:col-span-2" label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
      <div className="mt-5 flex justify-end"><button className="btn btn-danger" disabled={busy}>{busy ? <Spinner className="h-4 w-4 text-white" /> : <MinusCircle className="h-4 w-4" />} Remove from stock</button></div>
    </form>
  );
}

export default function StockOperations() {
  const { can } = useAuth();
  const allowed = [can('stockIn') && { value: 'in', label: 'Stock in' }, can('stockOut') && { value: 'out', label: 'Stock out / adjust' }].filter(Boolean);
  const [tab, setTab] = useState(allowed[0]?.value);
  const meds = useFetch('/medicines');
  const suppliers = useFetch('/suppliers');
  const moves = useFetch('/stock/movements', { limit: 100 });

  if (!allowed.length) return <Note tone="amber">Your account has no stock permissions. Ask the pharmacy owner to enable them.</Note>;
  const reload = () => { meds.reload(); moves.reload(); };
  const columns = [
    { key: 'createdAt', header: 'When', accessor: (m) => m.createdAt, cell: (m) => fmtDateTime(m.createdAt) },
    { key: 'med', header: 'Medicine', accessor: (m) => m.medicine?.name },
    { key: 'batchNumber', header: 'Batch' },
    { key: 'type', header: 'Type', accessor: (m) => MOVEMENT_LABELS[m.type], cell: (m) => <Badge tone={m.direction === 'in' ? 'green' : 'gray'}>{MOVEMENT_LABELS[m.type]}</Badge> },
    { key: 'quantity', header: 'Qty', align: 'right', accessor: (m) => (m.direction === 'in' ? m.quantity : -m.quantity), cell: (m) => <b className={m.direction === 'in' ? 'text-emerald-600' : 'text-ink-700'}>{m.direction === 'in' ? '+' : '−'}{m.quantity}</b> },
    { key: 'by', header: 'By', accessor: (m) => m.performedBy?.name },
  ];

  return (
    <>
      <PageHeader title="Stock in / out" subtitle="Record deliveries and remove damaged or expired stock. Every change is saved in the transaction history." actions={<Tabs tabs={allowed} value={tab} onChange={setTab} />} />
      {tab === 'in' ? <StockIn meds={meds.data || []} suppliers={(suppliers.data || []).filter((s) => s.isActive)} onDone={reload} /> : <StockOut meds={meds.data || []} onDone={reload} />}
      <h3 className="mb-3 mt-8 font-bold text-ink-800">Recent movements</h3>
      <DataTable columns={columns} rows={moves.data || []} loading={moves.loading} pageSize={10} emptyTitle="No movements yet" />
    </>
  );
}
