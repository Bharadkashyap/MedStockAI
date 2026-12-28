import { useMemo, useState } from 'react';
import toast from 'react-hot-toast';
import { Building2, Droplets, Send, ShieldCheck } from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import Modal from '../../components/Modal';
import { Checkbox, Input, Note, PageLoader, SearchableSelect, Select, Spinner, Textarea } from '../../components/ui';
import { URGENCY, fmtDate, newKey, num, toInputDate } from '../../utils/format';
import { BLOOD_NOTE, KindIcon, ListingStatusBadge, MEDICINE_TYPES, TYPE_LABELS, TypeBadge, UrgencyBadge, resourceName, resourceSub, unitLabel } from './shared';

const Row = ({ label, children }) => (
  <div className="flex items-start justify-between gap-4 border-b border-ink-100 py-2 text-sm last:border-0">
    <span className="text-ink-500">{label}</span><span className="text-right font-medium text-ink-800">{children}</span>
  </div>
);

// ------------------------------------------------------------------------------------------------ publish / edit
export function PublishModal({ open, onClose, onSaved, listing }) {
  const { user } = useAuth();
  const editing = !!listing;
  const canMed = user.role !== 'blood_bank_staff';
  const canBlood = user.role !== 'pharmacist';
  const { data: pub, loading } = useFetch('/exchange/publishable', {}, open && !editing);
  const [kind, setKind] = useState(editing ? listing.kind : canMed ? 'medicine' : 'blood');
  const [pick, setPick] = useState('');
  const [f, setF] = useState(() => ({
    resourceType: listing?.resourceType && listing.kind === 'medicine' ? listing.resourceType : 'RARE_MEDICINE', urgency: listing?.urgency || 'routine',
    offeredQuantity: listing?.offeredQuantity ?? '', notes: listing?.notes || '', transferInstructions: listing?.transferInstructions || '',
  }));
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const options = useMemo(() => (kind === 'medicine' ? pub?.medicines || [] : pub?.blood || []), [pub, kind]);
  const chosen = editing ? null : options.find((o) => (kind === 'medicine' ? String(o.medicineId) : `${o.bloodGroup}|${o.component}`) === pick);
  const eligible = editing ? listing.eligibleStock + listing.committedQuantity : chosen ? (kind === 'blood' ? chosen.eligible : f.resourceType === 'NEAR_EXPIRY_SHARING' ? chosen.eligibleNearExpiry : chosen.eligibleStandard) : null;

  const save = async () => {
    setErr('');
    setSaving(true);
    try {
      if (editing) {
        await api.put(`/exchange/listings/${listing._id}`, { ...f, resourceType: kind === 'medicine' ? f.resourceType : undefined });
        toast.success('Listing updated');
      } else {
        const body = { kind, ...f, offeredQuantity: Number(f.offeredQuantity) };
        if (kind === 'medicine') body.medicineId = chosen?.medicineId; else { body.bloodGroup = chosen?.bloodGroup; body.component = chosen?.component; }
        await api.post('/exchange/listings', body);
        toast.success('Published to the exchange');
      }
      onSaved();
    } catch (e) { setErr(errMsg(e)); } finally { setSaving(false); }
  };

  const ready = editing ? f.offeredQuantity !== '' : !!chosen && Number(f.offeredQuantity) >= 1;
  return (
    <Modal open={open} onClose={onClose} size="md" title={editing ? 'Edit shared listing' : 'Share a resource with other hospitals'}
      subtitle={editing ? resourceName(listing) : 'Only the item you pick here becomes visible. Your other stock stays private.'}
      footer={<><button className="btn btn-outline" onClick={onClose}>Close</button><button className="btn btn-primary" disabled={!ready || saving} onClick={save}>{saving && <Spinner className="h-4 w-4 text-white" />}{editing ? 'Save changes' : 'Publish listing'}</button></>}>
      {!editing && loading ? <PageLoader /> : (
        <div className="space-y-4">
          {err && <Note tone="red">{err}</Note>}
          {!editing && canMed && canBlood && (
            <div className="grid grid-cols-2 gap-2">
              {[['medicine', 'Medicine'], ['blood', 'Blood']].map(([k, l]) => (
                <button key={k} type="button" onClick={() => { setKind(k); setPick(''); setF({ ...f, offeredQuantity: '' }); }} className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-sm font-semibold ${kind === k ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-ink-200 text-ink-600 hover:bg-ink-50'}`}><KindIcon kind={k} className="h-4 w-4" />{l}</button>
              ))}
            </div>
          )}
          {!editing && (
            <SearchableSelect
              label={kind === 'medicine' ? 'Medicine (only stock that can be shared is listed)' : 'Blood group and component (screened, released units only)'}
              value={pick}
              options={options.map((o) =>
                kind === 'medicine'
                  ? {
                      value: o.medicineId,
                      label: `${o.name} ${o.strength || ''} · ${num(o.eligibleStandard || o.eligibleNearExpiry)} eligible${o.listed ? ' (already listed)' : ''}`,
                    }
                  : {
                      value: `${o.bloodGroup}|${o.component}`,
                      label: `${o.bloodGroup} · ${o.component} · ${o.eligible} released${o.listed ? ' (already listed)' : ''}`,
                    }
              )}
              onChange={(val) => setPick(val)}
              placeholder="Search or select eligible resource…"
            />
          )}
          {!editing && !loading && !options.length && (
            <Note tone="amber">{kind === 'blood' && pub && !pub.hasBloodBank ? 'Your hospital does not run a blood bank.' : 'Nothing is eligible to share yet. Expired, short-dated, reserved, quarantined and unreleased stock cannot be offered.'}</Note>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            {kind === 'medicine' && (
              <SearchableSelect
                label="Resource type"
                value={f.resourceType}
                options={MEDICINE_TYPES.map((t) => ({ value: t, label: TYPE_LABELS[t] }))}
                onChange={(val) => set('resourceType')({ target: { value: val } })}
              />
            )}
            <SearchableSelect
              label="Urgency level"
              value={f.urgency}
              options={Object.entries(URGENCY).map(([k, v]) => ({ value: k, label: v[1] }))}
              onChange={(val) => set('urgency')({ target: { value: val } })}
            />
            <Input label={`Quantity to offer${eligible != null ? ` (up to ${num(eligible)})` : ''}`} type="number" min="1" max={eligible ?? undefined} value={f.offeredQuantity} onChange={set('offeredQuantity')} hint={editing && listing.committedQuantity ? `${listing.committedQuantity} already approved for requests` : undefined} />
          </div>
          <Textarea label="Notes (optional)" maxLength={500} value={f.notes} onChange={set('notes')} placeholder="Storage needs, how long the offer stands…" />
          <Textarea label="Pickup / transfer instructions (shown to the requester after approval)" maxLength={500} value={f.transferInstructions} onChange={set('transferInstructions')} placeholder="Where to collect, who to ask for, handover hours…" />
          {kind === 'blood' && <Note tone="teal">{BLOOD_NOTE}</Note>}
          <p className="flex items-center gap-1.5 text-xs text-ink-500"><ShieldCheck className="h-4 w-4 text-teal-600" />Prices, suppliers, batch numbers and your full stock are never shown to other hospitals.</p>
        </div>
      )}
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ browse: details
export function ListingDetailModal({ listing, onClose, onRequest }) {
  if (!listing) return null;
  const h = listing.hospital;
  return (
    <Modal open onClose={onClose} size="md" title={resourceName(listing)} subtitle={resourceSub(listing)}
      footer={<><button className="btn btn-outline" onClick={onClose}>Close</button><button className="btn btn-primary" onClick={() => onRequest(listing)}><Send className="h-4 w-4" />Request this resource</button></>}>
      <div className="mb-3 flex flex-wrap gap-2"><TypeBadge type={listing.resourceType} /><UrgencyBadge urgency={listing.urgency} /><ListingStatusBadge status={listing.status} /></div>
      <div className="card px-4 py-1">
        <Row label="Sharing hospital">{h?.name}{h?.city ? ` · ${h.city}` : ''}</Row>
        <Row label="Available now"><b>{num(listing.availableQuantity)}</b> {unitLabel(listing, listing.availableQuantity)}</Row>
        {listing.kind === 'medicine' ? (
          <>
            {listing.medicine?.genericName && <Row label="Generic name">{listing.medicine.genericName}</Row>}
            {listing.medicine?.manufacturer && <Row label="Manufacturer">{listing.medicine.manufacturer}</Row>}
            <Row label="Earliest expiry">{fmtDate(listing.nearestExpiry)}</Row>
            <Row label="Batches available">{listing.batchCount}</Row>
          </>
        ) : (
          <>
            <Row label="Earliest collection">{fmtDate(listing.earliestCollection)}</Row>
            <Row label="Earliest expiry">{fmtDate(listing.nearestExpiry)}</Row>
            <Row label="Release status">{listing.releaseStatus}</Row>
          </>
        )}
        <Row label="Listed on">{fmtDate(listing.createdAt)}</Row>
        <Row label="Last updated">{fmtDate(listing.updatedAt)}</Row>
      </div>
      {listing.notes && <p className="mt-3 rounded-lg bg-ink-50 px-3 py-2 text-sm text-ink-700"><b>Note from the hospital:</b> {listing.notes}</p>}
      {listing.kind === 'blood' && <div className="mt-3"><Note tone="teal"><Droplets className="mr-1 inline h-4 w-4" />{BLOOD_NOTE}</Note></div>}
      <p className="mt-3 text-xs text-ink-500">Batch numbers, exact stock and pickup instructions are shared only after the hospital approves your request.</p>
    </Modal>
  );
}

// ------------------------------------------------------------------------------------------------ Hospital A: submit a request
export function RequestModal({ listing, onClose, onSent }) {
  const { user } = useAuth();
  const [key] = useState(newKey); // sent with the request, so a double click cannot create two
  const [f, setF] = useState({ requestedQuantity: '', urgency: listing?.urgency || 'routine', reason: '', contactName: user?.name || '', contactPhone: user?.phone || '', contactNotes: '', requiredBy: '', compatibilityAcknowledged: false });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');
  if (!listing) return null;
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const qty = Number(f.requestedQuantity);
  const valid = Number.isInteger(qty) && qty >= 1 && qty <= listing.availableQuantity && f.reason.trim().length >= 5 && f.contactName.trim().length >= 2 && f.contactPhone.trim().length >= 5 && (listing.kind !== 'blood' || f.compatibilityAcknowledged);

  const send = async () => {
    setErr('');
    setSaving(true);
    try {
      const res = await api.post('/exchange/requests', { ...f, listingId: listing._id, requestedQuantity: qty, requiredBy: f.requiredBy || undefined, idempotencyKey: key });
      toast.success(res.data.message || 'Request sent');
      onSent(res.data.data);
    } catch (e) { setErr(errMsg(e)); } finally { setSaving(false); }
  };

  return (
    <Modal open onClose={onClose} size="md" title="Request this resource" subtitle={`${resourceName(listing)} · from ${listing.hospital?.name}`}
      footer={<><button className="btn btn-outline" onClick={onClose}>Cancel</button><button className="btn btn-primary" disabled={!valid || saving} onClick={send}>{saving && <Spinner className="h-4 w-4 text-white" />}<Send className="h-4 w-4" />Send request</button></>}>
      <div className="space-y-4">
        {err && <Note tone="red">{err}</Note>}
        <Note tone="blue"><Building2 className="mr-1 inline h-4 w-4" />Sending this request does not reserve anything. The owner hospital reviews it and may approve all, part, or none of it.</Note>
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label={`Quantity needed (max ${num(listing.availableQuantity)})`} type="number" min="1" max={listing.availableQuantity} value={f.requestedQuantity} onChange={set('requestedQuantity')} />
          <Select label="Urgency" value={f.urgency} onChange={set('urgency')}>{Object.entries(URGENCY).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</Select>
        </div>
        <Textarea label="Reason / clinical need (no patient names or IDs)" maxLength={1000} value={f.reason} onChange={set('reason')} placeholder="e.g. Emergency oncology case, supplier out of stock for 3 days" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Contact person" value={f.contactName} onChange={set('contactName')} />
          <Input label="Contact phone" value={f.contactPhone} onChange={set('contactPhone')} />
          <Input label="Needed by (optional)" type="date" min={toInputDate(Date.now())} value={f.requiredBy} onChange={set('requiredBy')} />
          <Input label="Pickup / coordination notes (optional)" maxLength={500} value={f.contactNotes} onChange={set('contactNotes')} />
        </div>
        {listing.kind === 'blood' && (
          <div className="space-y-2">
            <Note tone="teal">{BLOOD_NOTE}</Note>
            <Checkbox checked={f.compatibilityAcknowledged} onChange={(e) => setF({ ...f, compatibilityAcknowledged: e.target.checked })} label="I understand: our blood bank will perform compatibility testing and screening checks before any unit is issued." />
          </div>
        )}
      </div>
    </Modal>
  );
}
