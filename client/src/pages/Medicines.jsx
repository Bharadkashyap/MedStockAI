import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Pencil, Plus, Trash2, Layers } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import Modal, { ConfirmDialog } from '../components/Modal';
import { Badge, Checkbox, ExpiryBadge, Input, PageHeader, Select, Spinner, StockBadge, Textarea } from '../components/ui';
import { expiryText, fmtDate, money } from '../utils/format';

const FORMS = ['Tablet', 'Capsule', 'Syrup', 'Injection', 'Ointment', 'Drops', 'Inhaler', 'Powder', 'Other'];
const UNITS = ['strip', 'bottle', 'vial', 'tube', 'box', 'pack', 'piece'];
const EMPTY = { name: '', genericName: '', category: '', manufacturer: '', dosageForm: 'Tablet', strength: '', unit: 'strip', mrp: '', gstPercent: 12, reorderLevel: 20, barcode: '', rack: '', prescriptionRequired: false, description: '' };

function validate(f) {
  const e = {};
  if (!f.name.trim()) e.name = 'Medicine name is required';
  if (!f.category) e.category = 'Choose a category';
  if (f.mrp === '' || Number(f.mrp) < 0 || Number.isNaN(Number(f.mrp))) e.mrp = 'Enter a valid price (0 or more)';
  if (f.reorderLevel === '' || Number(f.reorderLevel) < 0) e.reorderLevel = 'Enter 0 or more';
  if (Number(f.gstPercent) < 0 || Number(f.gstPercent) > 28) e.gstPercent = 'GST must be between 0 and 28';
  return e;
}

