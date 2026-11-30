import { useState } from 'react';
import { KeyRound, Pencil, Plus, Trash2, UserCheck, UserX } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import Modal, { ConfirmDialog } from '../components/Modal';
import { Badge, Input, Note, PageHeader, Select, Spinner, Tabs } from '../components/ui';
import { ROLE_LABELS, ROLE_TONES, fmtDateTime } from '../utils/format';

const ROLES = ['super_admin', 'hospital_admin', 'pharmacist', 'blood_bank_staff'];
const EMPTY = { name: '', email: '', password: '', phone: '', role: 'hospital_admin', hospital: '', department: '' };

function Matrix() {
  const { data, loading } = useFetch('/admin/roles');
  if (loading || !data) return <Spinner />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px]">
        <thead><tr><th className="th">Feature</th>{ROLES.map((r) => <th key={r} className="th">{ROLE_LABELS[r]}</th>)}</tr></thead>
        <tbody>{data.matrix.map((m) => <tr key={m.feature}><td className="td font-semibold">{m.feature}</td>{ROLES.map((r) => <td key={r} className={`td text-xs ${m[r] === 'No' ? 'text-ink-400' : 'text-ink-700'}`}>{m[r]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function AdminUsers() {
  const { user } = useAuth();
  const [tab, setTab] = useState('users');
  const [hFilter, setHFilter] = useState('');
  const [rFilter, setRFilter] = useState('');
  const { data, loading, reload } = useFetch('/admin/users', { hospital: hFilter || undefined, role: rFilter || undefined }, tab === 'users');
  const { data: hospitals } = useFetch('/admin/hospitals');
  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);
  const [reset, setReset] = useState(null);
  const [newPass, setNewPass] = useState('');

  const open = (u) => { setEditing(u || {}); setF(u ? { ...EMPTY, ...u, hospital: u.hospital?._id || '', password: '' } : EMPTY); };
  const save = async () => {
    if (!f.name.trim()) return toast.error('Name is required');
    if (f.role !== 'super_admin' && !f.hospital) return toast.error('Choose the hospital for this user');
    if (!editing._id && (!/^\S+@\S+\.\S+$/.test(f.email) || f.password.length < 6)) return toast.error('Enter a valid email and a password of 6+ characters');
    setSaving(true);
    try {
      if (editing._id) await api.put(`/admin/users/${editing._id}`, { name: f.name, phone: f.phone, role: f.role, hospital: f.hospital || undefined, department: f.department });
      else await api.post('/admin/users', f);
      toast.success(editing._id ? 'User updated' : 'User created'); setEditing(null); reload();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const toggle = async (u) => { try { await api.put(`/admin/users/${u._id}`, { isActive: !u.isActive }); toast.success(u.isActive ? 'Account disabled' : 'Account enabled'); reload(); } catch (e) { toast.error(errMsg(e)); } };
  const remove = async () => { try { await api.delete(`/admin/users/${del._id}`); toast.success('User deleted'); reload(); } catch (e) { toast.error(errMsg(e)); } setDel(null); };
  const doReset = async () => {
    if (newPass.length < 6) return toast.error('Password must be at least 6 characters');
    try { await api.put(`/admin/users/${reset._id}`, { password: newPass }); toast.success('Password reset'); setReset(null); setNewPass(''); } catch (e) { toast.error(errMsg(e)); }
  };

  const columns = [
    { key: 'name', header: 'Name', accessor: (u) => `${u.name} ${u.email}`, cell: (u) => <div><p className="font-semibold">{u.name} {u._id === user._id && <Badge tone="blue">You</Badge>}</p><p className="text-xs text-ink-500">{u.email}</p></div> },
    { key: 'role', header: 'Role', accessor: (u) => ROLE_LABELS[u.role], cell: (u) => <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge> },
    { key: 'hospital', header: 'Hospital', accessor: (u) => u.hospital?.name || 'System', cell: (u) => (u.hospital ? <div><p className="text-sm">{u.hospital.name}</p>{u.hospital.status !== 'approved' && <Badge tone="amber">{u.hospital.status}</Badge>}</div> : <span className="text-ink-400">All hospitals</span>) },
    { key: 'lastLoginAt', header: 'Last login', accessor: (u) => u.lastLoginAt || '', cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never') },
    { key: 'isActive', header: 'Status', accessor: (u) => (u.isActive ? 'Active' : 'Disabled'), cell: (u) => <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge> },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (u) => (
      <div className="flex justify-end gap-1">
        <button className="btn btn-ghost btn-sm" title="Edit / change role" onClick={() => open(u)}><Pencil className="h-4 w-4" /></button>
        <button className="btn btn-ghost btn-sm" title="Reset password" onClick={() => { setReset(u); setNewPass(''); }}><KeyRound className="h-4 w-4" /></button>
        {u._id !== user._id && <>
          <button className="btn btn-ghost btn-sm" title={u.isActive ? 'Disable' : 'Enable'} onClick={() => toggle(u)}>{u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}</button>
          <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setDel(u)}><Trash2 className="h-4 w-4" /></button></>}
      </div>) },
  ];

  return (
    <>
      <PageHeader title="Users & roles" subtitle="Manage accounts of every hospital, assign roles and review what each role may do."
        actions={tab === 'users' && <button className="btn btn-primary" onClick={() => open()}><Plus className="h-4 w-4" /> Add user</button>} />
      <div className="mb-4"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'users', label: 'Users' }, { value: 'roles', label: 'Roles & permissions' }]} /></div>
      {tab === 'roles' ? <Matrix /> : (
        <DataTable columns={columns} rows={data || []} loading={loading} exportName="users"
          toolbar={<><select className="input !w-auto" value={hFilter} onChange={(e) => setHFilter(e.target.value)} aria-label="Hospital"><option value="">All hospitals</option>{(hospitals || []).map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}</select>
            <select className="input !w-auto" value={rFilter} onChange={(e) => setRFilter(e.target.value)} aria-label="Role"><option value="">All roles</option>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</select></>} />
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} size="md" title={editing?._id ? 'Edit user' : 'Add user'}
        footer={<><button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save</button></>}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label="Phone" value={f.phone || ''} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          {!editing?._id && <>
            <Input label="Email *" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
            <Input label="Temporary password *" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
          </>}
          <Select label="Role" value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} disabled={editing?._id === user._id}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABELS[r]}</option>)}</Select>
          {f.role !== 'super_admin' ? <Select label="Hospital *" value={f.hospital} onChange={(e) => setF({ ...f, hospital: e.target.value })}><option value="">Choose…</option>{(hospitals || []).map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}</Select> : <div />}
          <Input label="Department" value={f.department || ''} onChange={(e) => setF({ ...f, department: e.target.value })} className="sm:col-span-2" />
          {f.role === 'super_admin' && <div className="sm:col-span-2"><Note tone="amber">Super Admins manage the whole system and do not belong to a hospital.</Note></div>}
        </div>
      </Modal>
      <Modal open={!!reset} onClose={() => setReset(null)} size="sm" title={`Reset password for ${reset?.name}`}
        footer={<><button className="btn btn-outline" onClick={() => setReset(null)}>Cancel</button><button className="btn btn-primary" onClick={doReset}>Reset password</button></>}>
        <Input label="New password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
      </Modal>
      <ConfirmDialog open={!!del} onClose={() => setDel(null)} onConfirm={remove} danger title="Delete user?" confirmText="Delete" message={`Delete ${del?.name}'s account? Consider disabling it instead; past records stay in the system.`} />
    </>
  );
}
