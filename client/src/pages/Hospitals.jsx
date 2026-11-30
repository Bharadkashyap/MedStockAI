import { useState } from 'react';
import { Check, Eye, Pause, Play, Plus, X, Ban } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { Badge, Input, Note, PageHeader, Select, Spinner, Tabs, Textarea, Checkbox } from '../components/ui';
import StateCitySelect from '../components/StateCitySelect';
import { ROLE_LABELS, ROLE_TONES, fmtDate } from '../utils/format';

const TONE = { pending: 'amber', approved: 'green', suspended: 'amber', deactivated: 'gray', rejected: 'red' };
const TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];
const EMPTY = { hospital: { name: '', registrationNumber: '', type: 'Private', address: '', city: '', state: '', phone: '', email: '', hasBloodBank: true }, admin: { name: '', email: '', password: '', phone: '' } };

export default function Hospitals() {
  const [tab, setTab] = useState('all');
  const { data, loading, reload } = useFetch('/admin/hospitals');
  const [reason, setReason] = useState(null); // { h, status }
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);

  const rows = (data || []).filter((h) => tab === 'all' || h.status === tab);
  const count = (s) => (data || []).filter((h) => h.status === s).length;

  const setStatus = async (h, status, why) => {
    setSaving(true);
    try { await api.patch(`/admin/hospitals/${h._id}/status`, { status, reason: why }); toast.success(`${h.name} is now ${status}`); setReason(null); setText(''); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const act = (h, status) => (['suspended', 'deactivated', 'rejected'].includes(status) ? (setReason({ h, status }), setText('')) : setStatus(h, status));
  const create = async () => {
    if (!f.hospital.name.trim()) return toast.error('Hospital name is required');
    if (f.hospital.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.hospital.email.trim())) return toast.error('Enter a valid hospital email');
    if (f.hospital.phone && !/^[0-9+() -]{7,15}$/.test(f.hospital.phone.trim())) return toast.error('Enter a valid hospital phone');
    if (!f.admin.name.trim()) return toast.error('Admin name is required');
    if (!f.admin.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.admin.email.trim())) return toast.error('Enter a valid admin email');
    if (!f.admin.password || f.admin.password.length < 6) return toast.error('Temporary password must be at least 6 characters');
    setSaving(true);
    try { await api.post('/admin/hospitals', f); toast.success('Hospital created'); setAdding(false); setF(EMPTY); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const open = async (h) => { try { setDetail((await api.get(`/admin/hospitals/${h._id}`)).data.data); } catch (e) { toast.error(errMsg(e)); } };
  const hs = (k) => (e) => setF({ ...f, hospital: { ...f.hospital, [k]: e.target.value } });
  const as = (k) => (e) => setF({ ...f, admin: { ...f.admin, [k]: e.target.value } });

  const columns = [
    { key: 'name', header: 'Hospital', accessor: (h) => `${h.name} ${h.code} ${h.city || ''}`, cell: (h) => <div><p className="font-semibold">{h.name}</p><p className="text-xs text-ink-500">{h.code} · {h.city || '-'}{h.state ? `, ${h.state}` : ''}</p></div> },
    { key: 'status', header: 'Status', cell: (h) => <div><Badge tone={TONE[h.status]}>{h.status}</Badge>{h.statusReason && ['suspended', 'deactivated', 'rejected'].includes(h.status) && <p className="mt-0.5 max-w-[180px] truncate text-xs text-ink-500" title={h.statusReason}>{h.statusReason}</p>}</div> },
    { key: 'users', header: 'Users', accessor: (h) => Object.values(h.users).reduce((a, b) => a + b, 0), align: 'right' },
    { key: 'medicines', header: 'Medicines', align: 'right' },
    { key: 'bloodUnits', header: 'Blood units', align: 'right' },
    { key: 'createdAt', header: 'Registered', accessor: (h) => h.createdAt, cell: (h) => fmtDate(h.createdAt) },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (h) => (
      <div className="flex justify-end gap-1">
        <button className="btn btn-ghost btn-sm" title="Details" onClick={() => open(h)}><Eye className="h-4 w-4" /></button>
        {h.status === 'pending' && <><button className="btn btn-primary btn-sm" onClick={() => act(h, 'approved')}><Check className="h-4 w-4" /> Approve</button><button className="btn btn-outline btn-sm text-red-600" onClick={() => act(h, 'rejected')}><X className="h-4 w-4" /> Reject</button></>}
        {h.status === 'approved' && <><button className="btn btn-outline btn-sm" onClick={() => act(h, 'suspended')}><Pause className="h-4 w-4" /> Suspend</button><button className="btn btn-ghost btn-sm text-red-600" title="Deactivate" onClick={() => act(h, 'deactivated')}><Ban className="h-4 w-4" /></button></>}
        {h.status === 'suspended' && <><button className="btn btn-primary btn-sm" onClick={() => act(h, 'approved')}><Play className="h-4 w-4" /> Reactivate</button><button className="btn btn-ghost btn-sm text-red-600" title="Deactivate" onClick={() => act(h, 'deactivated')}><Ban className="h-4 w-4" /></button></>}
        {['deactivated', 'rejected'].includes(h.status) && <button className="btn btn-outline btn-sm" onClick={() => act(h, 'approved')}><Play className="h-4 w-4" /> Approve</button>}
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Hospitals" subtitle="Approve new registrations and suspend or deactivate hospitals. Users of a suspended hospital cannot log in." actions={<button className="btn btn-primary" onClick={() => { setF(EMPTY); setAdding(true); }}><Plus className="h-4 w-4" /> Add hospital</button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'all', label: 'All', count: (data || []).length }, ...['pending', 'approved', 'suspended', 'deactivated', 'rejected'].map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: count(s) }))]} /></div>
      <DataTable columns={columns} rows={rows} loading={loading} exportName="hospitals" emptyTitle="No hospitals in this view" />

      <Modal open={!!reason} onClose={() => setReason(null)} size="sm" title={`${reason?.status === 'rejected' ? 'Reject' : reason?.status === 'suspended' ? 'Suspend' : 'Deactivate'} ${reason?.h.name}`}
        footer={<><button className="btn btn-outline" onClick={() => setReason(null)}>Cancel</button><button className="btn btn-danger" disabled={saving || !text.trim()} onClick={() => setStatus(reason.h, reason.status, text)}>{saving && <Spinner className="h-4 w-4 text-white" />}Confirm</button></>}>
        <Textarea label="Reason *" value={text} onChange={(e) => setText(e.target.value)} />
        <p className="mt-2 text-xs text-ink-500">The reason is saved in the audit log and shown to you in this list.</p>
      </Modal>

      <Modal open={adding} onClose={() => setAdding(false)} size="lg" title="Add hospital" subtitle="Created hospitals are approved immediately."
        footer={<><button className="btn btn-outline" onClick={() => setAdding(false)}>Cancel</button><button className="btn btn-primary" onClick={create} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Create hospital</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Hospital name *" value={f.hospital.name} onChange={hs('name')} />
          <Input label="Registration number" value={f.hospital.registrationNumber} onChange={hs('registrationNumber')} />
          <Select label="Type" value={f.hospital.type} onChange={hs('type')}>{TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
          <Input label="Phone" value={f.hospital.phone} onChange={hs('phone')} />
          <Input label="Email" type="email" value={f.hospital.email} onChange={hs('email')} />
          <StateCitySelect
            className="sm:col-span-2"
            state={f.hospital.state}
            city={f.hospital.city}
            onChange={({ state, city }) => setF((prev) => ({ ...prev, hospital: { ...prev.hospital, state, city } }))}
          />
          <Input className="sm:col-span-2" label="Address" value={f.hospital.address} onChange={hs('address')} />
          <div className="sm:col-span-2"><Checkbox label="This hospital runs a blood bank" checked={f.hospital.hasBloodBank} onChange={(e) => setF({ ...f, hospital: { ...f.hospital, hasBloodBank: e.target.checked } })} /></div>
          <div className="sm:col-span-2 border-t border-ink-100 pt-3"><p className="font-bold text-ink-800">First Hospital Admin account</p></div>
          <Input label="Admin name *" value={f.admin.name} onChange={as('name')} />
          <Input label="Admin phone" value={f.admin.phone} onChange={as('phone')} />
          <Input label="Admin email *" type="email" value={f.admin.email} onChange={as('email')} />
          <Input label="Temporary password *" value={f.admin.password} onChange={as('password')} hint="At least 6 characters." />
        </div>
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} size="lg" title={detail?.name} subtitle={detail && `${detail.code} · ${detail.type || ''} · ${detail.city || ''}`}>
        {detail && <div className="space-y-4">
          <div className="grid gap-3 text-sm sm:grid-cols-2">
            <p><span className="text-ink-500">Status: </span><Badge tone={TONE[detail.status]}>{detail.status}</Badge></p>
            <p><span className="text-ink-500">Registration no: </span><b>{detail.registrationNumber || '-'}</b></p>
            <p><span className="text-ink-500">Phone: </span><b>{detail.phone || '-'}</b></p>
            <p><span className="text-ink-500">Email: </span><b>{detail.email || '-'}</b></p>
            <p className="sm:col-span-2"><span className="text-ink-500">Address: </span><b>{[detail.address, detail.city, detail.state, detail.pincode].filter(Boolean).join(', ') || '-'}</b></p>
            <p><span className="text-ink-500">Blood bank: </span><b>{detail.hasBloodBank ? 'Yes' : 'No'}</b></p>
            <p><span className="text-ink-500">Departments: </span><b>{detail.departments?.map((d) => d.name).join(', ') || '-'}</b></p>
          </div>
          {detail.statusReason && <Note tone="amber">Reason: {detail.statusReason}</Note>}
          <DataTable pageSize={6} rows={detail.users} emptyTitle="No users" columns={[
            { key: 'name', header: 'User', accessor: (u) => `${u.name} ${u.email}`, cell: (u) => <div><p className="font-semibold">{u.name}</p><p className="text-xs text-ink-500">{u.email}</p></div> },
            { key: 'role', header: 'Role', cell: (u) => <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge> },
            { key: 'isActive', header: 'Status', accessor: (u) => (u.isActive ? 'Active' : 'Disabled'), cell: (u) => <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge> },
          ]} />
        </div>}
      </Modal>
    </>
  );
}
