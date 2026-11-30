import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import DataTable from '../components/DataTable';
import Modal, { ConfirmDialog } from '../components/Modal';
import { Badge, Input, PageHeader, Spinner, Textarea } from '../components/ui';
import { money } from '../utils/format';

const EMPTY = { name: '', contactPerson: '', phone: '', email: '', address: '', gstNumber: '', drugLicense: '', paymentTerms: '30 days credit', leadTimeDays: 3 };

export default function Suppliers() {
  const { data, loading, reload } = useFetch('/suppliers');
  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);

  const open = (s) => { setEditing(s || {}); setErrors({}); setF(s ? { ...EMPTY, ...s } : EMPTY); };
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const er = {};
    if (!f.name.trim()) er.name = 'Supplier name is required';
    if (!f.phone.trim()) er.phone = 'Phone is required';
    else if (!/^[0-9+() -]{7,15}$/.test(f.phone.trim())) er.phone = 'Enter a valid phone number';
    if (f.email && !/^\S+@\S+\.\S+$/.test(f.email)) er.email = 'Enter a valid email';
    if (Number(f.leadTimeDays) < 0 || f.leadTimeDays === '') er.leadTimeDays = 'Enter 0 or more days';
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      const body = { ...f, leadTimeDays: Number(f.leadTimeDays) };
      if (editing._id) await api.put(`/suppliers/${editing._id}`, body); else await api.post('/suppliers', body);
      toast.success(editing._id ? 'Supplier updated' : 'Supplier added');
      setEditing(null); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const remove = async () => {
    try { const r = await api.delete(`/suppliers/${del._id}`); toast.success(r.data.message); reload(); } catch (e) { toast.error(errMsg(e)); }
    setDel(null);
  };

  const columns = [
    { key: 'name', header: 'Supplier', accessor: (s) => `${s.name} ${s.contactPerson || ''}`, cell: (s) => <div><p className="font-semibold">{s.name}</p><p className="text-xs text-ink-500">{s.contactPerson}</p></div> },
    { key: 'phone', header: 'Contact', accessor: (s) => `${s.phone} ${s.email || ''}`, cell: (s) => <div>{s.phone}<p className="text-xs text-ink-500">{s.email}</p></div> },
    { key: 'gstNumber', header: 'GSTIN / licence', accessor: (s) => `${s.gstNumber || ''} ${s.drugLicense || ''}`, cell: (s) => <div className="text-xs">{s.gstNumber || '-'}<p className="text-ink-500">{s.drugLicense}</p></div> },
    { key: 'leadTimeDays', header: 'Lead time', align: 'right', cell: (s) => `${s.leadTimeDays} days` },
    { key: 'orders', header: 'Orders', align: 'right' },
    { key: 'totalSpent', header: 'Purchased', align: 'right', cell: (s) => money(s.totalSpent) },
    { key: 'isActive', header: 'Status', accessor: (s) => (s.isActive ? 'Active' : 'Inactive'), cell: (s) => <Badge tone={s.isActive ? 'green' : 'gray'}>{s.isActive ? 'Active' : 'Inactive'}</Badge> },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (s) => <div className="flex justify-end gap-1"><button className="btn btn-ghost btn-sm" onClick={() => open(s)}><Pencil className="h-4 w-4" /></button><button className="btn btn-ghost btn-sm text-red-600" onClick={() => setDel(s)}><Trash2 className="h-4 w-4" /></button></div> },
  ];

  return (
    <>
      <PageHeader title="Suppliers" subtitle="Distributors you buy from. Lead time is used by the AI to decide when to reorder." actions={<button className="btn btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add supplier</button>} />
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="suppliers" emptyTitle="No suppliers yet" emptyText="Add the distributors you buy medicines from." emptyAction={<button className="btn btn-primary btn-sm" onClick={() => open()}>Add supplier</button>} />
      <Modal open={!!editing} onClose={() => setEditing(null)} size="lg" title={editing?._id ? 'Edit supplier' : 'Add supplier'}
        footer={<><button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save supplier</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Supplier name *" value={f.name} error={errors.name} onChange={set('name')} />
          <Input label="Contact person" value={f.contactPerson} onChange={set('contactPerson')} />
          <Input label="Phone *" value={f.phone} error={errors.phone} onChange={set('phone')} />
          <Input label="Email" type="email" value={f.email} error={errors.email} onChange={set('email')} />
          <Input label="GST number" value={f.gstNumber} onChange={set('gstNumber')} />
          <Input label="Drug licence no." value={f.drugLicense} onChange={set('drugLicense')} />
          <Input label="Payment terms" value={f.paymentTerms} onChange={set('paymentTerms')} />
          <Input label="Delivery lead time (days)" type="number" min="0" value={f.leadTimeDays} error={errors.leadTimeDays} onChange={set('leadTimeDays')} />
          <Textarea className="sm:col-span-2" label="Address" value={f.address} onChange={set('address')} />
        </div>
      </Modal>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} danger title="Delete supplier?" confirmText="Delete" message={`Delete “${del?.name}”? Suppliers with purchase history are marked inactive instead.`} />
    </>
  );
}
