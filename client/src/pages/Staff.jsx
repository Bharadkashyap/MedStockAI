import { useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2, UserCheck, UserX } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import Modal, { ConfirmDialog } from '../components/Modal';
import { Badge, Input, Note, PageHeader, Select, Spinner } from '../components/ui';
import { fmtDateTime, ROLE_LABELS, ROLE_TONES } from '../utils/format';

const EMPTY = { name: '', email: '', password: '', phone: '', role: 'pharmacist', department: '' };

export default function Staff() {
  const { user } = useAuth();
  const { data, loading, reload } = useFetch('/users');
  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);
  const [reset, setReset] = useState(null);
  const [newPass, setNewPass] = useState('');

  const open = (u) => { setEditing(u || {}); setErrors({}); setF(u ? { ...EMPTY, ...u, password: '', department: u.department || '' } : EMPTY); };
  const save = async () => {
    const er = {};
    if (!f.name.trim()) er.name = 'Name is required';
    if (f.phone && !/^[0-9+() -]{7,15}$/.test(f.phone.trim())) er.phone = 'Enter a valid phone number';
    if (!editing._id) {
      if (!f.email || !/^\S+@\S+\.\S+$/.test(f.email.trim())) er.email = 'Enter a valid email';
      if (!f.password || f.password.length < 6) er.password = 'At least 6 characters';
    }
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      if (editing._id) await api.put(`/users/${editing._id}`, { name: f.name, phone: f.phone, role: f.role, department: f.department });
      else await api.post('/users', f);
      toast.success(editing._id ? 'Staff account updated' : 'Staff account created');
      setEditing(null); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const toggle = async (u) => { try { await api.put(`/users/${u._id}`, { isActive: !u.isActive }); toast.success(u.isActive ? 'Account disabled' : 'Account enabled'); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const remove = async () => { try { await api.delete(`/users/${del._id}`); toast.success('Account deleted'); reload(); } catch (e) { toast.error(errMsg(e)); } setDel(null); };
  const doReset = async () => {
    if (newPass.length < 6) return toast.error('Password must be at least 6 characters');
    try { await api.put(`/users/${reset._id}`, { password: newPass }); toast.success('Password reset'); setReset(null); setNewPass(''); } catch (e) { toast.error(errMsg(e)); }
  };

  const columns = [
    { key: 'name', header: 'Name', accessor: (u) => `${u.name} ${u.email}`, cell: (u) => <div><p className="font-semibold">{u.name} {u._id === user._id && <Badge tone="blue">You</Badge>}</p><p className="text-xs text-ink-500">{u.email}</p></div> },
    { key: 'role', header: 'Role', accessor: (u) => ROLE_LABELS[u.role], cell: (u) => <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge> },
    { key: 'department', header: 'Department', accessor: (u) => u.department || '', cell: (u) => u.department || '-' },
    { key: 'lastLoginAt', header: 'Last login', accessor: (u) => u.lastLoginAt || '', cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never') },
    { key: 'isActive', header: 'Status', accessor: (u) => (u.isActive ? 'Active' : 'Disabled'), cell: (u) => <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge> },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (u) => u.role === 'hospital_admin' ? <span className="text-xs text-ink-400">Managed by Super Admin</span> : (
      <div className="flex justify-end gap-1">
        <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => open(u)}><Pencil className="h-4 w-4" /></button>
        <button className="btn btn-ghost btn-sm" title="Reset password" onClick={() => { setReset(u); setNewPass(''); }}><KeyRound className="h-4 w-4" /></button>
        {u._id !== user._id && <>
          <button className="btn btn-ghost btn-sm" title={u.isActive ? 'Disable' : 'Enable'} onClick={() => toggle(u)}>{u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}</button>
          <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setDel(u)}><Trash2 className="h-4 w-4" /></button></>}
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Staff" subtitle="Create accounts for the Pharmacists and Blood Bank Staff of your hospital." actions={<button className="btn btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add staff</button>} />
      <DataTable columns={columns} rows={data || []} loading={loading} exportName="staff" />
      <Modal open={!!editing} onClose={() => setEditing(null)} size="md" title={editing?._id ? 'Edit staff account' : 'Add staff account'}
        footer={<><button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name *" value={f.name} error={errors.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label="Phone" value={f.phone || ''} error={errors.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          {!editing?._id && <>
            <Input label="Email *" type="email" value={f.email} error={errors.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <Input label="Temporary password *" type="text" value={f.password} error={errors.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </>}
          <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="pharmacist">Pharmacist (medicine inventory)</option><option value="blood_bank_staff">Blood Bank Staff (blood inventory)</option></Select>
          <Input label="Department" value={f.department || ''} onChange={(e) => setF({ ...f, department: e.target.value })} />
          <div className="sm:col-span-2"><Note tone="blue">Pharmacists manage medicine stock; Blood Bank Staff manage blood units. Neither can approve transfers, finalise disposals or delete stock: that stays with the Hospital Admin.</Note></div>
        </div>
      </Modal>
      <Modal open={!!reset} onClose={() => setReset(null)} size="sm" title={`Reset password for ${reset?.name}`}
        footer={<><button className="btn btn-outline" onClick={() => setReset(null)}>Cancel</button><button className="btn btn-primary" onClick={doReset}>Reset password</button></>}>
        <Input label="New password" value={newPass} onChange={(e) => setNewPass(e.target.value)} hint="Share this with the staff member; they can change it from their profile." />
      </Modal>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} danger title="Delete account?" confirmText="Delete" message={`Delete ${del?.name}'s account? Their past work stays in the records. Consider disabling the account instead.`} />
    </>
  );
}
