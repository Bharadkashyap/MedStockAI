import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Phone, Search, Send } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Input, Select, Spinner, Textarea } from '../../components/ui';
import { BLOOD_COMPONENTS, BLOOD_GROUPS, PageHeaderLite, fmtDate, num } from './networkShared';

// /network = medicine search (Pharmacist, Hospital Admin); /blood/network = blood search (Blood Bank Staff, Hospital Admin)
export default function Network() {
  const isBlood = useLocation().pathname.startsWith('/blood');
  return isBlood ? <BloodSearch /> : <MedicineSearch />;
}

function Directory() {
  const { data } = useFetch('/network/hospitals');
  if (!data?.length) return null;
  return (
    <div className="card mt-6 p-5">
      <h3 className="mb-3 font-bold text-ink-900">Partner hospitals</h3>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {data.map((h) => (
          <div key={h._id} className="rounded-lg border border-ink-100 p-3 text-sm">
            <p className="font-semibold">{h.name}</p>
            <p className="text-xs text-ink-500">{h.city} · {h.code}</p>
            {h.phone && <p className="mt-1 flex items-center gap-1 text-ink-700"><Phone className="h-3.5 w-3.5" /> {h.phone}</p>}
            {!h.hasBloodBank && <Badge className="mt-1">No blood bank</Badge>}
          </div>
        ))}
      </div>
    </div>
  );
}

const URG = [['routine', 'Routine'], ['urgent', 'Urgent'], ['emergency', 'Emergency']];

function RequestModal({ target, onClose }) {
  const nav = useNavigate();
  const [f, setF] = useState({ quantity: 1, urgency: 'routine', requiredBy: '', note: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (target) setF({ quantity: 1, urgency: 'routine', requiredBy: '', note: '' }); }, [target]);
  if (!target) return null;
  const blood = target.kind === 'blood';
  const max = target.available;
  const send = async () => {
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1) return toast.error('Enter a whole number above 0');
    setBusy(true);
    try {
      const body = { type: blood ? 'blood' : 'medicine', toHospital: target.hospital._id, urgency: f.urgency, requiredBy: f.requiredBy || undefined, note: f.note || undefined };
      if (blood) body.blood = { bloodGroup: target.bloodGroup, component: target.component, units: q };
      else body.medicine = { donorMedicine: target.medicineId, quantity: q };
      const r = await api.post('/requests', body);
      toast.success(r.data.message);
      onClose();
      nav('/requests?box=outgoing');
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <Modal open onClose={onClose} size="sm" title={blood ? `Request ${target.bloodGroup} ${target.component}` : `Request ${target.name}${target.strength ? ' ' + target.strength : ''}`} subtitle={`From ${target.hospital.name} · ${num(max)} ${blood ? 'unit(s)' : target.unit + '(s)'} available`}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" onClick={send} disabled={busy}>{busy ? <Spinner className="h-4 w-4 text-white" /> : <Send className="h-4 w-4" />} Send request</button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label={blood ? 'Units needed' : 'Quantity needed'} type="number" min="1" value={f.quantity} onChange={(e) => setF({ ...f, quantity: e.target.value })} hint="The hospital's admin decides the approved quantity." />
        <Select label="Urgency" value={f.urgency} onChange={(e) => setF({ ...f, urgency: e.target.value })}>{URG.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select>
        <Input label="Needed by" type="date" value={f.requiredBy} onChange={(e) => setF({ ...f, requiredBy: e.target.value })} />
        <Textarea className="sm:col-span-2" label="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
      </div>
    </Modal>
  );
}

function MedicineSearch() {
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(null);
  const search = async (e) => {
    e?.preventDefault();
    if (term.trim().length < 2) return toast.error('Type at least 2 letters');
    setBusy(true);
    try { setRows((await api.get('/network/medicines', { params: { search: term.trim() } })).data.data); } catch (er) { toast.error(errMsg(er)); } finally { setBusy(false); }
  };
  const columns = [
    { key: 'name', header: 'Medicine', accessor: (r) => `${r.name} ${r.genericName || ''} ${r.strength || ''}`, cell: (r) => <div><p className="font-semibold">{r.name} {r.strength}</p><p className="text-xs text-ink-500">{r.genericName} · {r.dosageForm} · {r.manufacturer}</p></div> },
    { key: 'hospital', header: 'Hospital', accessor: (r) => r.hospital.name, cell: (r) => <div><p className="font-medium">{r.hospital.name}</p><p className="text-xs text-ink-500">{r.hospital.city}{r.hospital.phone ? ` · ${r.hospital.phone}` : ''}</p></div> },
    { key: 'available', header: 'Available', align: 'right', cell: (r) => <b>{num(r.available)} {r.unit}(s)</b> },
    { key: 'nearestExpiry', header: 'Nearest expiry', accessor: (r) => r.nearestExpiry, cell: (r) => fmtDate(r.nearestExpiry) },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (r) => <button className="btn btn-primary btn-sm" onClick={() => setTarget({ ...r, kind: 'medicine' })}>Request</button> },
  ];
  return (
    <>
      <PageHeaderLite title="Find medicine in other hospitals" subtitle="Search the live stock of partner hospitals (stock with at least 14 days of shelf life) and send a transfer request." />
      <form onSubmit={search} className="mb-5 flex gap-2">
        <div className="relative max-w-lg flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" /><input className="input pl-9" placeholder="Medicine or generic name, e.g. Azithromycin" value={term} onChange={(e) => setTerm(e.target.value)} /></div>
        <button className="btn btn-primary" disabled={busy}>{busy ? <Spinner className="h-4 w-4 text-white" /> : 'Search'}</button>
      </form>
      {rows && <DataTable columns={columns} rows={rows} pageSize={10} emptyTitle="No hospital has this in stock" emptyText="Try the generic name or a shorter search." />}
      <Directory />
      <RequestModal target={target} onClose={() => setTarget(null)} />
    </>
  );
}

