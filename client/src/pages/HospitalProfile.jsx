import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { Badge, Checkbox, Input, PageHeader, PageLoader, Select, Spinner } from '../components/ui';
import StateCitySelect from '../components/StateCitySelect';
import { fmtDate } from '../utils/format';

export const HOSPITAL_TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];

export default function HospitalProfile() {
  const { data, loading, reload } = useFetch('/hospital');
  const [f, setF] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { if (data) setF({ ...data, departments: (data.departments || []).map((d) => ({ name: d.name, headName: d.headName || '', phone: d.phone || '' })) }); }, [data]);
  if (loading || !f) return <PageLoader />;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const setDept = (i, k, v) => setF({ ...f, departments: f.departments.map((d, j) => (j === i ? { ...d, [k]: v } : d)) });

  const save = async () => {
    if (!f.name?.trim()) return setError('Hospital name is required');
    if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(f.email.trim())) return setError('Enter a valid email');
    if (f.phone && !/^[0-9+() -]{7,15}$/.test(f.phone.trim())) return setError('Enter a valid phone number');
    if (f.pincode && !/^\d{6}$/.test(f.pincode.trim())) return setError('Pincode must be 6 digits');
    setError(''); setSaving(true);
    try {
      const { name, registrationNumber, type, address, city, state, pincode, phone, email, hasBloodBank, departments } = f;
      await api.put('/hospital', { name, registrationNumber, type, address, city, state, pincode, phone, email, hasBloodBank, departments });
      toast.success('Hospital profile saved'); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const tone = { approved: 'green', pending: 'amber', suspended: 'red', deactivated: 'gray', rejected: 'red' }[f.status];

  return (
    <>
      <PageHeader title="Hospital profile" subtitle="Details of your hospital and its departments."
        actions={<button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save changes</button>} />
      {error && <p className="mb-3 text-sm font-medium text-red-600">{error}</p>}
      <div className="grid gap-5 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <h3 className="mb-4 font-bold">Hospital details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input className="sm:col-span-2" label="Hospital name *" value={f.name || ''} onChange={set('name')} />
            <Input label="Registration / licence number" value={f.registrationNumber || ''} onChange={set('registrationNumber')} />
            <Select label="Type" value={f.type || 'Private'} onChange={set('type')}>{HOSPITAL_TYPES.map((t) => <option key={t}>{t}</option>)}</Select>
            <Input className="sm:col-span-2" label="Address" value={f.address || ''} onChange={set('address')} />
            <StateCitySelect
              className="sm:col-span-2"
              state={f.state || ''}
              city={f.city || ''}
              onChange={({ state, city }) => setF((prev) => ({ ...prev, state, city }))}
            />
            <Input label="Pincode" value={f.pincode || ''} onChange={set('pincode')} />
            <Input label="Phone" value={f.phone || ''} onChange={set('phone')} />
            <Input className="sm:col-span-2" label="Email" type="email" value={f.email || ''} onChange={set('email')} />
            <div className="sm:col-span-2"><Checkbox label="This hospital runs a blood bank (other hospitals can request blood from it)" checked={!!f.hasBloodBank} onChange={(e) => setF({ ...f, hasBloodBank: e.target.checked })} /></div>
          </div>
        </div>
        <div className="card h-fit p-5">
          <h3 className="mb-4 font-bold">Registration</h3>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between"><dt className="text-ink-500">Hospital code</dt><dd className="font-bold">{f.code}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Status</dt><dd><Badge tone={tone}>{f.status}</Badge></dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Approved on</dt><dd>{fmtDate(f.approvedAt)}</dd></div>
            <div className="flex justify-between"><dt className="text-ink-500">Active users</dt><dd className="font-bold">{f.activeUsers}</dd></div>
          </dl>
          <p className="mt-4 text-xs text-ink-500">The code and status are managed by the Super Admin.</p>
        </div>
        <div className="card p-5 xl:col-span-3">
          <div className="mb-4 flex items-center justify-between"><h3 className="font-bold">Departments</h3><button className="btn btn-outline btn-sm" onClick={() => setF({ ...f, departments: [...f.departments, { name: '', headName: '', phone: '' }] })}><Plus className="h-4 w-4" /> Add department</button></div>
          {f.departments.length === 0 ? <p className="text-sm text-ink-500">No departments yet.</p> : (
            <div className="space-y-3">{f.departments.map((d, i) => (
              <div key={i} className="grid items-end gap-3 sm:grid-cols-[1.2fr_1.2fr_1fr_auto]">
                <Input label={i === 0 ? 'Department' : undefined} placeholder="e.g. Emergency" value={d.name} onChange={(e) => setDept(i, 'name', e.target.value)} />
                <Input label={i === 0 ? 'Head of department' : undefined} value={d.headName} onChange={(e) => setDept(i, 'headName', e.target.value)} />
                <Input label={i === 0 ? 'Phone' : undefined} value={d.phone} onChange={(e) => setDept(i, 'phone', e.target.value)} />
                <button className="btn btn-ghost text-red-600" title="Remove" onClick={() => setF({ ...f, departments: f.departments.filter((_, j) => j !== i) })}><Trash2 className="h-4 w-4" /></button>
              </div>))}</div>
          )}
        </div>
      </div>
    </>
  );
}
