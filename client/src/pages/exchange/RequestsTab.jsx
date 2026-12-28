import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { Check, ChevronLeft, ChevronRight, CircleDot, ClipboardCheck, Inbox, PackageCheck, Search, Send, Truck, X, XCircle } from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Checkbox, EmptyState, Input, Note, PageLoader, Select, Spinner, Textarea } from '../../components/ui';
import { fmtDate, fmtDateTime, num } from '../../utils/format';
import { BLOOD_NOTE, KindIcon, STATUS, StatusBadge, TypeBadge, UrgencyBadge, resourceName, unitLabel } from './shared';

const Row = ({ label, children }) => (
  <div className="flex items-start justify-between gap-4 border-b border-ink-100 py-1.5 text-sm last:border-0"><span className="shrink-0 text-ink-500">{label}</span><span className="text-right font-medium text-ink-800">{children}</span></div>
);

// ------------------------------------------------------------------------------------------------ list
export default function RequestsTab({ box, openId, onOpen, refreshKey, onChanged }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const [detailId, setDetailId] = useState(openId || null);
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  useEffect(() => { if (openId) setDetailId(openId); }, [openId]);
  const { data, loading, error, reload } = useFetch('/exchange/requests', { box, search: q || undefined, status: status || undefined, state: state || undefined, page, limit: 10, r: refreshKey });
  const incoming = box === 'incoming';
  const close = () => { setDetailId(null); onOpen?.(null); };
  const changed = () => { reload(); onChanged?.(); };

  return (
    <div className="card">
      <div className="flex flex-wrap items-end gap-3 border-b border-ink-100 p-4">
        <div className="relative min-w-[200px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" /><input className="input pl-9" placeholder="Search request no., medicine, blood group…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select className="w-44" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}><option value="">Open and closed</option><option value="open">Open only</option><option value="closed">History (closed)</option></Select>
        <Select className="w-48" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}><option value="">All statuses</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</Select>
      </div>
      {loading && !data ? <PageLoader /> : error ? <div className="p-5"><Note tone="red">{error}</Note></div> : !data.items.length ? (
        <EmptyState icon={incoming ? Inbox : Send} title={incoming ? 'No incoming requests' : 'No requests sent yet'} text={incoming ? 'When another hospital asks for one of your shared resources it appears here.' : 'Browse shared resources and send a request. Its progress is tracked here.'} />
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b border-ink-100 bg-ink-50/60 text-left text-xs font-semibold uppercase tracking-wide text-ink-500">
                <th className="px-4 py-2.5">Request</th><th className="px-4 py-2.5">Resource</th><th className="px-4 py-2.5">{incoming ? 'Requesting hospital' : 'Owner hospital'}</th><th className="px-4 py-2.5">Qty</th><th className="px-4 py-2.5">Urgency</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Updated</th>
              </tr></thead>
              <tbody>
                {data.items.map((r) => (
                  <tr key={r._id} onClick={() => setDetailId(r._id)} className="cursor-pointer border-b border-ink-100 last:border-0 hover:bg-brand-50/40">
                    <td className="px-4 py-3 font-semibold text-brand-700">{r.requestNumber}</td>
                    <td className="px-4 py-3"><div className="flex items-center gap-2"><KindIcon kind={r.kind} className="h-4 w-4 text-ink-400" /><span className="font-medium text-ink-800">{resourceName(r)}</span></div></td>
                    <td className="px-4 py-3 text-ink-700">{(incoming ? r.requesterHospital : r.ownerHospital)?.name}</td>
                    <td className="px-4 py-3">{num(r.requestedQuantity)}{r.approvedQuantity > 0 && r.approvedQuantity !== r.requestedQuantity && <span className="text-xs text-ink-500"> ({r.approvedQuantity} approved)</span>}</td>
                    <td className="px-4 py-3"><UrgencyBadge urgency={r.urgency} /></td>
                    <td className="px-4 py-3"><div className="flex flex-wrap items-center gap-1"><StatusBadge status={r.status} />{r.transferStatus === 'RECEIVED' && r.status === 'IN_TRANSIT' && <span className="text-xs font-semibold text-teal-700">receipt confirmed</span>}{r.actions?.length > 0 && r.isOpen && incoming && <span className="h-2 w-2 rounded-full bg-amber-500" title="Needs your action" />}</div></td>
                    <td className="whitespace-nowrap px-4 py-3 text-ink-500">{fmtDateTime(r.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between px-4 py-3 text-sm text-ink-500">
            <span>{num(data.total)} request{data.total === 1 ? '' : 's'}</span>
            <div className="flex items-center gap-2">
              <button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <span>Page {data.page} of {data.pages}</span>
              <button className="btn btn-outline btn-sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        </>
      )}
      {detailId && <RequestDetail id={detailId} onClose={close} onChanged={changed} />}
    </div>
  );
}

// ------------------------------------------------------------------------------------------------ detail + actions
const STEPS = ['Requested', 'Approved', 'Ready', 'Dispatched', 'Received', 'Completed'];
function Progress({ r }) {
  const done = [true, ['APPROVED', 'PARTIALLY_APPROVED', 'READY_FOR_TRANSFER', 'IN_TRANSIT', 'COMPLETED'].includes(r.status), !!r.readyAt, !!r.dispatchedAt, !!r.transfer?.receipt || r.status === 'COMPLETED', r.status === 'COMPLETED'];
  if (r.status === 'REJECTED') return <Note tone="red"><XCircle className="mr-1 inline h-4 w-4" />Rejected{r.decision?.rejectionReason ? `: ${r.decision.rejectionReason}` : ''}</Note>;
  if (r.status === 'CANCELLED') return <Note tone="amber"><XCircle className="mr-1 inline h-4 w-4" />Cancelled by the {r.cancellation?.side === 'owner' ? 'owner' : 'requesting'} hospital{r.cancellation?.reason ? `: ${r.cancellation.reason}` : ''}</Note>;
  return (
    <div className="flex items-center">
      {STEPS.map((s, i) => (
        <div key={s} className="flex flex-1 items-center last:flex-none">
          <div className="flex flex-col items-center gap-1"><span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${done[i] ? 'bg-emerald-500 text-white' : 'bg-ink-100 text-ink-400'}`}>{done[i] ? <Check className="h-3.5 w-3.5" /> : i + 1}</span><span className={`text-[11px] font-semibold ${done[i] ? 'text-ink-800' : 'text-ink-400'}`}>{s}</span></div>
          {i < STEPS.length - 1 && <div className={`mx-1 mb-4 h-0.5 flex-1 ${done[i + 1] ? 'bg-emerald-400' : 'bg-ink-100'}`} />}
        </div>
      ))}
    </div>
  );
}

const ACTION_META = {
  review: { label: 'Start review', icon: ClipboardCheck, endpoint: 'review' },
  approve: { label: 'Approve', icon: Check, endpoint: 'approve' },
  reject: { label: 'Reject', icon: X, endpoint: 'reject', danger: true },
  ready: { label: 'Mark ready for transfer', icon: PackageCheck, endpoint: 'ready' },
  dispatch: { label: 'Record dispatch', icon: Truck, endpoint: 'dispatch' },
  receive: { label: 'Confirm receipt', icon: PackageCheck, endpoint: 'receive' },
  complete: { label: 'Complete transfer', icon: Check, endpoint: 'complete' },
  cancel: { label: 'Cancel request', icon: XCircle, endpoint: 'cancel', danger: true },
};

function RequestDetail({ id, onClose, onChanged }) {
  const { user } = useAuth();
  const { data: r, loading, error, reload } = useFetch(`/exchange/requests/${id}`);
  const [panel, setPanel] = useState(null);
  const [f, setF] = useState({});
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const open = (a) => { setErr(''); setPanel(a); setF(a === 'approve' ? { approvedQuantity: r.requestedQuantity } : {}); };

  const run = async (action, body) => {
    setBusy(true); setErr('');
    try {
      const res = await api.post(`/exchange/requests/${id}/${ACTION_META[action].endpoint}`, body);
      toast.success(res.data.message || 'Done');
      setPanel(null); setConfirm(false); await reload(); onChanged();
    } catch (e) { setErr(errMsg(e)); setConfirm(false); toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  if (loading && !r) return <Modal open onClose={onClose} title="Loading…"><PageLoader /></Modal>;
  if (error || !r) return <Modal open onClose={onClose} title="Request"><Note tone="red">{error || 'Request not found'}</Note></Modal>;

  const owner = r.side === 'owner';
  const blood = r.kind === 'blood';
  const unitNumbers = (r.lines || []).map((l) => l.unitNumber).filter(Boolean);
  const maxApprove = owner && r.stockCheck ? Math.min(r.requestedQuantity, r.stockCheck.maxApprovable) : r.requestedQuantity;
  const approveQty = Number(f.approvedQuantity);
  const partial = approveQty > 0 && approveQty < r.requestedQuantity;

  // each action's form, validity and request body
  const forms = {
    approve: { valid: Number.isInteger(approveQty) && approveQty >= 1 && approveQty <= maxApprove, body: { approvedQuantity: approveQty, note: f.note }, confirm: true },
    reject: { valid: (f.reason || '').trim().length >= 3, body: { reason: f.reason }, confirm: true },
    ready: { valid: !blood || (f.screeningVerified && f.labelsVerified && (f.confirmUnitNumbers || '').trim()), body: { note: f.note, screeningVerified: !!f.screeningVerified, labelsVerified: !!f.labelsVerified, confirmUnitNumbers: f.confirmUnitNumbers } },
    dispatch: { valid: (f.handoverTo || '').trim().length >= 2 && (!blood || f.coldChainConfirmed), body: { handoverTo: f.handoverTo, note: f.note, coldChainConfirmed: !!f.coldChainConfirmed } },
    receive: { valid: !!f.conditionOk && (!blood || (f.labelsVerified && f.coldChainOk && (f.confirmUnitNumbers || '').trim())), body: { conditionOk: !!f.conditionOk, note: f.note, labelsVerified: !!f.labelsVerified, coldChainOk: !!f.coldChainOk, confirmUnitNumbers: f.confirmUnitNumbers } },
    complete: { valid: true, body: { note: f.note }, confirm: true },
    cancel: { valid: (f.reason || '').trim().length >= 3, body: { reason: f.reason }, confirm: true },
  };
  const form = panel && forms[panel];
  const submit = () => (form.confirm ? setConfirm(true) : run(panel, form.body));

  const confirmText = {
    approve: `Approve ${approveQty} of ${r.requestedQuantity} ${unitLabel(r, approveQty)}${partial ? ' (partial approval)' : ''}? The quantity is RESERVED for ${r.requesterHospital?.name}. No stock is deducted until the transfer is completed.`,
    reject: 'Reject this request? The requesting hospital is notified with your reason. This cannot be undone.',
    complete: `Complete the transfer? Stock is deducted at your hospital and added at ${r.requesterHospital?.name}. This happens once and cannot be repeated.`,
    cancel: owner ? 'Cancel this request? The reservation is released and the requesting hospital is notified.' : 'Cancel your request? Any reserved quantity is released for other hospitals.',
  }[panel];

  return (
    <Modal open onClose={onClose} size="lg" title={`${r.requestNumber} · ${resourceName(r)}`} subtitle={owner ? `Incoming request from ${r.requesterHospital?.name}` : `Your request to ${r.ownerHospital?.name}`}
      footer={<>
        {r.actions.map((a) => { const M = ACTION_META[a]; return <button key={a} className={`btn ${M.danger ? 'btn-outline text-red-600' : panel === a ? 'btn-primary' : a === 'approve' || a === 'complete' ? 'btn-primary' : 'btn-outline'}`} onClick={() => (a === 'review' ? run('review', {}) : open(a))} disabled={busy}><M.icon className="h-4 w-4" />{M.label}</button>; })}
        <button className="btn btn-outline" onClick={onClose}>Close</button>
      </>}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status} /><TypeBadge type={r.resourceType} /><UrgencyBadge urgency={r.urgency} />{r.transfer?.status === 'RECEIVED' && r.status === 'IN_TRANSIT' && <span className="text-xs font-semibold text-teal-700">Receipt confirmed, waiting for completion</span>}</div>
        <Progress r={r} />

        <div className="grid gap-4 md:grid-cols-2">
          <div className="card px-4 py-2">
            <Row label="Resource">{resourceName(r)}</Row>
            <Row label="Requested">{num(r.requestedQuantity)} {unitLabel(r, r.requestedQuantity)}</Row>
            {r.approvedQuantity > 0 && <Row label="Approved">{num(r.approvedQuantity)} {unitLabel(r, r.approvedQuantity)}{r.status === 'PARTIALLY_APPROVED' ? ' (partial)' : ''}</Row>}
            {r.requiredBy && <Row label="Needed by">{fmtDate(r.requiredBy)}</Row>}
            <Row label="Submitted">{fmtDateTime(r.createdAt)} by {r.requestedByName}</Row>
          </div>
          <div className="card px-4 py-2">
            <Row label={owner ? 'Requesting hospital' : 'Owner hospital'}>{(owner ? r.requesterHospital : r.ownerHospital)?.name} ({(owner ? r.requesterHospital : r.ownerHospital)?.code})</Row>
            <Row label="City">{(owner ? r.requesterHospital : r.ownerHospital)?.city || '-'}</Row>
            {(owner ? r.requesterHospital : r.ownerHospital)?.phone && <Row label="Hospital phone">{(owner ? r.requesterHospital : r.ownerHospital).phone}</Row>}
            {owner && r.requesterHospital?.registrationNumber && <Row label="Registration no.">{r.requesterHospital.registrationNumber} <span className="text-xs font-normal text-emerald-700">· verified by MedStock AI</span></Row>}
            {owner && r.requesterHospital?.email && <Row label="Hospital email">{r.requesterHospital.email}</Row>}
            <Row label="Contact person">{r.contact?.name} · {r.contact?.phone}</Row>
          </div>
        </div>
        <div className="rounded-lg bg-ink-50 px-4 py-3 text-sm text-ink-700"><b>Reason:</b> {r.reason}{r.contact?.notes && <><br /><b>Coordination notes:</b> {r.contact.notes}</>}</div>
        {r.transferInstructions && <Note tone="blue"><b>Pickup / transfer instructions:</b> {r.transferInstructions}</Note>}
        {blood && <Note tone="teal">{BLOOD_NOTE}</Note>}

        {owner && r.stockCheck && (
          <Note tone={r.stockCheck.maxApprovable >= r.requestedQuantity ? 'teal' : 'amber'}>
            <b>Live stock check:</b> {num(r.stockCheck.eligibleStock)} eligible {unitLabel(r, r.stockCheck.eligibleStock)} in stock, {num(r.stockCheck.onOffer)} still on offer. You can approve up to <b>{num(r.stockCheck.maxApprovable)}</b>.
            {r.stockCheck.maxApprovable < r.requestedQuantity && ' Approve a smaller quantity (partial approval) or reject.'}
          </Note>
        )}

        {r.lines?.length > 0 && (
          <div>
            <h4 className="mb-2 text-sm font-bold text-ink-800">{blood ? 'Blood units (traceable by bag number)' : 'Batches reserved for this transfer'}</h4>
            <div className="overflow-x-auto rounded-lg border border-ink-100"><table className="w-full text-sm"><thead><tr className="bg-ink-50 text-left text-xs font-semibold uppercase text-ink-500">{blood ? <><th className="px-3 py-2">Bag no.</th><th className="px-3 py-2">Group</th><th className="px-3 py-2">Component</th><th className="px-3 py-2">Collected</th><th className="px-3 py-2">Expiry</th></> : <><th className="px-3 py-2">Batch</th><th className="px-3 py-2">Expiry</th><th className="px-3 py-2">Qty</th></>}</tr></thead>
              <tbody>{r.lines.map((l, i) => <tr key={i} className="border-t border-ink-100">{blood ? <><td className="px-3 py-2 font-semibold">{l.unitNumber}</td><td className="px-3 py-2">{l.bloodGroup}</td><td className="px-3 py-2">{l.component}</td><td className="px-3 py-2">{fmtDate(l.collectionDate)}</td><td className="px-3 py-2">{fmtDate(l.expiryDate)}</td></> : <><td className="px-3 py-2 font-semibold">{l.batchNumber}</td><td className="px-3 py-2">{fmtDate(l.expiryDate)}</td><td className="px-3 py-2">{num(l.quantity)}</td></>}</tr>)}</tbody></table></div>
          </div>
        )}

        {r.transfer && (
          <div className="card px-4 py-2 text-sm">
            <h4 className="py-1.5 text-sm font-bold text-ink-800">Transfer record</h4>
            {r.transfer.ready && <Row label="Prepared">{fmtDateTime(r.transfer.ready.at)} by {r.transfer.ready.byName}</Row>}
            {r.transfer.dispatch && <Row label="Dispatched">{fmtDateTime(r.transfer.dispatch.at)} · handed to {r.transfer.dispatch.handoverTo}</Row>}
            {r.transfer.receipt && <Row label="Receipt confirmed">{fmtDateTime(r.transfer.receipt.at)} by {r.transfer.receipt.byName}</Row>}
            {r.transfer.completion && <Row label="Completed (stock updated)">{fmtDateTime(r.transfer.completion.at)} by {r.transfer.completion.byName}</Row>}
          </div>
        )}

        {panel && form && (
          <div className="rounded-xl border border-brand-200 bg-brand-50/40 p-4">
            <h4 className="mb-3 flex items-center gap-2 text-sm font-bold text-ink-900">{ACTION_META[panel].label}</h4>
            {err && <div className="mb-3"><Note tone="red">{err}</Note></div>}
            <div className="space-y-3">
              {panel === 'approve' && <>
                <Input label={`Quantity to approve (1 to ${num(maxApprove)})`} type="number" min="1" max={maxApprove} value={f.approvedQuantity ?? ''} onChange={set('approvedQuantity')} hint={partial ? 'This is a partial approval.' : 'Approving the full quantity.'} />
                <Textarea label="Note to the requesting hospital (optional)" maxLength={500} value={f.note || ''} onChange={set('note')} />
              </>}
              {(panel === 'reject' || panel === 'cancel') && <Textarea label={panel === 'reject' ? 'Reason for rejecting (shared with the requester)' : 'Reason for cancelling'} maxLength={500} value={f.reason || ''} onChange={set('reason')} />}
              {panel === 'ready' && <>
                {blood ? <>
                  <Note tone="teal">Authorised issue: check each reserved bag, then re-enter every bag number exactly as printed on its label.</Note>
                  <Checkbox checked={!!f.screeningVerified} onChange={set('screeningVerified')} label="I verified that every bag is screened and released for issue." />
                  <Checkbox checked={!!f.labelsVerified} onChange={set('labelsVerified')} label="I verified the bag labels, group, component and expiry." />
                  <Input label={`Bag numbers (${unitNumbers.length} reserved)`} value={f.confirmUnitNumbers || ''} onChange={set('confirmUnitNumbers')} placeholder="BU-001, BU-002" hint="Separate with commas. Must match the reserved bags exactly." />
                </> : <p className="text-sm text-ink-600">Confirm that the reserved batches are packed and ready to hand over.</p>}
                <Textarea label="Note (optional)" maxLength={500} value={f.note || ''} onChange={set('note')} />
              </>}
              {panel === 'dispatch' && <>
                <Input label="Courier / person the items are handed to" value={f.handoverTo || ''} onChange={set('handoverTo')} />
                {blood && <Checkbox checked={!!f.coldChainConfirmed} onChange={set('coldChainConfirmed')} label="Cold chain and transport conditions were maintained for the blood units." />}
                <Textarea label="Note (optional)" maxLength={500} value={f.note || ''} onChange={set('note')} />
                <p className="text-xs text-ink-500">Dispatch is a record only. Stock is deducted when the transfer is completed.</p>
              </>}
              {panel === 'receive' && <>
                <Checkbox checked={!!f.conditionOk} onChange={set('conditionOk')} label="I checked the quantities, batch / bag details and expiry against the dispatch details, and everything is in order." />
                {blood && <>
                  <Checkbox checked={!!f.labelsVerified} onChange={set('labelsVerified')} label="I verified the bag labels." />
                  <Checkbox checked={!!f.coldChainOk} onChange={set('coldChainOk')} label="The cold chain was maintained on arrival." />
                  <Input label="Bag numbers received" value={f.confirmUnitNumbers || ''} onChange={set('confirmUnitNumbers')} placeholder="BU-001, BU-002" hint="Enter every bag number from the labels. Bags enter your inventory in quarantine until your blood bank verifies them." />
                </>}
                <Textarea label="Note (optional)" maxLength={500} value={f.note || ''} onChange={set('note')} />
                <p className="text-xs text-ink-500">Receipt confirms delivery. The owner hospital then completes the transfer, which updates stock at both hospitals.</p>
              </>}
              {panel === 'complete' && <>
                <p className="text-sm text-ink-600">Receipt was confirmed by {r.requesterHospital?.name}. Completing posts the stock movements once.</p>
                <Textarea label="Note (optional)" maxLength={500} value={f.note || ''} onChange={set('note')} />
              </>}
              <div className="flex justify-end gap-2">
                <button className="btn btn-outline" onClick={() => setPanel(null)} disabled={busy}>Back</button>
                <button className={`btn ${ACTION_META[panel].danger ? 'btn-danger' : 'btn-primary'}`} disabled={!form.valid || busy} onClick={submit}>{busy && <Spinner className="h-4 w-4 text-white" />}{ACTION_META[panel].label}</button>
              </div>
            </div>
          </div>
        )}

        <div>
          <h4 className="mb-2 text-sm font-bold text-ink-800">History</h4>
          <ol className="space-y-2">
            {r.timeline.slice().reverse().map((t, i) => (
              <li key={i} className="flex gap-3 text-sm"><CircleDot className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /><div><p className="text-ink-800"><b>{(STATUS[t.status] || [])[1] || t.status}</b> · {t.action.replace(/_/g, ' ')} <span className="text-ink-500">by {t.byName}{t.hospitalName ? `, ${t.hospitalName}` : ''}</span></p>{t.note && <p className="text-ink-500">{t.note}</p>}<p className="text-xs text-ink-400">{fmtDateTime(t.at)}</p></div></li>
            ))}
          </ol>
        </div>
      </div>
      <ConfirmDialog open={confirm} onClose={() => setConfirm(false)} onConfirm={() => run(panel, form.body)} loading={busy} danger={panel === 'reject' || panel === 'cancel'} title={panel ? ACTION_META[panel].label : ''} message={confirmText} confirmText={panel ? ACTION_META[panel].label : 'Confirm'} />
    </Modal>
  );
}
