import { useMemo, useState } from 'react';
import { Pencil, Plus, ShieldCheck, ShieldX, Lock } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Input, Note, PageHeader, PageLoader, SearchableSelect, Select, Spinner, Textarea } from '../../components/ui';
import { BLOOD_COMPONENTS, BLOOD_GROUPS, fmtDate, toInputDate } from '../../utils/format';
import { handleNumericKeyDown, validateQuantity, validateDate } from '../../utils/validation';

const SHELF = { 'Whole Blood': 35, 'Packed Red Cells': 42, Platelets: 5, 'Fresh Frozen Plasma': 365, Cryoprecipitate: 365 };
const STATUS_TONE = { available: 'green', reserved: 'blue', dispatched: 'purple', quarantined: 'amber', disposed: 'gray' };
const SCREEN_TONE = { passed: 'green', failed: 'red', pending: 'amber' };
const TILE = { ok: 'border-success-200 bg-success-50/70 text-success-700', low: 'border-warning-200 bg-warning-50/80 text-warning-700', out: 'border-danger-200 bg-danger-50/80 text-danger-700' };
const EMPTY = { unitNumber: '', bloodGroup: 'O+', component: 'Whole Blood', volumeMl: 350, collectionDate: toInputDate(new Date()), expiryDate: '', donorRef: '', storageLocation: '', screeningStatus: 'pending', screeningNotes: '' };

