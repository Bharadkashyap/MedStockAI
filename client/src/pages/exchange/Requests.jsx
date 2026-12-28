import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Eye, PackageCheck, Send, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import Modal from '../../components/Modal';
import { Badge, Input, Note, PageHeader, PageLoader, Select, Spinner, Tabs, Textarea } from '../../components/ui';
import { REQUEST_STATUS, ROLE_LABELS, URGENCY, fmtDate, fmtDateTime } from '../../utils/format';

const label = (s) => String(s || '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const what = (r) => (r.type === 'medicine' ? `${r.medicine.quantity} x ${r.medicine.name}${r.medicine.strength ? ' ' + r.medicine.strength : ''}` : `${r.blood.units} unit(s) ${r.blood.bloodGroup} ${r.blood.component}`);

export default function Requests() {
  const { role, isHospitalAdmin, isBlood, isPharmacist } = useAuth();
  const [params, setParams] = useSearchParams();
  const [box, setBox] = useState(params.get('box') || 'incoming');
  const { data, loading, reload } = useFetch('/requests', { box });
  const [openId, setOpenId] = useState(params.get('open'));
  useEffect(() => { if (params.get('open')) setOpenId(params.get('open')); }, [params]);
  const close = () => { setOpenId(null); setParams(box === 'incoming' ? {} : { box }); };
  const rows = data || [];

  const columns = [
    { key: 'requestNumber', header: 'Request', cell: (r) => <b>{r.requestNumber}</b> },
    { key: 'other', header: box === 'incoming' ? 'From' : 'To', accessor: (r) => (box === 'incoming' ? r.fromHospital?.name : r.toHospital?.name), cell: (r) => { const h = box === 'incoming' ? r.fromHospital : r.toHospital; return <div><p className="font-semibold">{h?.name}</p><p className="text-xs text-ink-500">{h?.city}</p></div>; } },
    { key: 'what', header: 'Item', accessor: what, cell: (r) => <div><Badge tone={r.type === 'blood' ? 'red' : 'teal'}>{r.type}</Badge> <span className="ml-1">{what(r)}</span></div> },
    { key: 'urgency', header: 'Urgency', cell: (r) => <Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge> },
    { key: 'status', header: 'Status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge> },
    { key: 'createdAt', header: 'Created', accessor: (r) => r.createdAt, cell: (r) => <span className={r.overdue ? 'font-semibold text-red-600' : ''}>{fmtDateTime(r.createdAt)}{r.overdue && ' · overdue'}</span> },
    { key: 'a', header: '', sortable: false, noExport: true, cell: (r) => <button className="btn btn-outline btn-sm" onClick={() => setOpenId(r._id)}><Eye className="h-4 w-4" /> Open</button> },
  ];

  return (
    <>
      <PageHeader title={isBlood ? 'Blood requests' : isPharmacist ? 'Medicine requests' : 'Direct hospital requests'}
        subtitle={isHospitalAdmin ? 'Requests sent to a named hospital, and requests received from one. For open sharing of surplus or emergency stock, use Emergency Resource Exchange.' : "Requests you sent to other hospitals, and requests other hospitals sent to you. Final approval of every transfer is done by the donor hospital's Hospital Admin."} />
      <div className="mb-4"><Tabs value={box} onChange={(v) => { setBox(v); setParams(v === 'incoming' ? {} : { box: v }); }} tabs={[{ value: 'incoming', label: 'Incoming (asked of us)' }, { value: 'outgoing', label: 'Outgoing (we asked)' }]} /></div>
      {!isHospitalAdmin && box === 'incoming' && <div className="mb-3"><Note tone="blue">You can <b>respond</b> with what you can supply and later <b>dispatch</b>, but only the Hospital Admin can approve the transfer.</Note></div>}
      <DataTable columns={columns} rows={rows} loading={loading} exportName={`requests-${box}`} emptyTitle="No requests" emptyText={box === 'outgoing' ? 'Use "Find medicine / blood" to search other hospitals and send a request.' : 'Requests from other hospitals will appear here.'} />
      {openId && <Detail id={openId} role={role} onClose={close} onChanged={reload} />}
    </>
  );
}

function Detail({ id, role, onClose, onChanged }) {
  const { isHospitalAdmin, isBlood, isPharmacist, user } = useAuth();
  const { data: r, loading, reload } = useFetch(`/requests/${id}`);
  const staff = useFetch('/users/staff', {}, isHospitalAdmin);
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ decision: 'can_fulfill', offeredQuantity: '', note: '', approvedQuantity: '', reason: '', userId: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const act = async (path, body = {}, okMsg) => {
    setBusy(true);
    try { const res = await api.post(`/requests/${id}/${path}`, body); toast.success(okMsg || res.data.message); reload(); onChanged(); }
    catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  if (loading || !r) return <Modal open onClose={onClose} title="Request"><PageLoader /></Modal>;
  const incoming = r.direction === 'incoming';
  const myType = isBlood ? 'blood' : isPharmacist ? 'medicine' : null;
  const mayOperate = !myType || myType === r.type; // Hospital Admin may see both
  const asked = r.type === 'medicine' ? r.medicine.quantity : r.blood.units;
  const mine = (r.createdBy?._id || r.createdBy) === user._id;
  const Btn = ({ onClick, tone = 'primary', icon: Icon, children, disabled }) => (
    <button className={`btn btn-${tone} ${tone === 'outline' ? 'text-red-600' : ''}`} disabled={busy || disabled} onClick={onClick}>{busy ? <Spinner className="h-4 w-4 text-white" /> : Icon && <Icon className="h-4 w-4" />}{children}</button>
  );

  return (
    <Modal open onClose={onClose} size="lg" title={`${r.requestNumber} · ${what(r)}`}
      subtitle={`${incoming ? 'From' : 'To'} ${incoming ? r.fromHospital?.name : r.toHospital?.name} · ${fmtDateTime(r.createdAt)}`}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge>
        <Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge>
        <Badge tone={r.type === 'blood' ? 'red' : 'teal'}>{r.type}</Badge>
        {r.approvedQuantity && <Badge tone="blue">Approved: {r.approvedQuantity}</Badge>}
        {r.requiredBy && <span className="text-xs text-ink-500">Needed by {fmtDate(r.requiredBy)}</span>}
      </div>
      {r.note && <p className="mb-3 text-sm text-ink-700"><b>Note:</b> {r.note}</p>}
      {r.rejectionReason && <div className="mb-3"><Note tone="red"><b>Rejected:</b> {r.rejectionReason}</Note></div>}
      {r.staffResponse?.decision && <div className="mb-3"><Note tone="blue"><b>Staff response:</b> {label(r.staffResponse.decision)}{r.staffResponse.offeredQuantity ? ` (${r.staffResponse.offeredQuantity})` : ''}{r.staffResponse.note ? ` – ${r.staffResponse.note}` : ''}</Note></div>}
      {r.assignedTo && <p className="mb-3 text-sm text-ink-600">Assigned to <b>{r.assignedTo.name}</b></p>}
      {incoming && r.stock && <div className="mb-3"><Note tone={r.stock.sellable >= asked ? 'teal' : 'amber'}>Your current usable stock: <b>{r.stock.sellable}</b> {r.type === 'blood' ? 'unit(s)' : ''}{r.stock.sellable < asked ? ' (less than requested)' : ''}</Note></div>}
      {r.reservedUnits?.length > 0 && <p className="mb-3 text-sm text-ink-600">Reserved units: {r.reservedUnits.map((u) => u.unitNumber).join(', ')}</p>}
      {r.dispatch?.lines?.length > 0 && <p className="mb-3 text-sm text-ink-600">Dispatched batches: {r.dispatch.lines.map((l) => `${l.batchNumber} (${l.quantity}, exp ${fmtDate(l.expiryDate)})`).join('; ')}</p>}
      {r.dispatch?.units?.length > 0 && <p className="mb-3 text-sm text-ink-600">Dispatched units: {r.dispatch.units.map((u) => u.unitNumber).join(', ')}</p>}
      {r.type === 'blood' && r.status === 'dispatched' && !incoming && <div className="mb-3"><Note tone="amber">Received blood units are held in <b>quarantine</b> until your blood bank verifies them (scan the bag and record screening). Release decisions follow your blood bank's protocols.</Note></div>}

      {/* ------------------- actions ------------------- */}
      {mayOperate && incoming && r.status === 'pending' && (isPharmacist || isBlood) && (
        <div className="mb-4 rounded-xl border border-ink-100 p-4">
          <h4 className="mb-3 font-bold text-ink-800">Your response (recommendation)</h4>
          <div className="grid gap-3 sm:grid-cols-3">
            <Select label="Can we supply?" value={f.decision} onChange={set('decision')}><option value="can_fulfill">Yes, full quantity</option><option value="partial">Partially</option><option value="cannot">No</option></Select>
            {f.decision === 'partial' && <Input label="Quantity we can give" type="number" min="1" value={f.offeredQuantity} onChange={set('offeredQuantity')} />}
            <Input className={f.decision === 'partial' ? '' : 'sm:col-span-2'} label="Note" value={f.note} onChange={set('note')} />
          </div>
          <div className="mt-3"><Btn icon={Send} onClick={() => act('respond', { decision: f.decision, offeredQuantity: f.decision === 'can_fulfill' ? asked : f.offeredQuantity, note: f.note })}>Send response to Hospital Admin</Btn></div>
        </div>
      )}
      {incoming && r.status === 'pending' && isHospitalAdmin && (
        <div className="mb-4 space-y-3 rounded-xl border border-ink-100 p-4">
          <h4 className="font-bold text-ink-800">Decision (final approval)</h4>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Input label={`Approve quantity (max ${asked})`} type="number" min="1" max={asked} placeholder={String(asked)} value={f.approvedQuantity} onChange={set('approvedQuantity')} />
            <div className="sm:col-span-2"><Btn icon={Check} onClick={() => act('approve', { approvedQuantity: f.approvedQuantity || asked })}>Approve transfer</Btn></div>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Input className="sm:col-span-2" label="Reject – reason" value={f.reason} onChange={set('reason')} />
            <Btn tone="outline" icon={X} onClick={() => act('reject', { reason: f.reason })} disabled={!f.reason.trim()}>Reject</Btn>
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-3">
            <Select className="sm:col-span-2" label="Or assign to staff" value={f.userId} onChange={set('userId')}>
              <option value="">Choose staff…</option>
              {(staff.data || []).filter((s) => s.role === (r.type === 'medicine' ? 'pharmacist' : 'blood_bank_staff')).map((s) => <option key={s._id} value={s._id}>{s.name} ({ROLE_LABELS[s.role]})</option>)}
            </Select>
            <Btn tone="outline" onClick={() => act('assign', { userId: f.userId })} disabled={!f.userId}><span className="text-ink-700">Assign</span></Btn>
          </div>
        </div>
      )}
      {incoming && r.status === 'accepted' && mayOperate && (
        <div className="mb-4 flex flex-wrap gap-2 rounded-xl border border-ink-100 p-4">
          {isBlood && r.type === 'blood' && !r.reservedUnits?.length && <Btn onClick={() => act('reserve')}>Reserve {r.approvedQuantity} unit(s)</Btn>}
          {(isPharmacist || isBlood) && <Btn icon={Send} onClick={() => act('dispatch', {})} disabled={r.type === 'blood' && !r.reservedUnits?.length}>Dispatch {r.type === 'medicine' ? '(FEFO stock deducted)' : ''}</Btn>}
          {isHospitalAdmin && <><input className="input max-w-xs" placeholder="Reason to reject" value={f.reason} onChange={set('reason')} /><Btn tone="outline" icon={X} onClick={() => act('reject', { reason: f.reason })} disabled={!f.reason.trim()}>Withdraw approval</Btn></>}
          {isHospitalAdmin && <p className="w-full text-xs text-ink-500">Waiting for {r.type === 'blood' ? 'the blood bank to reserve and dispatch units' : 'the pharmacist to dispatch'}.</p>}
        </div>
      )}
      {!incoming && r.status === 'dispatched' && (isPharmacist || isBlood) && mayOperate && (
        <div className="mb-4 rounded-xl border border-ink-100 p-4"><Btn icon={PackageCheck} onClick={() => act('receive', { note: f.note })}>Mark as received & add to inventory</Btn></div>
      )}
      {!incoming && ['pending', 'accepted'].includes(r.status) && (isHospitalAdmin || mine) && (
        <div className="mb-4"><Btn tone="outline" icon={X} onClick={() => act('cancel', {})}>Cancel request</Btn></div>
      )}

      <h4 className="mb-2 mt-4 font-bold text-ink-800">Tracking</h4>
      <ol className="space-y-2 border-l-2 border-ink-100 pl-4">
        {(r.timeline || []).map((t, i) => (
          <li key={i} className="text-sm"><span className="font-semibold">{label(t.action)}</span> <span className="text-ink-500">by {t.byName} ({ROLE_LABELS[t.role] || t.role}) · {fmtDateTime(t.at)}</span>{t.note && <p className="text-xs text-ink-500">{t.note}</p>}</li>
        ))}
      </ol>
    </Modal>
  );
}
