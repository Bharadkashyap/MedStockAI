import { useState } from 'react';
import { Check, Eye, Pause, Play, Plus, X, Ban } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Input, Note, PageHeader, SearchableSelect, Spinner, Tabs, Textarea, Checkbox } from '../../components/ui';
import StateCitySelect from '../../components/StateCitySelect';
import { fmtDate } from '../../utils/format';
import {
  validateGeneralName,
  validateAddressLine1,
  validateAddressLine2,
  validatePinCode,
  validateMobile,
  validateEmail,
  validatePassword,
  validateFirstName,
  validateLastName,
  handleNumericKeyDown,
  sanitizeDigits,
  sanitizeLetters,
} from '../../utils/validation';

const TONE = { pending: 'amber', approved: 'green', suspended: 'amber', deactivated: 'gray', rejected: 'red' };
const TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];
const EMPTY = {
  hospital: {
    name: '',
    registrationNumber: '',
    type: 'Private',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    pincode: '',
    phone: '',
    email: '',
    hasBloodBank: true,
  },
  admin: {
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    phone: '',
  },
};

export default function Hospitals() {
  const [tab, setTab] = useState('all');
  const { data, loading, reload } = useFetch('/admin/hospitals');
  const [reason, setReason] = useState(null); // { h, status }
  const [text, setText] = useState('');
  const [adding, setAdding] = useState(false);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [saving, setSaving] = useState(false);
  const [detail, setDetail] = useState(null);

  const rows = (data || []).filter((h) => tab === 'all' || h.status === tab);
  const count = (s) => (data || []).filter((h) => h.status === s).length;

  const setStatus = async (h, status, why) => {
    setSaving(true);
    try {
      await api.patch(`/admin/hospitals/${h._id}/status`, { status, reason: why });
      toast.success(`${h.name} is now ${status}`);
      setReason(null);
      setText('');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const act = (h, status) =>
    ['suspended', 'deactivated', 'rejected'].includes(status)
      ? (setReason({ h, status }), setText(''))
      : setStatus(h, status);

  const validateField = (field, val) => {
    let err = '';
    switch (field) {
      case 'hname':
        err = validateGeneralName(val, 'Hospital name', { required: true, max: 100 });
        break;
      case 'haddress1':
        err = validateAddressLine1(val, 'Address Line 1', { required: true, max: 150 });
        break;
      case 'haddress2':
        err = validateAddressLine2(val, 'Address Line 2', { max: 150 });
        break;
      case 'hpincode':
        err = val ? validatePinCode(val, 'Pincode', { required: false }) : '';
        break;
      case 'hphone':
        err = val ? validateMobile(val, 'Hospital phone', { required: false }) : '';
        break;
      case 'hemail':
        err = val ? validateEmail(val, 'Hospital email', { required: false }) : '';
        break;
      case 'afirstName':
        err = validateFirstName(val, { required: true, max: 25 });
        break;
      case 'alastName':
        err = validateLastName(val, { required: true, max: 25 });
        break;
      case 'aemail':
        err = validateEmail(val, 'Admin email', { required: true });
        break;
      case 'apassword':
        err = validatePassword(val, 'Temporary password', { min: 6, required: true });
        break;
      case 'aphone':
        err = val ? validateMobile(val, 'Admin phone', { required: false }) : '';
        break;
      default:
        break;
    }

    setErrors((prev) => {
      const next = { ...prev };
      if (err) next[field] = err;
      else delete next[field];
      return next;
    });
    return err;
  };

  const hs = (k) => (e) => {
    let val = e.target.value;
    if (k === 'phone' || k === 'pincode') {
      val = sanitizeDigits(val);
      if (k === 'pincode') val = val.slice(0, 6);
      if (k === 'phone') val = val.slice(0, 10);
    }
    const updated = { ...f, hospital: { ...f.hospital, [k]: val } };
    setF(updated);
    const fieldMap = { name: 'hname', addressLine1: 'haddress1', addressLine2: 'haddress2', pincode: 'hpincode', phone: 'hphone', email: 'hemail' };
    if (fieldMap[k] && touched[fieldMap[k]]) {
      validateField(fieldMap[k], val);
    }
  };

  const as = (k) => (e) => {
    let val = e.target.value;
    if (k === 'firstName' || k === 'lastName') {
      val = sanitizeLetters(val).slice(0, 25);
    }
    if (k === 'phone') {
      val = sanitizeDigits(val).slice(0, 10);
    }
    const updated = { ...f, admin: { ...f.admin, [k]: val } };
    setF(updated);
    const fieldMap = { firstName: 'afirstName', lastName: 'alastName', email: 'aemail', password: 'apassword', phone: 'aphone' };
    if (fieldMap[k] && touched[fieldMap[k]]) {
      validateField(fieldMap[k], val);
    }
  };

  const handleBlur = (field, val) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    validateField(field, val);
  };

  const create = async () => {
    const er = {};
    const e1 = validateField('hname', f.hospital.name); if (e1) er.hname = e1;
    const e2 = validateField('haddress1', f.hospital.addressLine1); if (e2) er.haddress1 = e2;
    const e3 = validateField('haddress2', f.hospital.addressLine2); if (e3) er.haddress2 = e3;
    const e4 = validateField('hpincode', f.hospital.pincode); if (e4) er.hpincode = e4;
    const e5 = validateField('hphone', f.hospital.phone); if (e5) er.hphone = e5;
    const e6 = validateField('hemail', f.hospital.email); if (e6) er.hemail = e6;
    const e7 = validateField('afirstName', f.admin.firstName); if (e7) er.afirstName = e7;
    const e8 = validateField('alastName', f.admin.lastName); if (e8) er.alastName = e8;
    const e9 = validateField('aemail', f.admin.email); if (e9) er.aemail = e9;
    const e10 = validateField('apassword', f.admin.password); if (e10) er.apassword = e10;
    const e11 = validateField('aphone', f.admin.phone); if (e11) er.aphone = e11;

    setTouched({
      hname: true, haddress1: true, haddress2: true, hpincode: true, hphone: true, hemail: true,
      afirstName: true, alastName: true, aemail: true, apassword: true, aphone: true,
    });
    setErrors(er);

    if (Object.keys(er).length) {
      toast.error('Please fix the validation errors before creating hospital');
      return;
    }

    setSaving(true);
    try {
      const fullAddress = [f.hospital.addressLine1?.trim(), f.hospital.addressLine2?.trim()].filter(Boolean).join(', ');
      const payload = {
        hospital: {
          ...f.hospital,
          name: f.hospital.name.trim(),
          addressLine1: f.hospital.addressLine1.trim(),
          addressLine2: f.hospital.addressLine2?.trim() || '',
          address: fullAddress,
        },
        admin: {
          name: `${f.admin.firstName.trim()} ${f.admin.lastName.trim()}`.trim(),
          email: f.admin.email.trim(),
          password: f.admin.password,
          phone: f.admin.phone?.trim() || undefined,
        },
      };

      await api.post('/admin/hospitals', payload);
      toast.success('Hospital created and approved');
      setAdding(false);
      setF(EMPTY);
      setErrors({});
      setTouched({});
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const open = async (h) => {
    try {
      setDetail((await api.get(`/admin/hospitals/${h._id}`)).data.data);
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const columns = [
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
      header: 'Status',
      cell: (h) => (
        <div>
          <Badge tone={TONE[h.status]}>{h.status}</Badge>
          {h.statusReason && ['suspended', 'deactivated', 'rejected'].includes(h.status) && (
            <p className="mt-0.5 max-w-[180px] truncate text-xs text-ink-500" title={h.statusReason}>
              {h.statusReason}
            </p>
          )}
        </div>
      ),
    },
    { key: 'userCount', header: 'Users', accessor: (h) => h.userCount ?? 0, align: 'right' },
    { key: 'medicines', header: 'Medicines', align: 'right' },
    { key: 'bloodUnits', header: 'Blood units', align: 'right' },
    { key: 'createdAt', header: 'Registered', accessor: (h) => h.createdAt, cell: (h) => fmtDate(h.createdAt) },
    {
      key: 'a',
      header: '',
      sortable: false,
      noExport: true,
      cell: (h) => (
        <div className="flex justify-end gap-1">
          <button className="btn btn-ghost btn-sm" title="Details" onClick={() => open(h)}>
            <Eye className="h-4 w-4" />
          </button>
          {h.status === 'pending' && (
            <>
              <button className="btn btn-primary btn-sm" onClick={() => act(h, 'approved')}>
                <Check className="h-4 w-4" /> Approve
              </button>
              <button className="btn btn-outline btn-sm text-red-600" onClick={() => act(h, 'rejected')}>
                <X className="h-4 w-4" /> Reject
              </button>
            </>
          )}
          {h.status === 'approved' && (
            <>
              <button className="btn btn-outline btn-sm" onClick={() => act(h, 'suspended')}>
                <Pause className="h-4 w-4" /> Suspend
              </button>
              <button className="btn btn-ghost btn-sm text-red-600" title="Deactivate" onClick={() => act(h, 'deactivated')}>
                <Ban className="h-4 w-4" />
              </button>
            </>
          )}
          {h.status === 'suspended' && (
            <>
              <button className="btn btn-primary btn-sm" onClick={() => act(h, 'approved')}>
                <Play className="h-4 w-4" /> Reactivate
              </button>
              <button className="btn btn-ghost btn-sm text-red-600" title="Deactivate" onClick={() => act(h, 'deactivated')}>
                <Ban className="h-4 w-4" />
              </button>
            </>
          )}
          {['deactivated', 'rejected'].includes(h.status) && (
            <button className="btn btn-outline btn-sm" onClick={() => act(h, 'approved')}>
              <Play className="h-4 w-4" /> Approve
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Hospitals"
        subtitle="Approve new registrations and suspend or deactivate hospitals. Users of a suspended hospital cannot log in."
        actions={
          <button
            className="btn btn-primary"
            onClick={() => {
              setF(EMPTY);
              setErrors({});
              setTouched({});
              setAdding(true);
            }}
          >
            <Plus className="h-4 w-4" /> Add hospital
          </button>
        }
      />

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: 'All', count: (data || []).length },
            ...['pending', 'approved', 'suspended', 'deactivated', 'rejected'].map((s) => ({
              value: s,
              label: s[0].toUpperCase() + s.slice(1),
              count: count(s),
            })),
          ]}
        />
      </div>

      <DataTable columns={columns} rows={rows} loading={loading} exportName="hospitals" emptyTitle="No hospitals in this view" />

      {/* Reject / Suspend Modal */}
      <Modal
        open={!!reason}
        onClose={() => setReason(null)}
        size="sm"
        title={`${reason?.status === 'rejected' ? 'Reject' : reason?.status === 'suspended' ? 'Suspend' : 'Deactivate'} ${reason?.h?.name}`}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setReason(null)}>
              Cancel
            </button>
            <button
              className="btn btn-danger"
              disabled={saving || !text.trim()}
              onClick={() => setStatus(reason.h, reason.status, text)}
            >
              {saving && <Spinner className="h-4 w-4 text-white" />}Confirm
            </button>
          </>
        }
      >
        <Textarea label="Reason *" value={text} onChange={(e) => setText(e.target.value)} />
        <p className="mt-2 text-xs text-ink-500">The reason is saved in the audit log and shown to you in this list.</p>
      </Modal>

      {/* Add Hospital Modal */}
      <Modal
        open={adding}
        onClose={() => setAdding(false)}
        size="lg"
        title="Add hospital"
        subtitle="Created hospitals are approved immediately."
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setAdding(false)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={create} disabled={saving}>
              {saving && <Spinner className="h-4 w-4 text-white" />}Create hospital
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            className="sm:col-span-2"
            label="Hospital name *"
            value={f.hospital.name}
            error={errors.hname}
            placeholder="e.g. City General Hospital"
            onChange={hs('name')}
            onBlur={() => handleBlur('hname', f.hospital.name)}
            maxLength={100}
          />

          <Input
            label="Registration number"
            value={f.hospital.registrationNumber}
            placeholder="Registration / Licence No."
            onChange={hs('registrationNumber')}
            maxLength={50}
          />

          <SearchableSelect
            label="Hospital Type"
            value={f.hospital.type}
            options={TYPES}
            onChange={(val) => setF((prev) => ({ ...prev, hospital: { ...prev.hospital, type: val } }))}
          />

          {/* Address Line 1 (Required) */}
          <Input
            className="sm:col-span-2"
            label="Address Line 1 *"
            placeholder="House / Building No., Street Name, Area"
            value={f.hospital.addressLine1}
            error={errors.haddress1}
            onChange={hs('addressLine1')}
            onBlur={() => handleBlur('haddress1', f.hospital.addressLine1)}
            maxLength={150}
          />

          {/* Address Line 2 (Optional) */}
          <Input
            className="sm:col-span-2"
            label="Address Line 2 (Optional)"
            placeholder="Landmark, Suite, Apartment"
            value={f.hospital.addressLine2}
            error={errors.haddress2}
            onChange={hs('addressLine2')}
            onBlur={() => handleBlur('haddress2', f.hospital.addressLine2)}
            maxLength={150}
          />

          <StateCitySelect
            className="sm:col-span-2"
            state={f.hospital.state}
            city={f.hospital.city}
            onChange={({ state, city }) => setF((prev) => ({ ...prev, hospital: { ...prev.hospital, state, city } }))}
          />

          <Input
            label="Pincode (6 digits)"
            value={f.hospital.pincode}
            error={errors.hpincode}
            placeholder="6-digit PIN code"
            onKeyDown={handleNumericKeyDown}
            onChange={hs('pincode')}
            onBlur={() => handleBlur('hpincode', f.hospital.pincode)}
            maxLength={6}
          />

          <Input
            label="Hospital Phone"
            value={f.hospital.phone}
            error={errors.hphone}
            placeholder="10-digit phone"
            onKeyDown={handleNumericKeyDown}
            onChange={hs('phone')}
            onBlur={() => handleBlur('hphone', f.hospital.phone)}
            maxLength={10}
          />

          <Input
            className="sm:col-span-2"
            label="Hospital Email"
            type="email"
            value={f.hospital.email}
            error={errors.hemail}
            placeholder="contact@hospital.org"
            onChange={hs('email')}
            onBlur={() => handleBlur('hemail', f.hospital.email)}
          />

          <div className="sm:col-span-2">
            <Checkbox
              label="This hospital runs a blood bank"
              checked={f.hospital.hasBloodBank}
              onChange={(e) => setF({ ...f, hospital: { ...f.hospital, hasBloodBank: e.target.checked } })}
            />
          </div>

          <div className="sm:col-span-2 border-t border-ink-100 pt-3">
            <p className="font-bold text-ink-800">First Hospital Admin Account</p>
          </div>

          <Input
            label="First Name *"
            value={f.admin.firstName}
            error={errors.afirstName}
            placeholder="Letters only (max 25)"
            onChange={as('firstName')}
            onBlur={() => handleBlur('afirstName', f.admin.firstName)}
            maxLength={25}
          />

          <Input
            label="Last Name *"
            value={f.admin.lastName}
            error={errors.alastName}
            placeholder="Letters only (max 25)"
            onChange={as('lastName')}
            onBlur={() => handleBlur('alastName', f.admin.lastName)}
            maxLength={25}
          />

          <Input
            label="Admin Phone"
            value={f.admin.phone}
            error={errors.aphone}
            placeholder="10-digit mobile"
            onKeyDown={handleNumericKeyDown}
            onChange={as('phone')}
            onBlur={() => handleBlur('aphone', f.admin.phone)}
            maxLength={10}
          />

          <Input
            label="Admin Email *"
            type="email"
            value={f.admin.email}
            error={errors.aemail}
            placeholder="admin@hospital.org"
            onChange={as('email')}
            onBlur={() => handleBlur('aemail', f.admin.email)}
          />

          <Input
            className="sm:col-span-2"
            label="Temporary Password *"
            type="password"
            value={f.admin.password}
            error={errors.apassword}
            hint="At least 6 characters."
            onChange={as('password')}
            onBlur={() => handleBlur('apassword', f.admin.password)}
          />
        </div>
      </Modal>

      {/* Detail Modal */}
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        size="lg"
        title={detail?.name}
        subtitle={detail && `${detail.code} · ${detail.type || ''} · ${detail.city || ''}`}
      >
        {detail && (
          <div className="space-y-4">
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <p>
                <span className="text-ink-500">Status: </span>
                <Badge tone={TONE[detail.status]}>{detail.status}</Badge>
              </p>
              <p>
                <span className="text-ink-500">Registration no: </span>
                <b>{detail.registrationNumber || '-'}</b>
              </p>
              <p>
                <span className="text-ink-500">Phone: </span>
                <b>{detail.phone || '-'}</b>
              </p>
              <p>
                <span className="text-ink-500">Email: </span>
                <b>{detail.email || '-'}</b>
              </p>
              <p className="sm:col-span-2">
                <span className="text-ink-500">Address Line 1: </span>
                <b>{detail.addressLine1 || detail.address || '-'}</b>
              </p>
              {detail.addressLine2 && (
                <p className="sm:col-span-2">
                  <span className="text-ink-500">Address Line 2: </span>
                  <b>{detail.addressLine2}</b>
                </p>
              )}
              <p className="sm:col-span-2">
                <span className="text-ink-500">Location: </span>
                <b>{[detail.city, detail.state, detail.pincode, detail.country].filter(Boolean).join(', ') || '-'}</b>
              </p>
              <p>
                <span className="text-ink-500">Blood bank: </span>
                <b>{detail.hasBloodBank ? 'Yes' : 'No'}</b>
              </p>
              <p>
                <span className="text-ink-500">Departments: </span>
                <b>{detail.departments?.map((d) => d.name).join(', ') || '-'}</b>
              </p>
            </div>
            {detail.statusReason && <Note tone="amber">Reason: {detail.statusReason}</Note>}
            <div className="grid gap-3 rounded-xl border border-ink-100 bg-ink-50/50 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs text-ink-500">Total Registered Users</p>
                <p className="text-lg font-extrabold text-ink-900">{detail.userCount ?? 0}</p>
              </div>
              <div>
                <p className="text-xs text-ink-500">Active Accounts</p>
                <p className="text-lg font-extrabold text-teal-700">{detail.activeUserCount ?? 0}</p>
              </div>
            </div>
            <Note tone="blue">
              Individual hospital employee names, emails, phones, and staff roles are restricted to this hospital&apos;s administrator.
            </Note>
          </div>
        )}
      </Modal>
    </>
  );
}
