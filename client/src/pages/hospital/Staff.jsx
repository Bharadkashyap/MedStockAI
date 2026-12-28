import { useMemo, useState } from 'react';
import {
  Briefcase,
  Eye,
  KeyRound,
  Lock,
  Pencil,
  Plus,
  ShieldOff,
  Trash2,
  UserCheck,
  UserX,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, Input, Note, PageHeader, SearchableSelect, Spinner } from '../../components/ui';
import { fmtDate, fmtDateTime, ROLE_LABELS, ROLE_TONES, toInputDate } from '../../utils/format';
import {
  handleNumericKeyDown,
  sanitizeDigits,
  validateDate,
  validateEmail,
  validateMobile,
  validatePassword,
  validatePersonName,
} from '../../utils/validation';

const EMPLOYMENT_STATUSES = ['Active', 'Inactive', 'On Leave'];
const EMP_STATUS_TONE = { Active: 'green', 'On Leave': 'amber', Inactive: 'red' };
const EMP_ID_RX = /^[A-Z0-9][A-Z0-9_-]*$/;

const emptyForm = () => ({
  name: '',
  email: '',
  password: '',
  phone: '',
  role: 'pharmacist',
  employeeId: '',
  department: '',
  customDepartment: '',
  designation: '',
  joiningDate: toInputDate(new Date()),
  employmentStatus: 'Active',
});

function InfoItem({ label, value, mono = false }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{label}</dt>
      <dd className={`mt-1 text-sm font-medium text-ink-900 break-words ${mono ? 'font-mono text-xs' : ''}`}>
        {value || <span className="font-normal text-ink-400">Not provided</span>}
      </dd>
    </div>
  );
}

