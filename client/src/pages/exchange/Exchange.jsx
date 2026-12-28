import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';
import { Building2, CheckCircle2, ChevronLeft, ChevronRight, Droplets, HeartPulse, Inbox, Pause, Pencil, Pill, Play, Plus, Search, Send, Siren, Trash2, Truck } from 'lucide-react';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import { ConfirmDialog } from '../../components/Modal';
import { EmptyState, Input, Note, PageHeader, PageLoader, SearchableSelect, Select, StatCard, Tabs } from '../../components/ui';
import { BLOOD_COMPONENTS, BLOOD_GROUPS, URGENCY, fmtDate, num } from '../../utils/format';
import RequestsTab from './RequestsTab';
import { ListingDetailModal, PublishModal, RequestModal } from './ListingModals';
import { KindIcon, ListingStatusBadge, TYPE_LABELS, TypeBadge, UrgencyBadge, resourceName, resourceSub, unitLabel } from './shared';

export default function Exchange() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const tab = ['browse', 'outgoing', 'incoming', 'listings'].includes(params.get('tab')) ? params.get('tab') : 'browse';
  const openId = params.get('open');
  const [tick, setTick] = useState(0);
  const refresh = () => setTick((t) => t + 1);
  const { data: sum, reload: reloadSum } = useFetch('/exchange/summary', { t: tick });
  const go = (t, extra = {}) => setParams({ tab: t, ...extra }, { replace: false });
  const changed = () => { reloadSum(); refresh(); };

  return (
    <>
      <PageHeader title="Emergency Resource Exchange" subtitle="Share rare, emergency and critical-shortage medicines and screened blood with other registered hospitals, and request what yours is missing. Only items you choose to list are visible to others."
        actions={tab !== 'browse' && tab !== 'listings' ? null : <button className="btn btn-primary" onClick={() => go('listings', { publish: '1' })}><Plus className="h-4 w-4" />Share a resource</button>} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Pill} tone="purple" label="Shared medicine listings" value={sum ? num(sum.sharedMedicineListings) : '–'} hint="Available from other hospitals" onClick={() => go('browse')} />
        <StatCard icon={Droplets} tone="red" label="Shared blood availability" value={sum ? num(sum.sharedBloodUnits) : '–'} hint={sum ? `${sum.sharedBloodListings} listing(s), screened and released` : ''} onClick={() => go('browse')} />
        <StatCard icon={Siren} tone="amber" label="Urgent resources available" value={sum ? num(sum.urgentResources) : '–'} hint="Marked urgent or emergency" onClick={() => go('browse')} />
        <StatCard icon={Inbox} tone="blue" label="Awaiting my hospital's review" value={sum ? num(sum.awaitingMyReview) : '–'} hint="Incoming requests" onClick={() => go('incoming')} />
        <StatCard icon={Send} tone="teal" label="Requests submitted" value={sum ? num(sum.submitted) : '–'} hint={sum ? `${sum.submittedOpen} still open` : ''} onClick={() => go('outgoing')} />
        <StatCard icon={Truck} tone="purple" label="Approved, awaiting transfer" value={sum ? num(sum.awaitingTransfer.total) : '–'} hint={sum ? `${sum.awaitingTransfer.incoming} to send · ${sum.awaitingTransfer.outgoing} to receive` : ''} onClick={() => go('incoming')} />
        <StatCard icon={CheckCircle2} tone="green" label="Completed transfers" value={sum ? num(sum.completed) : '–'} hint="Stock updated at both hospitals" />
        <StatCard icon={HeartPulse} tone="blue" label="My active listings" value={sum ? num(sum.myActiveListings) : '–'} hint="Resources I share" onClick={() => go('listings')} />
      </div>

      <div className="mb-4">
        <Tabs value={tab} onChange={(t) => go(t)} tabs={[
          { value: 'browse', label: 'Browse resources' },
          { value: 'outgoing', label: 'My requests', count: sum?.submittedOpen },
          { value: 'incoming', label: 'Incoming requests', count: sum?.awaitingMyReview || undefined },
          { value: 'listings', label: 'My listings' },
        ]} />
      </div>

      {tab === 'browse' && <Browse role={user.role} onSent={(r) => { changed(); go('outgoing', { open: r._id }); }} />}
      {tab === 'outgoing' && <RequestsTab box="outgoing" openId={openId} refreshKey={tick} onOpen={() => go('outgoing')} onChanged={changed} />}
      {tab === 'incoming' && <RequestsTab box="incoming" openId={openId} refreshKey={tick} onOpen={() => go('incoming')} onChanged={changed} />}
      {tab === 'listings' && <MyListings autoPublish={params.get('publish') === '1'} onChanged={changed} onPublishClosed={() => go('listings')} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ browse other hospitals' listings
function Browse({ role, onSent }) {
  const [search, setSearch] = useState('');
  const [q, setQ] = useState('');
  const [f, setF] = useState({ resourceType: '', urgency: '', hospital: '', bloodGroup: '', component: '' });
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState(null);
  const [requesting, setRequesting] = useState(null);
  useEffect(() => { const t = setTimeout(() => { setQ(search); setPage(1); }, 300); return () => clearTimeout(t); }, [search]);
  const set = (k) => (e) => { setF({ ...f, [k]: e.target.value }); setPage(1); };
  const types = role === 'pharmacist' ? ['RARE_MEDICINE', 'EMERGENCY_MEDICINE', 'CRITICAL_SHORTAGE', 'NEAR_EXPIRY_SHARING'] : role === 'blood_bank_staff' ? ['BLOOD_AVAILABILITY'] : Object.keys(TYPE_LABELS);
  const showBlood = role === 'blood_bank_staff' || f.resourceType === 'BLOOD_AVAILABILITY' || (role === 'hospital_admin' && !f.resourceType);
  const { data, loading, error } = useFetch('/exchange/listings', { search: q || undefined, resourceType: f.resourceType || undefined, urgency: f.urgency || undefined, hospital: f.hospital || undefined, bloodGroup: f.bloodGroup || undefined, component: f.component || undefined, page, limit: 12 });

  return (
    <>
      <div className="card mb-4 p-4">
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="relative md:col-span-2"><Search className="pointer-events-none absolute left-3 top-[34px] h-4 w-4 text-ink-400" /><Input label="Search" className="[&_input]:pl-9" placeholder="Medicine name, category, blood group, component, hospital…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <SearchableSelect
            label="Resource type"
            value={f.resourceType}
            options={[{ value: '', label: 'All types' }, ...types.map((t) => ({ value: t, label: TYPE_LABELS[t] }))]}
            onChange={(val) => set('resourceType')({ target: { value: val } })}
            placeholder="All types"
          />
          <SearchableSelect
            label="Urgency"
            value={f.urgency}
            options={[{ value: '', label: 'Any urgency' }, ...Object.entries(URGENCY).map(([k, v]) => ({ value: k, label: v[1] }))]}
            onChange={(val) => set('urgency')({ target: { value: val } })}
            placeholder="Any urgency"
          />
          <Input label="Hospital" placeholder="Hospital or city" value={f.hospital} onChange={set('hospital')} />
          {showBlood && (
            <SearchableSelect
              label="Blood group"
              value={f.bloodGroup}
              options={[{ value: '', label: 'Any group' }, ...BLOOD_GROUPS.map((g) => ({ value: g, label: g }))]}
              onChange={(val) => set('bloodGroup')({ target: { value: val } })}
              placeholder="Any group"
            />
          )}
          {showBlood && (
            <SearchableSelect
              label="Blood component"
              value={f.component}
              options={[{ value: '', label: 'Any component' }, ...BLOOD_COMPONENTS.map((g) => ({ value: g, label: g }))]}
              onChange={(val) => set('component')({ target: { value: val } })}
              placeholder="Any component"
            />
          )}
        </div>
      </div>

      {loading && !data ? <PageLoader /> : error ? <Note tone="red">{error}</Note> : !data.items.length ? (
        <div className="card"><EmptyState icon={HeartPulse} title="No shared resources match" text="Hospitals publish rare, emergency and near-expiry items here. Try fewer filters, or check again later." /></div>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {data.items.map((l) => (
              <div key={l._id} className="card flex flex-col p-4 transition duration-150 hover:border-lavender-200 hover:shadow-card-hover">
                <div className="mb-2 flex flex-wrap items-center gap-1.5"><TypeBadge type={l.resourceType} /><UrgencyBadge urgency={l.urgency} /></div>
                <div className="flex items-start gap-3">
                  <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ring-1 ring-inset ${l.kind === 'blood' ? 'bg-blossom-50 text-blossom-600 ring-blossom-200' : 'bg-lavender-50 text-brand-600 ring-lavender-200'}`}><KindIcon kind={l.kind} /></div>
                  <div className="min-w-0"><p className="truncate font-bold text-ink-900">{resourceName(l)}</p><p className="truncate text-xs text-ink-500">{resourceSub(l)}</p></div>
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-[13px] text-ink-600"><Building2 className="h-4 w-4 shrink-0 text-ink-400" /><span className="truncate">{l.hospital?.name}{l.hospital?.city ? ` · ${l.hospital.city}` : ''}</span></div>
                <div className="mt-3 grid grid-cols-2 gap-2 text-sm tabular-nums">
                  <div className="rounded-lg bg-lavender-50/60 ring-1 ring-inset ring-lavender-200/60 px-3 py-2"><p className="text-[11px] font-medium text-ink-500">Available</p><p className="font-bold text-ink-900">{num(l.availableQuantity)} <span className="text-xs font-medium text-ink-500">{unitLabel(l, l.availableQuantity)}</span></p></div>
                  <div className="rounded-lg bg-ice-50/80 ring-1 ring-inset ring-ice-200/80 px-3 py-2"><p className="text-[11px] font-medium text-ink-500">Earliest expiry</p><p className="font-bold text-ink-900">{fmtDate(l.nearestExpiry)}</p></div>
                </div>
                <div className="mt-3 flex items-center justify-between"><ListingStatusBadge status={l.status} /><span className="text-xs text-ink-400">Updated {fmtDate(l.updatedAt)}</span></div>
                <div className="mt-4 flex gap-2"><button className="btn btn-outline btn-sm flex-1" onClick={() => setDetail(l)}>Details</button><button className="btn btn-primary btn-sm flex-1" onClick={() => setRequesting(l)}><Send className="h-4 w-4" />Request</button></div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-ink-500">
            <span>{num(data.total)} resource{data.total === 1 ? '' : 's'}</span>
            <div className="flex items-center gap-2"><button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button><span>Page {data.page} of {data.pages}</span><button className="btn btn-outline btn-sm" disabled={page >= data.pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></button></div>
          </div>
        </>
      )}
      <ListingDetailModal listing={detail} onClose={() => setDetail(null)} onRequest={(l) => { setDetail(null); setRequesting(l); }} />
      {requesting && <RequestModal listing={requesting} onClose={() => setRequesting(null)} onSent={(r) => { setRequesting(null); onSent(r); }} />}
    </>
  );
}

// ------------------------------------------------------------------------------------------------ my listings (owner)
function MyListings({ autoPublish, onChanged, onPublishClosed }) {
  const { data, loading, error, reload } = useFetch('/exchange/listings/mine');
  const [publishing, setPublishing] = useState(false);
  const [editing, setEditing] = useState(null);
  const [withdraw, setWithdraw] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (autoPublish) setPublishing(true); }, [autoPublish]);
  const saved = () => { setPublishing(false); setEditing(null); reload(); onChanged(); onPublishClosed(); };

  const state = async (l, action) => {
    setBusy(true);
    try { const res = await api.patch(`/exchange/listings/${l._id}/state`, { action }); toast.success(res.data.message); setWithdraw(null); reload(); onChanged(); } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  };

  return (
    <div className="card">
      {loading && !data ? <PageLoader /> : error ? <div className="p-5"><Note tone="red">{error}</Note></div> : !data.length ? (
        <EmptyState icon={HeartPulse} title="You are not sharing anything yet" text="Publish a rare, emergency, critical-shortage or near-expiry item, or screened blood, so other hospitals can request it." action={<button className="btn btn-primary" onClick={() => setPublishing(true)}><Plus className="h-4 w-4" />Share a resource</button>} />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-ink-100 bg-ink-50/60 text-left text-xs font-semibold uppercase tracking-wide text-ink-500"><th className="px-4 py-2.5">Resource</th><th className="px-4 py-2.5">Type</th><th className="px-4 py-2.5">Offered</th><th className="px-4 py-2.5">Reserved</th><th className="px-4 py-2.5">Shared</th><th className="px-4 py-2.5">Available now</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Updated</th><th className="px-4 py-2.5" /></tr></thead>
            <tbody>
              {data.map((l) => (
                <tr key={l._id} className={`border-b border-ink-100 last:border-0 ${l.isOpen ? '' : 'opacity-60'}`}>
                  <td className="px-4 py-3"><div className="flex items-center gap-2"><KindIcon kind={l.kind} className="h-4 w-4 text-ink-400" /><div><p className="font-semibold text-ink-800">{resourceName(l)}</p>{l.waitingRequests > 0 && <p className="text-xs font-semibold text-amber-700">{l.waitingRequests} request(s) waiting</p>}</div></div></td>
                  <td className="px-4 py-3"><div className="flex flex-col items-start gap-1"><TypeBadge type={l.resourceType} /><UrgencyBadge urgency={l.urgency} /></div></td>
                  <td className="px-4 py-3">{num(l.offeredQuantity)}</td>
                  <td className="px-4 py-3">{num(l.committedQuantity)}</td>
                  <td className="px-4 py-3">{num(l.transferredQuantity)}</td>
                  <td className="px-4 py-3 font-bold">{num(l.availableQuantity)}</td>
                  <td className="px-4 py-3"><ListingStatusBadge status={l.status} /></td>
                  <td className="whitespace-nowrap px-4 py-3 text-ink-500">{fmtDate(l.updatedAt)}</td>
                  <td className="px-4 py-3">
                    {l.isOpen && (
                      <div className="flex justify-end gap-1">
                        <button className="btn btn-ghost btn-sm" title="Edit" onClick={() => setEditing(l)}><Pencil className="h-4 w-4" /></button>
                        {l.status === 'PAUSED'
                          ? <button className="btn btn-ghost btn-sm" title="Resume sharing" disabled={busy} onClick={() => state(l, 'resume')}><Play className="h-4 w-4" /></button>
                          : <button className="btn btn-ghost btn-sm" title="Pause sharing" disabled={busy} onClick={() => state(l, 'pause')}><Pause className="h-4 w-4" /></button>}
                        <button className="btn btn-ghost btn-sm text-red-600" title="Withdraw" onClick={() => setWithdraw(l)}><Trash2 className="h-4 w-4" /></button>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {(publishing || editing) && <PublishModal open listing={editing} onClose={() => { setPublishing(false); setEditing(null); onPublishClosed(); }} onSaved={saved} />}
      <ConfirmDialog open={!!withdraw} onClose={() => setWithdraw(null)} onConfirm={() => state(withdraw, 'withdraw')} loading={busy} danger title="Withdraw this listing?" confirmText="Withdraw"
        message={withdraw ? `${resourceName(withdraw)} will no longer be visible. Requests still waiting for a decision are rejected automatically. This is blocked while approved requests depend on it.` : ''} />
    </div>
  );
}
