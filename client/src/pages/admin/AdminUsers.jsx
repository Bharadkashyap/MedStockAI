import { useState } from 'react';
import { Building2, CheckCircle2, KeyRound, Pencil, Plus, ShieldCheck, Trash2, UserCheck, UserX, Users } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, Input, Note, PageHeader, Spinner, StatCard, Tabs } from '../../components/ui';
import { ROLE_LABELS, fmtDate, fmtDateTime } from '../../utils/format';

const ALL_ROLES = ['super_admin', 'hospital_admin', 'pharmacist', 'blood_bank_staff'];
const EMPTY = { name: '', email: '', password: '', phone: '', department: '' };
const STATUS_TONE = { approved: 'green', pending: 'amber', suspended: 'amber', deactivated: 'gray', rejected: 'red' };

function Matrix() {
  const { data, loading } = useFetch('/admin/roles');
  if (loading || !data) return <Spinner />;
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[720px]">
        <thead><tr><th className="th">Feature</th>{ALL_ROLES.map((r) => <th key={r} className="th">{ROLE_LABELS[r]}</th>)}</tr></thead>
        <tbody>{data.matrix.map((m) => <tr key={m.feature}><td className="td font-semibold">{m.feature}</td>{ALL_ROLES.map((r) => <td key={r} className={`td text-xs ${m[r] === 'No' ? 'text-ink-400' : 'text-ink-700'}`}>{m[r]}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}

export default function AdminUsers() {
  const { user } = useAuth();
  const [tab, setTab] = useState('summary');
  const summaryReq = useFetch('/admin/users/summary', {}, tab === 'summary');
  const adminsReq = useFetch('/admin/users', {}, tab === 'admins');

  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);
  const [reset, setReset] = useState(null);
  const [newPass, setNewPass] = useState('');

  const open = (u) => {
    setEditing(u || {});
    setF(u ? { ...EMPTY, ...u, password: '' } : EMPTY);
  };

  const save = async () => {
    if (!f.name.trim()) return toast.error('Name is required');
    if (!editing._id && (!/^\S+@\S+\.\S+$/.test(f.email) || f.password.length < 6)) {
      return toast.error('Enter a valid email and a password of 6+ characters');
    }
    setSaving(true);
    try {
      if (editing._id) {
        await api.put(`/admin/users/${editing._id}`, {
          name: f.name,
          phone: f.phone,
          role: 'super_admin',
          department: f.department,
        });
      } else {
        await api.post('/admin/users', { ...f, role: 'super_admin' });
      }
      toast.success(editing._id ? 'Platform Admin updated' : 'Platform Admin created');
      setEditing(null);
      adminsReq.reload();
      summaryReq.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (u) => {
    try {
      await api.put(`/admin/users/${u._id}`, { isActive: !u.isActive });
      toast.success(u.isActive ? 'Account disabled' : 'Account enabled');
      adminsReq.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/admin/users/${del._id}`);
      toast.success('Platform Admin deleted');
      adminsReq.reload();
      summaryReq.reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  const doReset = async () => {
    if (newPass.length < 6) return toast.error('Password must be at least 6 characters');
    try {
      await api.put(`/admin/users/${reset._id}`, { password: newPass });
      toast.success('Password reset');
      setReset(null);
      setNewPass('');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const summaryTotals = summaryReq.data?.totals || {};
  const hospitalRows = summaryReq.data?.hospitals || [];

  const summaryColumns = [
    {
      key: 'name',
      header: 'Hospital',
      accessor: (h) => `${h.name} ${h.code} ${h.city || ''}`,
      cell: (h) => (
        <div>
          <p className="font-semibold text-ink-900">{h.name}</p>
          <p className="text-xs text-ink-500">
            {h.code} · {h.city || '-'}{h.state ? `, ${h.state}` : ''}
          </p>
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Approval Status',
      cell: (h) => <Badge tone={STATUS_TONE[h.status] || 'gray'} className="capitalize">{h.status}</Badge>,
    },
    { key: 'totalUsers', header: 'Registered Users', align: 'right' },
    { key: 'activeUsers', header: 'Active Accounts', align: 'right' },
    {
      key: 'createdAt',
      header: 'Registered',
      accessor: (h) => h.createdAt,
      cell: (h) => fmtDate(h.createdAt),
    },
  ];

  const adminColumns = [
    {
      key: 'name',
      header: 'Platform Admin',
      accessor: (u) => `${u.name} ${u.email}`,
      cell: (u) => (
        <div>
          <p className="font-semibold">
            {u.name} {u._id === user._id && <Badge tone="blue">You</Badge>}
          </p>
          <p className="text-xs text-ink-500">{u.email}</p>
        </div>
      ),
    },
    { key: 'role', header: 'Role', cell: () => <Badge tone="purple">Super Admin</Badge> },
    {
      key: 'lastLoginAt',
      header: 'Last login',
      accessor: (u) => u.lastLoginAt || '',
      cell: (u) => (u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'),
    },
    {
      key: 'isActive',
      header: 'Status',
      accessor: (u) => (u.isActive ? 'Active' : 'Disabled'),
      cell: (u) => <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge>,
    },
    {
      key: 'a',
      header: '',
      sortable: false,
      noExport: true,
      cell: (u) => (
        <div className="flex justify-end gap-1">
          <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => open(u)}><Pencil className="h-4 w-4" /></button>
          <button className="btn btn-ghost btn-sm" title="Reset password" onClick={() => { setReset(u); setNewPass(''); }}><KeyRound className="h-4 w-4" /></button>
          {u._id !== user._id && (
            <>
              <button className="btn btn-ghost btn-sm" title={u.isActive ? 'Disable' : 'Enable'} onClick={() => toggle(u)}>
                {u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
              </button>
              <button className="btn btn-ghost btn-sm text-red-600" title="Delete" onClick={() => setDel(u)}><Trash2 className="h-4 w-4" /></button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Platform Users & Access"
        subtitle="View aggregate hospital user metrics, manage platform administrators, and review role permissions."
        actions={
          tab === 'admins' && (
            <button className="btn btn-primary" onClick={() => open()}>
              <Plus className="h-4 w-4" /> Add platform admin
            </button>
          )
        }
      />

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'summary', label: 'Platform Summary' },
            { value: 'admins', label: 'Platform Admins' },
            { value: 'roles', label: 'Roles & Permissions' },
          ]}
        />
      </div>

      {tab === 'summary' && (
        <div className="space-y-4">
          <Note tone="blue">
            To protect hospital privacy, individual employee names, emails, phone numbers, and staff records are restricted to each hospital&apos;s administrator. Only aggregate counts are shown here.
          </Note>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard icon={Building2} label="Registered Hospitals" value={summaryTotals.totalHospitals ?? 0} />
            <StatCard icon={CheckCircle2} tone="green" label="Approved Hospitals" value={summaryTotals.approvedHospitals ?? 0} hint={`${summaryTotals.pendingHospitals ?? 0} pending approval`} />
            <StatCard icon={Users} tone="teal" label="Total Platform Users" value={summaryTotals.totalUsers ?? 0} hint={`${summaryTotals.hospitalUsers ?? 0} across hospitals`} />
            <StatCard icon={ShieldCheck} tone="purple" label="Active Accounts" value={summaryTotals.activeUsers ?? 0} hint={`${summaryTotals.superAdmins ?? 0} platform admin(s)`} />
          </div>
          <DataTable
            columns={summaryColumns}
            rows={hospitalRows}
            loading={summaryReq.loading}
            exportName="hospital-user-summary"
            searchPlaceholder="Search hospital name or code…"
          />
        </div>
      )}

      {tab === 'admins' && (
        <div className="space-y-4">
          <Note tone="amber">
            Super Admin accounts manage platform infrastructure only. Hospital employee accounts (Hospital Admins, Pharmacists, Blood Bank Staff) are managed inside each hospital.
          </Note>
          <DataTable
            columns={adminColumns}
            rows={adminsReq.data || []}
            loading={adminsReq.loading}
            exportName="platform-admins"
            searchPlaceholder="Search platform admin…"
          />
        </div>
      )}

      {tab === 'roles' && <Matrix />}

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="md"
        title={editing?._id ? 'Edit Platform Admin' : 'Add Platform Admin'}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving && <Spinner className="h-4 w-4 text-white" />}Save
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Full name *" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
          <Input label="Phone" value={f.phone || ''} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          {!editing?._id && (
            <>
              <Input label="Email *" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              <Input label="Temporary password *" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
            </>
          )}
          <Input label="Department" value={f.department || ''} onChange={(e) => setF({ ...f, department: e.target.value })} className="sm:col-span-2" />
        </div>
      </Modal>

      <Modal
        open={!!reset}
        onClose={() => setReset(null)}
        size="sm"
        title={`Reset password for ${reset?.name}`}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setReset(null)}>Cancel</button>
            <button className="btn btn-primary" onClick={doReset}>Reset password</button>
          </>
        }
      >
        <Input label="New password" value={newPass} onChange={(e) => setNewPass(e.target.value)} />
      </Modal>

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        onConfirm={remove}
        danger
        title="Delete Platform Admin?"
        confirmText="Delete"
        message={`Delete ${del?.name}'s platform admin account? Consider disabling it instead.`}
      />
    </>
  );
}
