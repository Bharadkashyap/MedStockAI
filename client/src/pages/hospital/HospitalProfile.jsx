import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { Badge, Checkbox, Input, PageHeader, PageLoader, SearchableSelect, Spinner } from '../../components/ui';
import StateCitySelect from '../../components/StateCitySelect';
import { fmtDate } from '../../utils/format';
import {
  validateGeneralName,
  validateAddressLine1,
  validateAddressLine2,
  validatePinCode,
  validateMobile,
  validateEmail,
  handleNumericKeyDown,
  sanitizeDigits,
} from '../../utils/validation';

export const HOSPITAL_TYPES = ['Government', 'Private', 'Trust / Charitable', 'Medical College', 'Clinic / Nursing home'];

export default function HospitalProfile() {
  const { data, loading, reload } = useFetch('/hospital');
  const [f, setF] = useState(null);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) {
      setF({
        ...data,
        addressLine1: data.addressLine1 || data.address || '',
        addressLine2: data.addressLine2 || '',
        departments: (data.departments || []).map((d) => ({
          name: d.name,
          headName: d.headName || '',
          phone: d.phone || '',
        })),
      });
    }
  }, [data]);

  if (loading || !f) return <PageLoader />;

  const validateField = (field, val) => {
    let err = '';
    switch (field) {
      case 'name':
        err = validateGeneralName(val, 'Hospital name', { required: true, max: 100 });
        break;
      case 'addressLine1':
        err = validateAddressLine1(val, 'Address Line 1', { required: true, max: 150 });
        break;
      case 'addressLine2':
        err = validateAddressLine2(val, 'Address Line 2', { max: 150 });
        break;
      case 'pincode':
        err = val ? validatePinCode(val, 'Pincode', { required: false }) : '';
        break;
      case 'phone':
        err = val ? validateMobile(val, 'Phone', { required: false }) : '';
        break;
      case 'email':
        err = val ? validateEmail(val, 'Email', { required: false }) : '';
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

  const set = (k) => (e) => {
    let val = e.target.value;
    if (k === 'pincode') val = sanitizeDigits(val).slice(0, 6);
    if (k === 'phone') val = sanitizeDigits(val).slice(0, 10);

    const updated = { ...f, [k]: val };
    setF(updated);
    if (touched[k]) {
      validateField(k, val);
    }
  };

  const handleBlur = (field, val) => {
    setTouched((prev) => ({ ...prev, [field]: true }));
    validateField(field, val);
  };

  const setDept = (i, k, v) =>
    setF({ ...f, departments: f.departments.map((d, j) => (j === i ? { ...d, [k]: v } : d)) });

  const save = async () => {
    const er = {};
    const e1 = validateField('name', f.name); if (e1) er.name = e1;
    const e2 = validateField('addressLine1', f.addressLine1); if (e2) er.addressLine1 = e2;
    const e3 = validateField('addressLine2', f.addressLine2); if (e3) er.addressLine2 = e3;
    const e4 = validateField('pincode', f.pincode); if (e4) er.pincode = e4;
    const e5 = validateField('phone', f.phone); if (e5) er.phone = e5;
    const e6 = validateField('email', f.email); if (e6) er.email = e6;

    setTouched({ name: true, addressLine1: true, addressLine2: true, pincode: true, phone: true, email: true });
    setErrors(er);

    if (Object.keys(er).length) {
      toast.error('Please fix the validation errors before saving');
      return;
    }

    setSaving(true);
    try {
      const {
        name,
        registrationNumber,
        type,
        addressLine1,
        addressLine2,
        city,
        state,
        pincode,
        phone,
        email,
        hasBloodBank,
        departments,
      } = f;

      const fullAddress = [addressLine1?.trim(), addressLine2?.trim()].filter(Boolean).join(', ');

      await api.put('/hospital', {
        name: name?.trim(),
        registrationNumber: registrationNumber?.trim() || undefined,
        type,
        addressLine1: addressLine1?.trim(),
        addressLine2: addressLine2?.trim() || '',
        address: fullAddress,
        city,
        state,
        pincode: pincode?.trim() || undefined,
        phone: phone?.trim() || undefined,
        email: email?.trim() || undefined,
        hasBloodBank,
        departments,
      });

      toast.success('Hospital profile saved');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const tone = { approved: 'green', pending: 'amber', suspended: 'red', deactivated: 'gray', rejected: 'red' }[f.status];

  return (
    <>
      <PageHeader
        title="Hospital profile"
        subtitle="Details of your hospital and its departments."
        actions={
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving && <Spinner className="h-4 w-4 text-white" />}Save changes
          </button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <h3 className="mb-4 font-bold text-ink-800">Hospital Details</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              className="sm:col-span-2"
              label="Hospital name *"
              value={f.name || ''}
              error={errors.name}
              onChange={set('name')}
              onBlur={() => handleBlur('name', f.name)}
              maxLength={100}
            />

            <Input
              label="Registration / licence number"
              value={f.registrationNumber || ''}
              onChange={set('registrationNumber')}
              maxLength={50}
            />

            <SearchableSelect
              label="Hospital Type"
              value={f.type || 'Private'}
              options={HOSPITAL_TYPES}
              onChange={(val) => setF({ ...f, type: val })}
            />

            {/* Address Line 1 (Required) */}
            <Input
              className="sm:col-span-2"
              label="Address Line 1 *"
              placeholder="House / Building No., Street Name, Area"
              value={f.addressLine1 || ''}
              error={errors.addressLine1}
              onChange={set('addressLine1')}
              onBlur={() => handleBlur('addressLine1', f.addressLine1)}
              maxLength={150}
            />

            {/* Address Line 2 (Optional) */}
            <Input
              className="sm:col-span-2"
              label="Address Line 2 (Optional)"
              placeholder="Landmark, Apartment, Suite, Floor"
              value={f.addressLine2 || ''}
              error={errors.addressLine2}
              onChange={set('addressLine2')}
              onBlur={() => handleBlur('addressLine2', f.addressLine2)}
              maxLength={150}
            />

            <StateCitySelect
              className="sm:col-span-2"
              state={f.state || ''}
              city={f.city || ''}
              onChange={({ state, city }) => setF((prev) => ({ ...prev, state, city }))}
            />

            <Input
              label="Pincode (6 digits)"
              value={f.pincode || ''}
              error={errors.pincode}
              placeholder="6-digit PIN code"
              onKeyDown={handleNumericKeyDown}
              onChange={set('pincode')}
              onBlur={() => handleBlur('pincode', f.pincode)}
              maxLength={6}
            />

            <Input
              label="Phone (10 digits)"
              value={f.phone || ''}
              error={errors.phone}
              placeholder="10-digit phone number"
              onKeyDown={handleNumericKeyDown}
              onChange={set('phone')}
              onBlur={() => handleBlur('phone', f.phone)}
              maxLength={10}
            />

            <Input
              className="sm:col-span-2"
              label="Email"
              type="email"
              value={f.email || ''}
              error={errors.email}
              placeholder="contact@hospital.org"
              onChange={set('email')}
              onBlur={() => handleBlur('email', f.email)}
            />

            <div className="sm:col-span-2">
              <Checkbox
                label="This hospital runs a blood bank (other hospitals can request blood from it)"
                checked={!!f.hasBloodBank}
                onChange={(e) => setF({ ...f, hasBloodBank: e.target.checked })}
              />
            </div>
          </div>
        </div>

        <div className="card h-fit p-5">
          <h3 className="mb-4 font-bold text-ink-800">Registration</h3>
          <dl className="space-y-3 text-sm">
            <div className="flex justify-between">
              <dt className="text-ink-500">Hospital code</dt>
              <dd className="font-bold">{f.code}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-500">Status</dt>
              <dd><Badge tone={tone}>{f.status}</Badge></dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-500">Approved on</dt>
              <dd>{fmtDate(f.approvedAt)}</dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-ink-500">Active users</dt>
              <dd className="font-bold">{f.activeUsers}</dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-ink-500">The code and status are managed by the Super Admin.</p>
        </div>

        {/* Departments */}
        <div className="card p-5 xl:col-span-3">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-ink-800">Departments</h3>
            <button
              className="btn btn-outline btn-sm"
              onClick={() => setF({ ...f, departments: [...f.departments, { name: '', headName: '', phone: '' }] })}
            >
              <Plus className="h-4 w-4" /> Add department
            </button>
          </div>
          {f.departments.length === 0 ? (
            <p className="text-sm text-ink-500">No departments yet.</p>
          ) : (
            <div className="space-y-3">
              {f.departments.map((d, i) => (
                <div key={i} className="grid items-end gap-3 sm:grid-cols-[1.2fr_1.2fr_1fr_auto]">
                  <Input
                    label={i === 0 ? 'Department' : undefined}
                    placeholder="e.g. Emergency / Cardiology"
                    value={d.name}
                    onChange={(e) => setDept(i, 'name', e.target.value)}
                  />
                  <Input
                    label={i === 0 ? 'Head of department' : undefined}
                    placeholder="e.g. Dr. Sharma"
                    value={d.headName}
                    onChange={(e) => setDept(i, 'headName', e.target.value)}
                  />
                  <Input
                    label={i === 0 ? 'Phone' : undefined}
                    placeholder="Phone number"
                    value={d.phone}
                    onKeyDown={handleNumericKeyDown}
                    onChange={(e) => setDept(i, 'phone', sanitizeDigits(e.target.value).slice(0, 10))}
                  />
                  <button
                    className="btn btn-ghost text-red-600"
                    title="Remove"
                    onClick={() => setF({ ...f, departments: f.departments.filter((_, j) => j !== i) })}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
