import { useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, Input, PageHeader, Spinner } from '../../components/ui';
import { money } from '../../utils/format';
import {
  validateGeneralName,
  validateAddressLine1,
  validateAddressLine2,
  validateMobile,
  validateEmail,
  validateQuantity,
  handleNumericKeyDown,
  sanitizeDigits,
} from '../../utils/validation';

const EMPTY = {
  name: '',
  contactPerson: '',
  phone: '',
  email: '',
  addressLine1: '',
  addressLine2: '',
  gstNumber: '',
  drugLicense: '',
  paymentTerms: '30 days credit',
  leadTimeDays: 3,
};

export default function Suppliers() {
  const { data, loading, reload } = useFetch('/suppliers');
  const [editing, setEditing] = useState(null);
  const [f, setF] = useState(EMPTY);
  const [errors, setErrors] = useState({});
  const [touched, setTouched] = useState({});
  const [saving, setSaving] = useState(false);
  const [del, setDel] = useState(null);

  const open = (s) => {
    setEditing(s || {});
    setErrors({});
    setTouched({});
    setF(
      s
        ? {
            ...EMPTY,
            ...s,
            addressLine1: s.addressLine1 || s.address || '',
            addressLine2: s.addressLine2 || '',
          }
        : EMPTY
    );
  };

  const validateField = (field, val) => {
    let err = '';
    switch (field) {
      case 'name':
        err = validateGeneralName(val, 'Supplier name', { required: true, max: 100 });
        break;
      case 'phone':
        err = validateMobile(val, 'Phone number', { required: true });
        break;
      case 'email':
        err = val ? validateEmail(val, 'Email', { required: false }) : '';
        break;
      case 'addressLine1':
        err = validateAddressLine1(val, 'Address Line 1', { required: true, max: 150 });
        break;
      case 'addressLine2':
        err = validateAddressLine2(val, 'Address Line 2', { max: 150 });
        break;
      case 'leadTimeDays':
        err = validateQuantity(val, 'Lead time (days)', { required: true, min: 0, integer: true });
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
    if (k === 'phone') val = sanitizeDigits(val).slice(0, 10);
    if (k === 'leadTimeDays') val = sanitizeDigits(val);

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

  const save = async () => {
    const er = {};
    const e1 = validateField('name', f.name); if (e1) er.name = e1;
    const e2 = validateField('phone', f.phone); if (e2) er.phone = e2;
    const e3 = validateField('email', f.email); if (e3) er.email = e3;
    const e4 = validateField('addressLine1', f.addressLine1); if (e4) er.addressLine1 = e4;
    const e5 = validateField('addressLine2', f.addressLine2); if (e5) er.addressLine2 = e5;
    const e6 = validateField('leadTimeDays', f.leadTimeDays); if (e6) er.leadTimeDays = e6;

    setTouched({ name: true, phone: true, email: true, addressLine1: true, addressLine2: true, leadTimeDays: true });
    setErrors(er);

    if (Object.keys(er).length) {
      toast.error('Please fix the validation errors before saving supplier');
      return;
    }

    setSaving(true);
    try {
      const fullAddress = [f.addressLine1?.trim(), f.addressLine2?.trim()].filter(Boolean).join(', ');
      const body = {
        ...f,
        name: f.name.trim(),
        contactPerson: f.contactPerson?.trim() || undefined,
        phone: f.phone.trim(),
        email: f.email?.trim() || undefined,
        addressLine1: f.addressLine1.trim(),
        addressLine2: f.addressLine2?.trim() || '',
        address: fullAddress,
        leadTimeDays: Number(f.leadTimeDays),
      };

      if (editing._id) {
        await api.put(`/suppliers/${editing._id}`, body);
      } else {
        await api.post('/suppliers', body);
      }

      toast.success(editing._id ? 'Supplier updated' : 'Supplier added');
      setEditing(null);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    try {
      const r = await api.delete(`/suppliers/${del._id}`);
      toast.success(r.data.message);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
    setDel(null);
  };

  const columns = [
    {
      key: 'name',
      header: 'Supplier',
      accessor: (s) => `${s.name} ${s.contactPerson || ''}`,
      cell: (s) => (
        <div>
          <p className="font-semibold text-ink-900">{s.name}</p>
          <p className="text-xs text-ink-500">{s.contactPerson || '-'}</p>
        </div>
      ),
    },
    {
      key: 'phone',
      header: 'Contact',
      accessor: (s) => `${s.phone} ${s.email || ''}`,
      cell: (s) => (
        <div>
          {s.phone}
          <p className="text-xs text-ink-500">{s.email || '-'}</p>
        </div>
      ),
    },
    {
      key: 'address',
      header: 'Address',
      cell: (s) => (
        <div className="max-w-xs text-xs truncate" title={s.addressLine1 || s.address}>
          {s.addressLine1 || s.address || '-'}
        </div>
      ),
    },
    {
      key: 'gstNumber',
      header: 'GSTIN / licence',
      accessor: (s) => `${s.gstNumber || ''} ${s.drugLicense || ''}`,
      cell: (s) => (
        <div className="text-xs">
          {s.gstNumber || '-'}
          <p className="text-ink-500">{s.drugLicense || ''}</p>
        </div>
      ),
    },
    { key: 'leadTimeDays', header: 'Lead time', align: 'right', cell: (s) => `${s.leadTimeDays} days` },
    { key: 'orders', header: 'Orders', align: 'right' },
    { key: 'totalSpent', header: 'Purchased', align: 'right', cell: (s) => money(s.totalSpent) },
    {
      key: 'isActive',
      header: 'Status',
      accessor: (s) => (s.isActive ? 'Active' : 'Inactive'),
      cell: (s) => <Badge tone={s.isActive ? 'green' : 'gray'}>{s.isActive ? 'Active' : 'Inactive'}</Badge>,
    },
    {
      key: 'a',
      header: '',
      sortable: false,
      noExport: true,
      cell: (s) => (
        <div className="flex justify-end gap-1">
          <button className="btn btn-ghost btn-sm" onClick={() => open(s)}>
            <Pencil className="h-4 w-4" />
          </button>
          <button className="btn btn-ghost btn-sm text-red-600" onClick={() => setDel(s)}>
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Suppliers"
        subtitle="Distributors you buy from. Lead time is used by the AI to decide when to reorder."
        actions={
          <button className="btn btn-primary" onClick={() => open()}>
            <Plus className="h-4 w-4" /> Add supplier
          </button>
        }
      />

      <DataTable
        columns={columns}
        rows={data || []}
        loading={loading}
        exportName="suppliers"
        emptyTitle="No suppliers yet"
        emptyText="Add the distributors you buy medicines from."
        emptyAction={
          <button className="btn btn-primary btn-sm" onClick={() => open()}>
            Add supplier
          </button>
        }
      />

      <Modal
        open={!!editing}
        onClose={() => setEditing(null)}
        size="lg"
        title={editing?._id ? 'Edit supplier' : 'Add supplier'}
        footer={
          <>
            <button className="btn btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
            <button className="btn btn-primary" onClick={save} disabled={saving}>
              {saving && <Spinner className="h-4 w-4 text-white" />}Save supplier
            </button>
          </>
        }
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Input
            label="Supplier name *"
            value={f.name}
            error={errors.name}
            placeholder="e.g. Apex Pharma Distributors"
            onChange={set('name')}
            onBlur={() => handleBlur('name', f.name)}
            maxLength={100}
          />

          <Input
            label="Contact person"
            value={f.contactPerson}
            placeholder="e.g. Rajesh Kumar"
            onChange={set('contactPerson')}
            maxLength={50}
          />

          <Input
            label="Phone (10 digits) *"
            value={f.phone}
            error={errors.phone}
            placeholder="10-digit mobile number"
            onKeyDown={handleNumericKeyDown}
            onChange={set('phone')}
            onBlur={() => handleBlur('phone', f.phone)}
            maxLength={10}
          />

          <Input
            label="Email"
            type="email"
            value={f.email}
            error={errors.email}
            placeholder="supplier@pharma.com"
            onChange={set('email')}
            onBlur={() => handleBlur('email', f.email)}
          />

          {/* Address Line 1 (Required) */}
          <Input
            className="sm:col-span-2"
            label="Address Line 1 *"
            placeholder="Building / Warehouse No., Street Name, Industrial Area"
            value={f.addressLine1}
            error={errors.addressLine1}
            onChange={set('addressLine1')}
            onBlur={() => handleBlur('addressLine1', f.addressLine1)}
            maxLength={150}
          />

          {/* Address Line 2 (Optional) */}
          <Input
            className="sm:col-span-2"
            label="Address Line 2 (Optional)"
            placeholder="Landmark, Complex, Phase"
            value={f.addressLine2}
            error={errors.addressLine2}
            onChange={set('addressLine2')}
            onBlur={() => handleBlur('addressLine2', f.addressLine2)}
            maxLength={150}
          />

          <Input label="GST number" value={f.gstNumber} placeholder="GSTIN" onChange={set('gstNumber')} maxLength={20} />
          <Input label="Drug licence no." value={f.drugLicense} placeholder="Licence number" onChange={set('drugLicense')} maxLength={50} />
          <Input label="Payment terms" value={f.paymentTerms} placeholder="e.g. 30 days credit" onChange={set('paymentTerms')} />

          <Input
            label="Delivery lead time (days) *"
            value={f.leadTimeDays}
            error={errors.leadTimeDays}
            placeholder="e.g. 3"
            onKeyDown={handleNumericKeyDown}
            onChange={set('leadTimeDays')}
            onBlur={() => handleBlur('leadTimeDays', f.leadTimeDays)}
          />
        </div>
      </Modal>

      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        onConfirm={remove}
        danger
        title="Delete supplier?"
        confirmText="Delete"
        message={`Delete “${del?.name}”? Suppliers with purchase history are marked inactive instead.`}
      />
    </>
  );
}