export default function Staff() {
  const { user } = useAuth();
  const { data, loading, reload } = useFetch('/users');
  const hospReq = useFetch('/hospital');

  const [roleFilter, setRoleFilter] = useState('');
  const [empStatusFilter, setEmpStatusFilter] = useState('');

  const [editing, setEditing] = useState(null); // null | {} (create) | user (edit)
  const [f, setF] = useState(emptyForm);
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const [viewing, setViewing] = useState(null);
  const [del, setDel] = useState(null);
  const [reset, setReset] = useState(null);
  const [newPass, setNewPass] = useState('');
  const [reset2faTarget, setReset2faTarget] = useState(null);
  const [adminPwFor2fa, setAdminPwFor2fa] = useState('');
  const [resetting2fa, setResetting2fa] = useState(false);

  // Build department options strictly from existing hospital departments + "Other"
  const existingDepartments = useMemo(
    () =>
      (hospReq.data?.departments || [])
        .map((d) => String(d?.name || '').trim())
        .filter(Boolean),
    [hospReq.data]
  );

  const departmentOptions = useMemo(
    () => [
      ...existingDepartments.map((name) => ({ value: name, label: name })),
      { value: 'Other', label: 'Other (add new department)' },
    ],
    [existingDepartments]
  );

  const filteredRows = useMemo(() => {
    let rows = data || [];
    if (roleFilter) rows = rows.filter((u) => u.role === roleFilter);
    if (empStatusFilter) rows = rows.filter((u) => (u.employmentStatus || 'Active') === empStatusFilter);
    return rows;
  }, [data, roleFilter, empStatusFilter]);

  const open = (u = null) => {
    setEditing(u || {});
    setErrors({});
    if (!u) {
      setF(emptyForm());
      return;
    }
    const existingDept = String(u.department || '').trim();
    const matched = existingDepartments.find(
      (d) => d.toLowerCase() === existingDept.toLowerCase()
    );
    setF({
      name: u.name || '',
      email: u.email || '',
      password: '',
      phone: u.phone || '',
      role: u.role || 'pharmacist',
      employeeId: u.employeeId || '',
      department: matched || (existingDept ? 'Other' : ''),
      customDepartment: matched ? '' : existingDept,
      designation: u.designation || '',
      joiningDate: u.joiningDate ? toInputDate(u.joiningDate) : '',
      employmentStatus: u.employmentStatus || 'Active',
    });
  };

  const setField = (key, val) => {
    setF((prev) => ({ ...prev, [key]: val }));
    if (errors[key]) {
      setErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  };

  const validateForm = () => {
    const er = {};
    const nameErr = validatePersonName(f.name, 'Full name', { required: true, max: 50 });
    if (nameErr) er.name = nameErr;

    const phoneErr = validateMobile(f.phone, 'Mobile number', { required: true });
    if (phoneErr) er.phone = phoneErr;

    if (!editing?._id) {
      const emailErr = validateEmail(f.email, 'Email address', { required: true });
      if (emailErr) er.email = emailErr;
      const passErr = validatePassword(f.password, 'Temporary password', { min: 6, required: true });
      if (passErr) er.password = passErr;
    }

    const empRaw = String(f.employeeId || '').trim().toUpperCase();
    if (editing?._id && !empRaw) {
      er.employeeId = 'Employee ID is required';
    } else if (empRaw) {
      if (empRaw.length > 40) er.employeeId = 'Employee ID cannot exceed 40 characters';
      else if (!EMP_ID_RX.test(empRaw)) {
        er.employeeId = 'Use uppercase letters, numbers, hyphens, or underscores only';
      }
    }

    if (!f.department) {
      er.department = 'Please select a department';
    } else if (f.department === 'Other') {
      const custom = String(f.customDepartment || '').trim();
      if (!custom) er.customDepartment = 'Enter the department name';
      else if (custom.length < 2 || custom.length > 60) {
        er.customDepartment = 'Department name must be between 2 and 60 characters';
      }
    }

    const des = String(f.designation || '').trim();
    if (!des) er.designation = 'Designation / Job Title is required';
    else if (des.length < 2 || des.length > 80) {
      er.designation = 'Designation must be between 2 and 80 characters';
    }

    const joinErr = validateDate(f.joiningDate, 'Joining date', { required: true });
    if (joinErr) er.joiningDate = joinErr;

    if (!EMPLOYMENT_STATUSES.includes(f.employmentStatus)) {
      er.employmentStatus = 'Select a valid employment status';
    }

    return er;
  };

  const save = async () => {
    const er = validateForm();
    setErrors(er);
    if (Object.keys(er).length) return;

    setSaving(true);
    const payload = {
      name: f.name.trim(),
      phone: f.phone.trim(),
      role: f.role,
      department: f.department,
      ...(f.department === 'Other' ? { customDepartment: f.customDepartment.trim() } : {}),
      designation: f.designation.trim(),
      joiningDate: f.joiningDate,
      employmentStatus: f.employmentStatus,
      ...(f.employeeId.trim() ? { employeeId: f.employeeId.trim().toUpperCase() } : {}),
    };

    try {
      if (editing?._id) {
        await api.put(`/users/${editing._id}`, payload);
        toast.success('Staff profile updated');
      } else {
        await api.post('/users', {
          ...payload,
          email: f.email.trim(),
          password: f.password,
        });
        toast.success('Staff account created');
      }
      const addedCustom = f.department === 'Other';
      setEditing(null);
      reload();
      if (addedCustom) hospReq.reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const toggle = async (u) => {
    try {
      await api.put(`/users/${u._id}`, { isActive: !u.isActive });
      toast.success(u.isActive ? 'Account disabled' : 'Account enabled');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const remove = async () => {
    try {
      await api.delete(`/users/${del._id}`);
      toast.success('Account deleted');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  const doReset = async () => {
    if (newPass.length < 6) return toast.error('Password must be at least 6 characters');
    try {
      await api.put(`/users/${reset._id}`, { password: newPass });
      toast.success('Password reset');
      setReset(null);
      setNewPass('');
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const doReset2fa = async () => {
    if (!adminPwFor2fa) return toast.error('Enter your Hospital Admin password');
    setResetting2fa(true);
    try {
      await api.post(`/users/${reset2faTarget._id}/reset-2fa`, { adminPassword: adminPwFor2fa });
      toast.success(`Google Authenticator 2FA reset for ${reset2faTarget.name}`);
      setReset2faTarget(null);
      setAdminPwFor2fa('');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setResetting2fa(false);
    }
  };

  const matchingExistingCustomDept = useMemo(() => {
    if (f.department !== 'Other') return null;
    const val = f.customDepartment.trim().toLowerCase();
    if (!val) return null;
    return existingDepartments.find((d) => d.toLowerCase() === val) || null;
  }, [f.department, f.customDepartment, existingDepartments]);

  const columns = [
    {
      key: 'employeeId',
      header: 'Employee ID',
      accessor: (u) => u.employeeId || '',
      cell: (u) =>
        u.employeeId ? (
          <span className="inline-flex rounded-md border border-lavender-200 bg-lavender-50 px-2 py-0.5 font-mono text-[11.5px] font-semibold text-brand-800 whitespace-nowrap">
            {u.employeeId}
          </span>
        ) : (
          <span className="text-xs text-ink-400">Unassigned</span>
        ),
    },
    {
      key: 'name',
      header: 'Staff Member',
      accessor: (u) => `${u.name} ${u.email} ${u.employeeId || ''}`,
      cell: (u) => (
        <div>
          <p className="font-semibold text-ink-900">
            {u.name}{' '}
            {u._id === user._id && <Badge tone="blue">You</Badge>}{' '}
            {u.twoFactor?.enabled && <Badge tone="green">2FA</Badge>}
          </p>
          <p className="text-xs text-ink-500">{u.email}</p>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      accessor: (u) => ROLE_LABELS[u.role],
      cell: (u) => <Badge tone={ROLE_TONES[u.role]}>{ROLE_LABELS[u.role]}</Badge>,
    },
    {
      key: 'department',
      header: 'Department & Designation',
      accessor: (u) => `${u.department || ''} ${u.designation || ''}`,
      cell: (u) => (
        <div>
          <p className="text-[13px] font-medium text-ink-800">{u.department || '-'}</p>
          <p className="text-xs text-ink-500">{u.designation || '-'}</p>
        </div>
      ),
    },
    {
      key: 'employmentStatus',
      header: 'Employment',
      accessor: (u) => u.employmentStatus || 'Active',
      cell: (u) => {
        const st = u.employmentStatus || 'Active';
        return <Badge tone={EMP_STATUS_TONE[st] || 'gray'}>{st}</Badge>;
      },
    },
    {
      key: 'isActive',
      header: 'Account',
      accessor: (u) => (u.isActive ? 'Active' : 'Disabled'),
      cell: (u) => (
        <Badge tone={u.isActive ? 'green' : 'red'}>{u.isActive ? 'Active' : 'Disabled'}</Badge>
      ),
    },
    {
      key: 'lastLoginAt',
      header: 'Last login',
      accessor: (u) => u.lastLoginAt || '',
      cell: (u) => (
        <span className="whitespace-nowrap text-xs text-ink-600 tabular-nums">
          {u.lastLoginAt ? fmtDateTime(u.lastLoginAt) : 'Never'}
        </span>
      ),
    },
    {
      key: 'a',
      header: '',
      sortable: false,
      noExport: true,
      cell: (u) =>
        u.role === 'hospital_admin' ? (
          <div className="flex justify-end gap-1">
            <button
              className="btn btn-ghost btn-sm"
              title="View profile"
              onClick={() => setViewing(u)}
            >
              <Eye className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <div className="flex justify-end gap-1">
            <button className="btn btn-ghost btn-sm" title="View profile" onClick={() => setViewing(u)}>
              <Eye className="h-4 w-4" />
            </button>
            <button className="btn btn-ghost btn-sm" title="Edit staff profile" onClick={() => open(u)}>
              <Pencil className="h-4 w-4" />
            </button>
            <button
              className="btn btn-ghost btn-sm"
              title="Reset password"
              onClick={() => {
                setReset(u);
                setNewPass('');
              }}
            >
              <KeyRound className="h-4 w-4" />
            </button>
            {u.twoFactor?.enabled && (
              <button
                className="btn btn-ghost btn-sm text-warning-600"
                title="Reset 2FA (lost device)"
                onClick={() => {
                  setReset2faTarget(u);
                  setAdminPwFor2fa('');
                }}
              >
                <ShieldOff className="h-4 w-4" />
              </button>
            )}
            {u._id !== user._id && (
              <>
                <button
                  className="btn btn-ghost btn-sm"
                  title={u.isActive ? 'Disable account' : 'Enable account'}
                  onClick={() => toggle(u)}
                >
                  {u.isActive ? <UserX className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                </button>
                <button
                  className="btn btn-ghost btn-sm text-danger-600"
                  title="Delete"
                  onClick={() => setDel(u)}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Staff Management"
        subtitle="Create accounts and manage professional profiles, departments, and employment status for your hospital."
        actions={
          <button className="btn btn-primary" onClick={() => open()}>
            <Plus className="h-4 w-4" /> Add staff
          </button>
        }
      />

      <DataTable
        columns={columns}
        rows={filteredRows}
        loading={loading}
        exportName="staff"
        searchPlaceholder="Search name, email, Employee ID, department…"
        toolbar={
          <div className="flex flex-wrap items-center gap-2">
            <select
              className="input h-9 min-h-[36px] !w-auto py-1 text-xs font-medium"
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter by role"
            >
              <option value="">All roles</option>
              <option value="hospital_admin">Hospital Admin</option>
              <option value="pharmacist">Pharmacist</option>
              <option value="blood_bank_staff">Blood Bank Staff</option>
            </select>
            <select
              className="input h-9 min-h-[36px] !w-auto py-1 text-xs font-medium"
              value={empStatusFilter}
              onChange={(e) => setEmpStatusFilter(e.target.value)}
              aria-label="Filter by employment status"
            >
              <option value="">All employment statuses</option>
              {EMPLOYMENT_STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {/* Add / Edit Staff Modal */}
      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing?._id ? `Edit staff profile — ${editing.name}` : 'Add staff account'}
        subtitle={
          editing?._id
            ? 'Manage assigned role, Employee ID, department, designation, and employment status.'
            : 'Enter essential account and professional details. Optional personal fields can be completed by the staff member after login.'
        }
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving && <Spinner className="h-4 w-4 text-white" />}
              {editing?._id ? 'Save changes' : 'Create staff account'}
            </button>
          </>
        }
      >
        <div className="space-y-5">
          {/* Essential & Account Details */}
          <div>
            <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-ink-500">
              <Lock className="h-3.5 w-3.5 text-brand-500" />
              Essential &amp; Account Details
            </h4>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label="Full name *"
                value={f.name}
                error={errors.name}
                onChange={(e) => setField('name', e.target.value)}
                maxLength={50}
                placeholder="e.g. Dr. Anita Joshi"
              />
              <Input
                label="Mobile number (10 digits) *"
                value={f.phone}
                error={errors.phone}
                onKeyDown={handleNumericKeyDown}
                onChange={(e) => setField('phone', sanitizeDigits(e.target.value).slice(0, 10))}
                maxLength={10}
                placeholder="e.g. 9876543210"
              />
              {!editing?._id ? (
                <>
                  <Input
                    label="Email address *"
                    type="email"
                    value={f.email}
                    error={errors.email}
                    onChange={(e) => setField('email', e.target.value)}
                    placeholder="staff@hospital.org"
                  />
                  <Input
                    label="Temporary password *"
                    type="text"
                    value={f.password}
                    error={errors.password}
                    onChange={(e) => setField('password', e.target.value)}
                    hint="At least 6 characters. Staff can change it after sign-in."
                  />
                </>
              ) : (
                <Input
                  label="Email address (login username)"
                  value={f.email}
                  disabled
                  hint="Login identifier cannot be changed here."
                />
              )}
              <SearchableSelect
                label="Assigned role"
                required
                value={f.role}
                options={[
                  { value: 'pharmacist', label: 'Pharmacist (medicine inventory)' },
                  { value: 'blood_bank_staff', label: 'Blood Bank Staff (blood inventory)' },
                ]}
                onChange={(val) => setField('role', val)}
              />
            </div>
          </div>

          {/* Professional Information */}
          <div className="border-t border-ink-100 pt-5">
            <h4 className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-ink-500">
              <Briefcase className="h-3.5 w-3.5 text-brand-500" />
              Professional Information
            </h4>
            <div className="grid gap-4 sm:grid-cols-2">
              <Input
                label={editing?._id ? 'Employee ID *' : 'Employee ID (optional)'}
                value={f.employeeId}
                error={errors.employeeId}
                onChange={(e) => setField('employeeId', e.target.value.toUpperCase())}
                maxLength={40}
                placeholder={editing?._id ? 'e.g. SCH-EMP-001' : 'Auto-generated if left blank'}
                hint={
                  editing?._id
                    ? 'Unique within your hospital.'
                    : 'Leave blank to auto-assign the next unique ID for your hospital.'
                }
              />
              <SearchableSelect
                label="Department"
                required
                value={f.department}
                error={errors.department}
                options={departmentOptions}
                placeholder={
                  existingDepartments.length
                    ? 'Select a hospital department…'
                    : 'No departments yet — select "Other"'
                }
                searchPlaceholder="Search departments…"
                onChange={(val) => {
                  setField('department', val);
                  if (val !== 'Other' && errors.customDepartment) {
                    setField('customDepartment', '');
                  }
                }}
              />

              {f.department === 'Other' && (
                <div className="sm:col-span-2">
                  <Input
                    label="New department name *"
                    value={f.customDepartment}
                    error={errors.customDepartment}
                    onChange={(e) => setField('customDepartment', e.target.value)}
                    maxLength={60}
                    placeholder="e.g. Emergency Pharmacy"
                    hint={
                      matchingExistingCustomDept
                        ? `"${matchingExistingCustomDept}" already exists — it will be reused without creating a duplicate.`
                        : 'This department will be saved to your hospital department list for future staff assignments.'
                    }
                  />
                </div>
              )}

              <Input
                label="Designation / Job Title *"
                value={f.designation}
                error={errors.designation}
                onChange={(e) => setField('designation', e.target.value)}
                maxLength={80}
                placeholder="e.g. Senior Pharmacist"
              />
              <Input
                label="Joining date *"
                type="date"
                value={f.joiningDate}
                error={errors.joiningDate}
                onChange={(e) => setField('joiningDate', e.target.value)}
              />
              <SearchableSelect
                label="Employment status"
                required
                value={f.employmentStatus}
                error={errors.employmentStatus}
                options={EMPLOYMENT_STATUSES.map((st) => ({ value: st, label: st }))}
                onChange={(val) => setField('employmentStatus', val)}
              />
            </div>
          </div>

          <Note tone="blue">
            {editing?._id
              ? 'Changes to Employee ID, department, designation, joining date, role, and employment status are recorded in the hospital audit log.'
              : 'Staff members can complete optional personal details (gender, date of birth, address) from Profile & Settings after their first login. Pharmacists manage medicine stock; Blood Bank Staff manage blood units.'}
          </Note>
        </div>
      </Modal>

      {/* Read-Only Staff Profile Detail Modal (no avatar/photo) */}
      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        size="lg"
        title={viewing ? viewing.name : 'Staff Profile'}
        subtitle={
          viewing
            ? `${ROLE_LABELS[viewing.role] || viewing.role}${viewing.employeeId ? ` · ${viewing.employeeId}` : ''}`
            : ''
        }
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setViewing(null)}>
              Close
            </button>
            {viewing && viewing.role !== 'hospital_admin' && (
              <button
                className="btn btn-primary"
                onClick={() => {
                  const target = viewing;
                  setViewing(null);
                  open(target);
                }}
              >
                <Pencil className="h-4 w-4" /> Edit Staff Profile
              </button>
            )}
          </>
        }
      >
        {viewing && (
          <div className="space-y-5">
            <div>
              <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink-500">
                Personal Information
              </h4>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem label="Full Name" value={viewing.name} />
                <InfoItem label="Gender" value={viewing.gender} />
                <InfoItem label="Date of Birth" value={viewing.dateOfBirth ? fmtDate(viewing.dateOfBirth) : ''} />
                <InfoItem label="Mobile Number" value={viewing.phone} />
                <InfoItem label="Email Address" value={viewing.email} />
                <InfoItem label="Address" value={viewing.address} />
              </dl>
            </div>

            <div className="border-t border-ink-100 pt-4">
              <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink-500">
                Professional Information
              </h4>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem label="Employee ID" value={viewing.employeeId} mono />
                <InfoItem label="Department" value={viewing.department} />
                <InfoItem label="Designation / Job Title" value={viewing.designation} />
                <InfoItem label="Joining Date" value={viewing.joiningDate ? fmtDate(viewing.joiningDate) : ''} />
                <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                    Employment Status
                  </dt>
                  <dd className="mt-1.5">
                    <Badge tone={EMP_STATUS_TONE[viewing.employmentStatus || 'Active'] || 'gray'}>
                      {viewing.employmentStatus || 'Active'}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </div>

            <div className="border-t border-ink-100 pt-4">
              <h4 className="mb-2.5 text-xs font-bold uppercase tracking-wider text-ink-500">
                Account Information
              </h4>
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <InfoItem label="Username (Login Email)" value={viewing.email} />
                <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                    Assigned Role
                  </dt>
                  <dd className="mt-1.5">
                    <Badge tone={ROLE_TONES[viewing.role]}>{ROLE_LABELS[viewing.role]}</Badge>
                  </dd>
                </div>
                <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                    Account Status
                  </dt>
                  <dd className="mt-1.5">
                    <Badge tone={viewing.isActive ? 'green' : 'red'}>
                      {viewing.isActive ? 'Active' : 'Disabled'}
                    </Badge>
                  </dd>
                </div>
                <InfoItem label="Account Created" value={viewing.createdAt ? fmtDateTime(viewing.createdAt) : ''} />
                <InfoItem label="Last Login" value={viewing.lastLoginAt ? fmtDateTime(viewing.lastLoginAt) : 'Never'} />
                <div className="rounded-lg border border-ink-100 bg-ink-50/60 px-3 py-2.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">
                    Two-Factor Auth
                  </dt>
                  <dd className="mt-1.5">
                    <Badge tone={viewing.twoFactor?.enabled ? 'green' : 'gray'}>
                      {viewing.twoFactor?.enabled ? 'Authenticator Enabled' : 'Email OTP'}
                    </Badge>
                  </dd>
                </div>
              </dl>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={!!reset}
        onClose={() => setReset(null)}
        size="sm"
        title={`Reset password for ${reset?.name}`}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setReset(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={doReset}>
              Reset password
            </button>
          </>
        }
      >
        <Input
          label="New password"
          value={newPass}
          onChange={(e) => setNewPass(e.target.value)}
          hint="Share this with the staff member; they can change it from their profile."
        />
      </Modal>

      <Modal
        open={!!reset2faTarget}
        onClose={() => setReset2faTarget(null)}
        size="sm"
        title={`Reset 2FA for ${reset2faTarget?.name}`}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setReset2faTarget(null)}>
              Cancel
            </button>
            <button className="btn btn-danger" onClick={doReset2fa} disabled={resetting2fa}>
              {resetting2fa && <Spinner className="h-4 w-4 text-white" />}
              Reset 2FA
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <Note tone="amber">
            Only reset 2FA if this staff member lost both their authenticator device and backup recovery codes. Standard Email OTP verification will be restored.
          </Note>
          <Input
            label="Your Hospital Admin password"
            type="password"
            value={adminPwFor2fa}
            onChange={(e) => setAdminPwFor2fa(e.target.value)}
            placeholder="Confirm your password"
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        onConfirm={remove}
        danger
        title="Delete account?"
        confirmText="Delete"
        message={`Delete ${del?.name}'s account? Their past work stays in the records. Consider disabling the account instead.`}
      />
    </>
  );
}
