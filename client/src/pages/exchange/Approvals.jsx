import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Eye, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Note, PageHeader, Spinner, Tabs, Textarea } from '../../components/ui';
import { REQUEST_STATUS, URGENCY, fmtDateTime, money } from '../../utils/format';

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const reqWhat = (r) => (r.type === 'medicine' ? `${r.medicine.quantity} x ${r.medicine.name}${r.medicine.strength ? ' ' + r.medicine.strength : ''}` : `${r.blood.units} unit(s) ${r.blood.bloodGroup} ${r.blood.component}`);

function Requests({ rows, loading }) {
  return (
    <>
      <div className="mb-3"><Note tone="blue">Incoming requests from other hospitals wait for <b>your final approval</b>. Open a request to approve, reject or assign it to staff.</Note></div>
      <DataTable rows={rows} loading={loading} exportName="incoming-requests" emptyTitle="No requests waiting" emptyText="Requests from other hospitals will appear here." columns={[
        { key: 'requestNumber', header: 'Request', cell: (r) => <b>{r.requestNumber}</b> },
        { key: 'from', header: 'From', accessor: (r) => r.fromHospital?.name, cell: (r) => <div><p className="font-semibold">{r.fromHospital?.name}</p><p className="text-xs text-ink-500">{r.fromHospital?.city}</p></div> },
        { key: 'what', header: 'Needs', accessor: reqWhat, cell: (r) => <div><Badge tone={r.type === 'blood' ? 'red' : 'teal'}>{r.type}</Badge> <span className="ml-1">{reqWhat(r)}</span></div> },
        { key: 'urgency', header: 'Urgency', cell: (r) => <Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge> },
        { key: 'status', header: 'Status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge> },
        { key: 'staff', header: 'Staff response', sortable: false, accessor: (r) => r.staffResponse?.decision || '', cell: (r) => (r.staffResponse?.decision ? <Badge tone="blue">{label(r.staffResponse.decision)}{r.staffResponse.offeredQuantity ? ` (${r.staffResponse.offeredQuantity})` : ''}</Badge> : <span className="text-xs text-ink-400">None yet</span>) },
        { key: 'createdAt', header: 'Received', accessor: (r) => r.createdAt, cell: (r) => <span className={r.overdue ? 'font-semibold text-red-600' : ''}>{fmtDateTime(r.createdAt)}{r.overdue && ' · overdue'}</span> },
        { key: 'a', header: '', sortable: false, noExport: true, cell: (r) => <Link className="btn btn-outline btn-sm" to={`/requests?open=${r._id}`}><Eye className="h-4 w-4" /> Open</Link> },
      ]} />
    </>
  );
}

function Disposals({ rows, loading, reload }) {
  const [target, setTarget] = useState(null); // { d, action }
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const decide = async () => {
    setBusy(true);
    try { await api.post(`/disposals/${target.d._id}/${target.action}`, { note }); toast.success(target.action === 'approve' ? 'Disposal approved, stock updated' : 'Report rejected'); setTarget(null); setNote(''); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  const tone = { pending: 'amber', approved: 'green', rejected: 'red' };
  return (
    <>
      <div className="mb-3"><Note tone="amber">Staff only <b>report</b> damaged, expired or unsuitable stock. Stock is removed (or a blood unit disposed) only when you approve.</Note></div>
      <DataTable rows={rows} loading={loading} exportName="disposals" emptyTitle="No disposal reports" columns={[
        { key: 'kind', header: 'Item', accessor: (d) => (d.kind === 'medicine' ? d.medicineName : d.unitNumber), cell: (d) => d.kind === 'medicine'
          ? <div><p className="font-semibold">{d.medicineName}</p><p className="text-xs text-ink-500">Batch {d.batchNumber} · {d.quantity} unit(s) · {money(d.valueAtCost)}</p></div>
          : <div><p className="font-semibold">Blood unit {d.unitNumber}</p><p className="text-xs text-ink-500">{d.bloodGroup} {d.component}</p></div> },
        { key: 'reason', header: 'Reason', cell: (d) => <div><Badge tone="amber">{label(d.reason)}</Badge>{d.note && <p className="mt-1 text-xs text-ink-500">{d.note}</p>}</div> },
        { key: 'reportedBy', header: 'Reported by', accessor: (d) => d.reportedBy?.name },
        { key: 'createdAt', header: 'Reported', accessor: (d) => d.createdAt, cell: (d) => fmtDateTime(d.createdAt) },
        { key: 'status', header: 'Status', cell: (d) => <Badge tone={tone[d.status]}>{label(d.status)}</Badge> },
        { key: 'a', header: '', sortable: false, noExport: true, cell: (d) => d.status === 'pending' ? (
          <div className="flex justify-end gap-1">
            <button className="btn btn-primary btn-sm" onClick={() => { setTarget({ d, action: 'approve' }); setNote(''); }}><Check className="h-4 w-4" /> Approve</button>
            <button className="btn btn-outline btn-sm text-red-600" onClick={() => { setTarget({ d, action: 'reject' }); setNote(''); }}><X className="h-4 w-4" /> Reject</button>
          </div>) : <span className="text-xs text-ink-400">{d.decidedBy?.name}</span> },
      ]} />
      <Modal open={!!target} onClose={() => setTarget(null)} size="sm" title={target?.action === 'approve' ? 'Approve disposal' : 'Reject report'}
        footer={<><button className="btn btn-outline" onClick={() => setTarget(null)}>Cancel</button><button className={`btn ${target?.action === 'approve' ? 'btn-primary' : 'btn-danger'}`} onClick={decide} disabled={busy}>{busy && <Spinner className="h-4 w-4 text-white" />}{target?.action === 'approve' ? 'Approve & remove stock' : 'Reject'}</button></>}>
        <p className="mb-3 text-sm text-ink-600">{target?.d.kind === 'medicine' ? `${target?.d.quantity} unit(s) of ${target?.d.medicineName} (batch ${target?.d.batchNumber})` : `Blood unit ${target?.d.unitNumber}`} reported as {target?.d.reason?.replace(/_/g, ' ')}.</p>
        <Textarea label="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
      </Modal>
    </>
  );
}

function Counts({ rows, loading, reload }) {
  const [open, setOpen] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const review = async () => {
    setBusy(true);
    try { await api.post(`/counts/${open._id}/review`, { note }); toast.success('Count marked as reviewed'); setOpen(null); setNote(''); reload(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <DataTable rows={rows} loading={loading} exportName="stock-counts" emptyTitle="No stock counts yet" columns={[
        { key: 'kind', header: 'Type', cell: (c) => <Badge tone={c.kind === 'blood' ? 'red' : 'teal'}>{label(c.kind)}</Badge> },
        { key: 'countedBy', header: 'Counted by', accessor: (c) => c.countedBy?.name },
        { key: 'createdAt', header: 'Submitted', accessor: (c) => c.createdAt, cell: (c) => fmtDateTime(c.createdAt) },
        { key: 'sys', header: 'Expected', align: 'right', accessor: (c) => c.totals?.systemQty },
        { key: 'cnt', header: 'Counted', align: 'right', accessor: (c) => c.totals?.countedQty },
        { key: 'var', header: 'Variance', align: 'right', accessor: (c) => c.totals?.linesWithVariance, cell: (c) => (c.totals?.linesWithVariance ? <Badge tone="amber">{c.totals.linesWithVariance} item(s)</Badge> : <Badge tone="green">None</Badge>) },
        { key: 'status', header: 'Status', cell: (c) => <Badge tone={c.status === 'reviewed' ? 'green' : 'amber'}>{label(c.status)}</Badge> },
        { key: 'a', header: '', sortable: false, noExport: true, cell: (c) => <button className="btn btn-outline btn-sm" onClick={() => { setOpen(c); setNote(''); }}><Eye className="h-4 w-4" /> {c.status === 'submitted' ? 'Review' : 'View'}</button> },
      ]} />
      <Modal open={!!open} onClose={() => setOpen(null)} size="lg" title={`${label(open?.kind)} stock count`} subtitle={open && `Submitted by ${open.countedBy?.name} on ${fmtDateTime(open.createdAt)}${open.note ? ' · ' + open.note : ''}`}
        footer={open?.status === 'submitted' ? <><button className="btn btn-outline" onClick={() => setOpen(null)}>Close</button><button className="btn btn-primary" onClick={review} disabled={busy}>{busy && <Spinner className="h-4 w-4 text-white" />}Mark as reviewed</button></> : <button className="btn btn-outline" onClick={() => setOpen(null)}>Close</button>}>
        {open?.kind === 'medicine' && (
          <div className="card overflow-x-auto"><table className="w-full"><thead><tr><th className="th">Medicine</th><th className="th">Batch</th><th className="th text-right">Expected</th><th className="th text-right">Counted</th><th className="th text-right">Variance</th></tr></thead>
            <tbody>{open.lines.map((l, i) => <tr key={i}><td className="td font-semibold">{l.medicineName}</td><td className="td">{l.batchNumber}</td><td className="td text-right">{l.systemQty}</td><td className="td text-right">{l.countedQty}</td><td className={`td text-right font-bold ${l.variance < 0 ? 'text-red-600' : l.variance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{l.variance > 0 ? '+' : ''}{l.variance}</td></tr>)}</tbody></table></div>
        )}
        {open?.kind === 'blood' && (
          <div className="space-y-4">
            <p className="text-sm text-ink-600">Expected {open.blood?.expected} unit(s), found {open.blood?.found}.</p>
            <div><h4 className="mb-1 font-bold text-ink-800">Missing units ({open.blood?.missing?.length || 0})</h4>{open.blood?.missing?.length ? <div className="flex flex-wrap gap-2">{open.blood.missing.map((u) => <Badge key={u.unitNumber} tone="red">{u.unitNumber} · {u.bloodGroup} {u.component}</Badge>)}</div> : <p className="text-sm text-emerald-700">None, every unit was found.</p>}</div>
            <div><h4 className="mb-1 font-bold text-ink-800">Unknown codes ({open.blood?.unknown?.length || 0})</h4>{open.blood?.unknown?.length ? <div className="flex flex-wrap gap-2">{open.blood.unknown.map((u) => <Badge key={u} tone="amber">{u}</Badge>)}</div> : <p className="text-sm text-emerald-700">None.</p>}</div>
          </div>
        )}
        {open?.status === 'submitted' ? <div className="mt-4"><Textarea label="Review note (optional)" value={note} onChange={(e) => setNote(e.target.value)} /></div> : open?.reviewNote && <p className="mt-4 text-sm text-ink-600">Review note: {open.reviewNote}</p>}
      </Modal>
    </>
  );
}

export default function Approvals() {
  const [tab, setTab] = useState('requests');
  const req = useFetch('/requests', { box: 'incoming' });
  const disp = useFetch('/disposals');
  const cnt = useFetch('/counts');
  const reqs = (req.data || []).filter((r) => ['pending', 'accepted'].includes(r.status));
  const pendingD = (disp.data || []).filter((d) => d.status === 'pending').length;
  const pendingC = (cnt.data || []).filter((c) => c.status === 'submitted').length;
  const pendingR = reqs.filter((r) => r.status === 'pending').length;
  return (
    <>
      <PageHeader title="Approvals" subtitle="Everything that needs the Hospital Admin's final decision: transfers to other hospitals, disposals and stock counts." />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[{ value: 'requests', label: 'Transfer requests', count: pendingR }, { value: 'disposals', label: 'Disposals', count: pendingD }, { value: 'counts', label: 'Stock counts', count: pendingC }]} /></div>
      {tab === 'requests' && <Requests rows={reqs} loading={req.loading} />}
      {tab === 'disposals' && <Disposals rows={disp.data || []} loading={disp.loading} reload={disp.reload} />}
      {tab === 'counts' && <Counts rows={cnt.data || []} loading={cnt.loading} reload={cnt.reload} />}
    </>
  );
}