export default function BloodInventory() {
  const { isBlood } = useAuth();
  const [filters, setFilters] = useState({ status: '', bloodGroup: '', component: '', expiring: '' });
  const [search, setSearch] = useState('');
  const params = useMemo(() => ({ ...Object.fromEntries(Object.entries(filters).filter(([, v]) => v)), ...(search ? { search } : {}) }), [filters, search]);
  const sum = useFetch('/blood/summary');
  const units = useFetch('/blood/units', params);
  const [form, setForm] = useState(null); // add / edit
  const [errors, setErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [screen, setScreen] = useState(null);
  const [quar, setQuar] = useState(null);
  const reloadAll = () => { sum.reload(); units.reload(); };

  const openAdd = () => { setForm({ ...EMPTY }); setErrors({}); };
  const openEdit = (u) => { setForm({ _id: u._id, unitNumber: u.unitNumber, bloodGroup: u.bloodGroup, component: u.component, volumeMl: u.volumeMl, collectionDate: toInputDate(u.collectionDate), expiryDate: toInputDate(u.expiryDate), donorRef: u.donorRef || '', storageLocation: u.storageLocation || '' }); setErrors({}); };
  const autoExpiry = form && !form.expiryDate ? toInputDate(new Date(form.collectionDate || Date.now()).getTime() + SHELF[form.component] * 86400000) : '';

  const save = async () => {
    const er = {};
    if (!form._id) {
      if (!form.unitNumber?.trim()) er.unitNumber = 'Unit / bag number is required';
      else if (!/^[A-Za-z0-9-]+$/.test(form.unitNumber.trim())) er.unitNumber = 'Unit number can only contain letters, numbers, and hyphens';
      const colErr = validateDate(form.collectionDate, 'Collection date', { required: true, notInFuture: true });
      if (colErr) er.collectionDate = colErr;
      if (form.expiryDate && form.collectionDate && form.expiryDate <= form.collectionDate) er.expiryDate = 'Expiry date must be after collection date';
    } else {
      if (form.expiryDate && form.collectionDate && form.expiryDate <= form.collectionDate) er.expiryDate = 'Expiry date must be after collection date';
    }
    const volErr = validateQuantity(form.volumeMl, 'Volume (ml)', { required: true, min: 1, integer: true });
    if (volErr) er.volumeMl = volErr;
    setErrors(er);
    if (Object.keys(er).length) return;
    setSaving(true);
    try {
      if (form._id) { await api.put(`/blood/units/${form._id}`, { component: form.component, volumeMl: form.volumeMl, donorRef: form.donorRef, storageLocation: form.storageLocation, expiryDate: form.expiryDate }); toast.success('Unit updated'); }
      else { const r = await api.post('/blood/units', form); toast.success(r.data.message); }
      setForm(null); reloadAll();
    } catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const saveScreen = async () => {
    setSaving(true);
    try { const r = await api.post(`/blood/units/${screen.u._id}/screening`, { status: screen.status, notes: screen.notes }); toast.success(r.data.message); setScreen(null); reloadAll(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };
  const saveQuar = async () => {
    setSaving(true);
    try { const r = await api.post(`/blood/units/${quar.u._id}/quarantine`, { reason: quar.reason, note: quar.note }); toast.success(r.data.message); setQuar(null); reloadAll(); }
    catch (e) { toast.error(errMsg(e)); } finally { setSaving(false); }
  };

  const columns = [
    { key: 'unitNumber', header: 'Unit / bag', cell: (u) => <div><p className="font-semibold">{u.unitNumber}</p>{u.source?.hospitalName && <p className="text-xs text-ink-500">From {u.source.hospitalName}</p>}</div> },
    { key: 'bloodGroup', header: 'Group', cell: (u) => <Badge tone="red">{u.bloodGroup}</Badge> },
    { key: 'component', header: 'Component', accessor: (u) => `${u.component} ${u.volumeMl} ml` , cell: (u) => <div>{u.component}<p className="text-xs text-ink-500">{u.volumeMl} ml</p></div> },
    { key: 'collectionDate', header: 'Collected', accessor: (u) => u.collectionDate, cell: (u) => fmtDate(u.collectionDate) },
    { key: 'expiryDate', header: 'Expiry', accessor: (u) => u.expiryDate, cell: (u) => <div>{fmtDate(u.expiryDate)}<p className={`text-xs ${u.expired ? 'font-semibold text-red-600' : u.nearExpiry ? 'text-amber-600' : 'text-ink-500'}`}>{u.expired ? 'Expired' : `${u.daysLeft} day(s) left`}</p></div> },
    { key: 'screening', header: 'Screening', accessor: (u) => u.screening?.status, cell: (u) => <div><Badge tone={SCREEN_TONE[u.screening?.status]}>{u.screening?.status}</Badge>{u.screening?.verifiedBy?.name && <p className="mt-0.5 text-xs text-ink-500">by {u.screening.verifiedBy.name}</p>}</div> },
    { key: 'status', header: 'Status', cell: (u) => <Badge tone={STATUS_TONE[u.status]}>{u.status}</Badge> },
    { key: 'storageLocation', header: 'Storage', cell: (u) => u.storageLocation || '-' },
    ...(isBlood ? [{ key: 'a', header: '', sortable: false, noExport: true, cell: (u) => !['dispatched', 'disposed'].includes(u.status) && (
      <div className="flex justify-end gap-1">
        {u.status !== 'reserved' && <button className="btn btn-ghost btn-sm" title="Record screening" onClick={() => setScreen({ u, status: 'passed', notes: '' })}><ShieldCheck className="h-4 w-4" /></button>}
        <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => openEdit(u)}><Pencil className="h-4 w-4" /></button>
        {u.status !== 'reserved' && <button className="btn btn-ghost btn-sm text-red-600" title="Quarantine and report for disposal" onClick={() => setQuar({ u, reason: 'unsuitable', note: '' })}><Lock className="h-4 w-4" /></button>}
      </div>) }] : []),
  ];

  const s = sum.data;
  const set = (k) => (e) => setFilters({ ...filters, [k]: e.target.value });

  return (
    <>
      <PageHeader title="Blood inventory" subtitle={isBlood ? 'Units, screening records and quarantine for your hospital.' : 'Read-only summary of your hospital blood bank. Disposals are approved under Approvals.'}
        actions={isBlood && <button className="btn btn-primary" onClick={openAdd}><Plus className="h-4 w-4" /> Add blood unit</button>} />
      <div className="mb-5"><Note tone="amber">Clinical suitability, compatibility, testing and release decisions must follow your blood bank's established protocols and be made by qualified blood bank professionals. This system only records them.</Note></div>

      {sum.loading || !s ? <PageLoader /> : (
        <>
          <div className="mb-3 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
            {s.groups.map((g) => (
              <div key={g.group} className={`rounded-lg border p-3 text-center tabular-nums ${TILE[g.status]}`}><p className="text-lg font-bold tracking-tight">{g.group}</p><p className="text-lg font-bold">{g.available}</p><p className="text-[11px] font-semibold opacity-80">available</p></div>
            ))}
          </div>
          <p className="mb-3 text-xs text-ink-500 tabular-nums">Total available: <b className="text-ink-800">{s.totalAvailable}</b> · low-stock threshold {s.threshold} per group · {Object.entries(s.byStatus).map(([k, v]) => `${v} ${k}`).join(', ')}</p>
          <div className="card mb-5 overflow-x-auto">
            <table className="w-full text-sm tabular-nums"><thead><tr><th className="th">Group</th>{s.components.map((c) => <th key={c} className="th text-right">{c}</th>)}<th className="th text-right">Total</th></tr></thead>
              <tbody>{s.groups.map((g) => <tr key={g.group} className="transition-colors hover:bg-brand-50/30"><td className="td font-bold text-ink-900">{g.group}</td>{s.components.map((c) => <td key={c} className="td text-right">{g.components[c] || 0}</td>)}<td className="td text-right font-bold text-ink-900">{g.available}</td></tr>)}</tbody></table>
          </div>
        </>
      )}

      <DataTable columns={columns} rows={units.data || []} loading={units.loading} exportName="blood-units" initialSort={{ key: 'expiryDate', dir: 'asc' }}
        searchPlaceholder="Filter this list…"
        toolbar={<div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
          <input className="input w-full sm:!w-44" placeholder="Unit or donor code" value={search} onChange={(e) => setSearch(e.target.value)} />
          <select className="input w-full sm:!w-36" value={filters.status} onChange={set('status')}><option value="">All status</option>{['available', 'reserved', 'dispatched', 'quarantined', 'disposed'].map((x) => <option key={x}>{x}</option>)}</select>
          <select className="input w-full sm:!w-28" value={filters.bloodGroup} onChange={set('bloodGroup')}><option value="">All groups</option>{BLOOD_GROUPS.map((x) => <option key={x}>{x}</option>)}</select>
          <select className="input w-full sm:!w-44" value={filters.component} onChange={set('component')}><option value="">All components</option>{BLOOD_COMPONENTS.map((x) => <option key={x}>{x}</option>)}</select>
          <label className="flex items-center gap-1.5 text-sm text-ink-700 py-1"><input type="checkbox" checked={filters.expiring === 'true'} onChange={(e) => setFilters({ ...filters, expiring: e.target.checked ? 'true' : '' })} /> Expiring soon</label>
        </div>}
        emptyTitle="No blood units found" emptyText="Add a unit or change the filters." />

      <Modal open={!!form} onClose={() => setForm(null)} title={form?._id ? `Edit unit ${form.unitNumber}` : 'Add blood unit'} subtitle={form?._id ? undefined : 'A unit becomes available only after screening has passed; otherwise it is held in quarantine.'}
        footer={<><button className="btn btn-outline" onClick={() => setForm(null)}>Cancel</button><button className="btn btn-primary" onClick={save} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Save</button></>}>
        {form && <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Unit / bag number *" value={form.unitNumber} disabled={!!form._id} error={errors.unitNumber} onChange={(e) => setForm({ ...form, unitNumber: e.target.value.toUpperCase() })} maxLength={30} placeholder="e.g. WB-2024-001" />
          <SearchableSelect label="Blood group *" value={form.bloodGroup} disabled={!!form._id} options={BLOOD_GROUPS} onChange={(val) => setForm({ ...form, bloodGroup: val })} />
          <SearchableSelect label="Component" value={form.component} options={BLOOD_COMPONENTS} onChange={(val) => setForm({ ...form, component: val })} />
          <Input label="Volume (ml) *" value={form.volumeMl} error={errors.volumeMl} onKeyDown={handleNumericKeyDown} onChange={(e) => setForm({ ...form, volumeMl: e.target.value })} placeholder="e.g. 350" />
          <Input label="Collection date *" type="date" max={toInputDate(new Date())} value={form.collectionDate} disabled={!!form._id} error={errors.collectionDate} onChange={(e) => setForm({ ...form, collectionDate: e.target.value })} />
          <Input label="Expiry date" type="date" value={form.expiryDate} error={errors.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} hint={!form._id && autoExpiry ? `Left empty = ${autoExpiry} (${SHELF[form.component]}-day shelf life)` : undefined} />
          <Input label="Donor code (anonymised)" value={form.donorRef} onChange={(e) => setForm({ ...form, donorRef: e.target.value })} hint="Do not enter donor names." maxLength={50} />
          <Input label="Storage location" value={form.storageLocation} onChange={(e) => setForm({ ...form, storageLocation: e.target.value })} maxLength={50} placeholder="e.g. Refrigerator 1, Shelf B" />
          {!form._id && <>
            <SearchableSelect label="Screening result" value={form.screeningStatus} options={[{ value: 'pending', label: 'Pending (hold in quarantine)' }, { value: 'passed', label: 'Passed' }, { value: 'failed', label: 'Failed' }]} onChange={(val) => setForm({ ...form, screeningStatus: val })} />
            <Input label="Screening notes" value={form.screeningNotes} onChange={(e) => setForm({ ...form, screeningNotes: e.target.value })} maxLength={200} />
          </>}
        </div>}
      </Modal>

      <Modal open={!!screen} onClose={() => setScreen(null)} size="sm" title={`Screening: ${screen?.u.unitNumber}`}
        footer={<><button className="btn btn-outline" onClick={() => setScreen(null)}>Cancel</button><button className="btn btn-primary" onClick={saveScreen} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Record</button></>}>
        {screen && <div className="space-y-4">
          <Select label="Result" value={screen.status} onChange={(e) => setScreen({ ...screen, status: e.target.value })}><option value="passed">Passed (unit becomes available)</option><option value="failed">Failed (quarantine + disposal report)</option></Select>
          <Textarea label="Notes" value={screen.notes} onChange={(e) => setScreen({ ...screen, notes: e.target.value })} />
          <p className="flex items-center gap-1.5 text-xs text-ink-500"><ShieldX className="h-3.5 w-3.5" /> Record only what was verified under your protocols.</p>
        </div>}
      </Modal>

      <Modal open={!!quar} onClose={() => setQuar(null)} size="sm" title={`Quarantine ${quar?.u.unitNumber}`} subtitle="The unit is held back and sent to the Hospital Admin, who finalises disposal."
        footer={<><button className="btn btn-outline" onClick={() => setQuar(null)}>Cancel</button><button className="btn btn-danger" onClick={saveQuar} disabled={saving}>{saving && <Spinner className="h-4 w-4 text-white" />}Quarantine & report</button></>}>
        {quar && <div className="space-y-4">
          <Select label="Reason" value={quar.reason} onChange={(e) => setQuar({ ...quar, reason: e.target.value })}>{[['unsuitable', 'Unsuitable'], ['damaged', 'Damaged'], ['expired', 'Expired'], ['failed_screening', 'Failed screening'], ['other', 'Other']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
          <Textarea label="Note" value={quar.note} onChange={(e) => setQuar({ ...quar, note: e.target.value })} />
        </div>}
      </Modal>
    </>
  );
}