export default function Medicines() {
  const { isAdmin, can } = useAuth();
  const [params] = useSearchParams();
  const meds = useFetch('/medicines', { active: 'all' });
  const cats = useFetch('/categories');
  const [catFilter, setCatFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [editing, setEditing] = useState(null); // null | {} (new) | medicine
  const [form, setForm] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [toDelete, setToDelete] = useState(null);
  const [batchView, setBatchView] = useState(null);
  const [batches, setBatches] = useState(null);

  const openForm = (m) => {
    setEditing(m || {});
    setErrors({});
    setForm(m ? { ...EMPTY, ...m, category: m.category?._id || '', barcode: m.barcode || '', genericName: m.genericName || '', manufacturer: m.manufacturer || '', strength: m.strength || '', rack: m.rack || '', description: m.description || '' } : EMPTY);
  };
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  const save = async () => {
    const er = validate(form);
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const body = { ...form, mrp: Number(form.mrp), gstPercent: Number(form.gstPercent), reorderLevel: Number(form.reorderLevel) };
      if (editing._id) await api.put(`/medicines/${editing._id}`, body);
      else await api.post('/medicines', body);
      toast.success(editing._id ? 'Medicine updated' : 'Medicine added');
      setEditing(null);
      meds.reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const remove = async () => {
    try {
      const r = await api.delete(`/medicines/${toDelete._id}`);
      toast.success(r.data.message);
      setToDelete(null);
      meds.reload();
    } catch (e) { toast.error(errMsg(e)); setToDelete(null); }
  };

  const showBatches = async (m) => {
    setBatchView(m); setBatches(null);
    try { setBatches((await api.get(`/stock/fefo/${m._id}`)).data.data); } catch (e) { toast.error(errMsg(e)); }
  };

  const rows = (meds.data || []).filter((m) => (!catFilter || m.category?._id === catFilter) && (!statusFilter || (statusFilter === 'inactive' ? !m.isActive : m.isActive && m.stockStatus === statusFilter)));

  const columns = [
    { key: 'name', header: 'Medicine', accessor: (m) => `${m.name} ${m.strength || ''} ${m.genericName || ''} ${m.barcode || ''}`, cell: (m) => (
      <div><p className="font-semibold text-ink-900">{m.name} {m.strength && <span className="font-normal text-ink-500">{m.strength}</span>}</p><p className="text-xs text-ink-500">{m.genericName || '-'} · {m.manufacturer || '-'}</p></div>) },
    { key: 'category', header: 'Category', accessor: (m) => m.category?.name },
    { key: 'form', header: 'Form', accessor: (m) => `${m.dosageForm} / ${m.unit}` },
    { key: 'mrp', header: 'MRP', align: 'right', accessor: (m) => m.mrp, cell: (m) => money(m.mrp) },
    { key: 'stock', header: 'In stock', align: 'right', accessor: (m) => m.stock.sellable, cell: (m) => <span className="font-bold">{m.stock.sellable}</span> },
    { key: 'status', header: 'Status', accessor: (m) => (m.isActive ? m.stockStatus : 'inactive'), cell: (m) => (m.isActive ? <StockBadge status={m.stockStatus} /> : <Badge>Inactive</Badge>) },
    { key: 'expiry', header: 'Next expiry', accessor: (m) => m.stock.nextExpiry || '', cell: (m) => fmtDate(m.stock.nextExpiry) },
    { key: 'actions', header: '', sortable: false, noExport: true, cell: (m) => (
      <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
        <button className="btn btn-ghost btn-sm" title="View batches" onClick={() => showBatches(m)}><Layers className="h-4 w-4" /></button>
        {can('addMedicines') && <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => openForm(m)}><Pencil className="h-4 w-4" /></button>}
        {isAdmin && <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setToDelete(m)}><Trash2 className="h-4 w-4" /></button>}
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Medicines" subtitle="Your product catalogue. Stock is tracked batch-wise, so quantities here are the total of all sellable (non-expired) batches."
        actions={can('addMedicines') && <button className="btn btn-primary" onClick={() => openForm()}><Plus className="h-4 w-4" /> Add medicine</button>} />
      <DataTable columns={columns} rows={rows} loading={meds.loading} exportName="medicines" initialSearch={params.get('search') || ''} searchPlaceholder="Search name, generic, barcode…"
        emptyTitle="No medicines yet" emptyText="Add your first medicine to start tracking stock." emptyAction={can('addMedicines') && <button className="btn btn-primary btn-sm" onClick={() => openForm()}>Add medicine</button>}
        toolbar={<>
          <select className="input !w-auto" value={catFilter} onChange={(e) => setCatFilter(e.target.value)} aria-label="Filter by category"><option value="">All categories</option>{cats.data?.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</select>
          <select className="input !w-auto" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} aria-label="Filter by status"><option value="">All statuses</option><option value="ok">In stock</option><option value="low">Low stock</option><option value="out">Out of stock</option><option value="inactive">Inactive</option></select>
        </>} />

      <Modal open={!!editing} onClose={() => setEditing(null)} size="lg" title={editing?._id ? 'Edit medicine' : 'Add medicine'} subtitle="Opening stock is added separately through Stock In, with batch number and expiry."
        footer={<><button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save medicine</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Medicine name *" value={form.name} error={errors.name} onChange={set('name')} placeholder="e.g. Paracetamol" />
          <Input label="Generic name" value={form.genericName} onChange={set('genericName')} />
          <Select label="Category *" value={form.category} error={errors.category} onChange={set('category')}><option value="">Select…</option>{cats.data?.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}</Select>
          <Input label="Manufacturer" value={form.manufacturer} onChange={set('manufacturer')} />
          <Select label="Dosage form" value={form.dosageForm} onChange={set('dosageForm')}>{FORMS.map((f) => <option key={f}>{f}</option>)}</Select>
          <Input label="Strength" value={form.strength} onChange={set('strength')} placeholder="e.g. 500 mg" />
          <Select label="Selling unit" value={form.unit} onChange={set('unit')}>{UNITS.map((u) => <option key={u}>{u}</option>)}</Select>
          <Input label="MRP per unit (₹) *" type="number" min="0" step="0.01" value={form.mrp} error={errors.mrp} onChange={set('mrp')} hint="GST is included in MRP" />
          <Input label="GST %" type="number" min="0" max="28" value={form.gstPercent} error={errors.gstPercent} onChange={set('gstPercent')} />
          <Input label="Reorder level *" type="number" min="0" value={form.reorderLevel} error={errors.reorderLevel} onChange={set('reorderLevel')} hint="Alert when sellable stock falls to this number" />
          <Input label="Barcode" value={form.barcode} onChange={set('barcode')} />
          <Input label="Rack / location" value={form.rack} onChange={set('rack')} placeholder="e.g. R2-B" />
          <Textarea className="sm:col-span-2" label="Notes" value={form.description} onChange={set('description')} />
          <div className="sm:col-span-2"><Checkbox label="Prescription required" checked={form.prescriptionRequired} onChange={set('prescriptionRequired')} /></div>
        </div>
      </Modal>

      <ConfirmDialog open={!!toDelete} onClose={() => setToDelete(null)} onConfirm={remove} danger title="Remove medicine?" confirmText="Remove"
        message={`“${toDelete?.name}” will be deleted. If it has stock history it will be deactivated instead so old bills stay correct.`} />

      <Modal open={!!batchView} onClose={() => setBatchView(null)} size="md" title={`${batchView?.name || ''} · sellable batches`} subtitle="Sorted by expiry date. The first row is sold first (FEFO).">
        {!batches ? <div className="flex justify-center py-8"><Spinner /></div> : batches.length === 0 ? <p className="py-6 text-center text-sm text-ink-500">No sellable batches. Add stock from the Stock In page.</p> : (
          <div className="overflow-x-auto"><table className="w-full min-w-[340px] text-sm"><thead><tr><th className="th">Batch</th><th className="th">Expiry</th><th className="th text-right">Qty</th><th className="th" /></tr></thead>
            <tbody>{batches.map((b) => (
              <tr key={b._id}><td className="td font-semibold">{b.batchNumber}</td><td className="td">{fmtDate(b.expiryDate)}<br /><span className="text-xs text-ink-500">{expiryText(b.daysLeft, b.status)}</span></td><td className="td text-right font-bold">{b.quantity}</td>
                <td className="td">{b.sellFirst ? <Badge tone="teal">Sell first</Badge> : <ExpiryBadge status={b.status} />}</td></tr>))}</tbody></table></div>
        )}
      </Modal>
    </>
  );
}