function BloodSearch() {
  const [f, setF] = useState({ bloodGroup: '', component: '' });
  const params = Object.fromEntries(Object.entries(f).filter(([, v]) => v));
  const { data, loading } = useFetch('/network/blood', params);
  const [target, setTarget] = useState(null);
  const columns = [
    { key: 'hospital', header: 'Hospital', accessor: (r) => r.hospital.name, cell: (r) => <div><p className="font-semibold">{r.hospital.name}</p><p className="text-xs text-ink-500">{r.hospital.city}{r.hospital.phone ? ` · ${r.hospital.phone}` : ''}</p></div> },
    { key: 'bloodGroup', header: 'Group', cell: (r) => <Badge tone="red">{r.bloodGroup}</Badge> },
    { key: 'component', header: 'Component' },
    { key: 'available', header: 'Available units', align: 'right', cell: (r) => <b>{r.available}</b> },
    { key: 'nearestExpiry', header: 'Nearest expiry', accessor: (r) => r.nearestExpiry, cell: (r) => fmtDate(r.nearestExpiry) },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (r) => <button className="btn btn-primary btn-sm" onClick={() => setTarget({ ...r, kind: 'blood' })}>Request</button> },
  ];
  return (
    <>
      <PageHeaderLite title="Find blood in other hospitals" subtitle="Only screened, unexpired units of hospitals with a blood bank are listed." />
      <div className="mb-4 flex flex-wrap gap-2">
        <select className="input !w-36" value={f.bloodGroup} onChange={(e) => setF({ ...f, bloodGroup: e.target.value })}><option value="">All groups</option>{BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}</select>
        <select className="input !w-52" value={f.component} onChange={(e) => setF({ ...f, component: e.target.value })}><option value="">All components</option>{BLOOD_COMPONENTS.map((g) => <option key={g}>{g}</option>)}</select>
      </div>
      <DataTable columns={columns} rows={data || []} loading={loading} emptyTitle="No matching units elsewhere" emptyText="Try another group or component." />
      <Directory />
      <RequestModal target={target} onClose={() => setTarget(null)} />
    </>
  );
}
