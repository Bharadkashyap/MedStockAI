import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Building2, CheckCircle2, ChevronLeft, ChevronRight, Clock, HeartPulse, ScrollText, XCircle } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import { Badge, EmptyState, Note, PageHeader, PageLoader, Select, StatCard, Tabs } from '../../components/ui';
import SystemInventory from './SystemInventory';
import SystemRequests from './SystemRequests';
import { fmtDateTime, num, shortDay } from '../../utils/format';
import { STATUS, StatusBadge, TYPE_LABELS, UrgencyBadge } from '../exchange/shared';

const tip = { contentStyle: { borderRadius: 12, border: '1px solid #DDD4F8', boxShadow: '0 8px 24px -8px rgba(139,117,232,.16)', fontSize: 12, color: '#28283D' } };

// Resource Exchange monitoring for the Super Admin. Monitor only: the platform can watch resource sharing but never
// approves, reserves, dispatches or moves stock. Stock availability and request activity are read-only tabs here.
const TABS = [{ value: 'exchange', label: 'Resource Exchange' }, { value: 'stock', label: 'Stock availability' }, { value: 'requests', label: 'Request activity' }];
export default function SystemExchange() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some((t) => t.value === params.get('tab')) ? params.get('tab') : 'exchange';
  return (
    <>
      <PageHeader title="Resource Exchange" subtitle="Platform-wide monitoring of emergency resource sharing, stock availability and hospital requests. Read-only: approvals, reservations, dispatch and stock changes stay with each hospital's authorised staff." />
      <div className="mb-5"><Tabs value={tab} onChange={(v) => setParams(v === 'exchange' ? {} : { tab: v })} tabs={TABS} /></div>
      {tab === 'exchange' && <ExchangeMonitor />}
      {tab === 'stock' && <SystemInventory embedded />}
      {tab === 'requests' && <SystemRequests embedded />}
    </>
  );
}

function ExchangeMonitor() {
  const { data, loading, error } = useFetch('/exchange/admin/summary');
  const { data: audit } = useFetch('/exchange/admin/audit', { limit: 40 });
  const [status, setStatus] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const { data: list } = useFetch('/exchange/admin/requests', { status: status || undefined, kind: kind || undefined, page, limit: 10 });
  useEffect(() => setPage(1), [status, kind]);

  if (loading && !data) return <PageLoader />;
  if (error) return <Note tone="red">{error}</Note>;
  const s = (k) => data.requests.byStatus[k] || 0;

  return (
    <>
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={HeartPulse} tone="purple" label="Shared listings" value={num(data.listings.total)} hint={`${data.listings.open} open · ${data.listings.byKind.medicine || 0} medicine · ${data.listings.byKind.blood || 0} blood`} />
        <StatCard icon={Building2} tone="blue" label="Participating hospitals" value={num(data.participation.hospitals)} hint={`${data.participation.publishing} sharing · ${data.participation.requesting} requesting`} />
        <StatCard icon={Clock} tone="amber" label="Pending / under review" value={num(s('PENDING') + s('UNDER_REVIEW'))} hint={`${data.requests.total} requests in total`} />
        <StatCard icon={CheckCircle2} tone="green" label="Completed" value={num(s('COMPLETED'))} hint={`${s('REJECTED')} rejected · ${s('CANCELLED')} cancelled`} />
      </div>
      <div className="mb-5 grid gap-4 xl:grid-cols-3">
        <div className="card p-5 xl:col-span-2">
          <h3 className="mb-3 font-bold text-ink-800">Requests created, last 30 days</h3>
          {data.byDay.length ? <div className="h-52"><ResponsiveContainer><BarChart data={data.byDay} margin={{ left: -20, right: 8 }}><CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><Tooltip {...tip} labelFormatter={shortDay} /><Bar dataKey="count" name="Requests" fill="#A78BFA" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <p className="py-10 text-center text-sm text-ink-500">No requests in the last 30 days.</p>}
        </div>
        <div className="card p-5">
          <h3 className="mb-3 font-bold text-ink-800">Requests by status</h3>
          <div className="space-y-2">{Object.entries(STATUS).map(([k, v]) => <div key={k} className="flex items-center justify-between text-sm"><Badge tone={v[0]}>{v[1]}</Badge><span className="font-bold text-ink-800">{num(s(k))}</span></div>)}</div>
        </div>
      </div>

      <div className="card mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 p-4">
          <h3 className="font-bold text-ink-800">Request activity</h3>
          <div className="flex gap-2"><Select className="w-40" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Medicine and blood</option><option value="medicine">Medicine</option><option value="blood">Blood</option></Select><Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</Select></div>
        </div>
        {!list?.items.length ? <EmptyState icon={XCircle} title="No requests" text="Nothing matches these filters yet." /> : (
          <>
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="border-b border-ink-100 bg-ink-50/60 text-left text-xs font-semibold uppercase tracking-wide text-ink-500"><th className="px-4 py-2.5">Request</th><th className="px-4 py-2.5">Resource</th><th className="px-4 py-2.5">From (owner)</th><th className="px-4 py-2.5">To (requester)</th><th className="px-4 py-2.5">Qty</th><th className="px-4 py-2.5">Urgency</th><th className="px-4 py-2.5">Status</th><th className="px-4 py-2.5">Updated</th></tr></thead>
              <tbody>{list.items.map((r) => <tr key={r._id} className="border-b border-ink-100 last:border-0"><td className="px-4 py-3 font-semibold text-brand-700">{r.requestNumber}</td><td className="px-4 py-3"><p className="font-medium text-ink-800">{r.resource}</p><p className="text-xs text-ink-500">{TYPE_LABELS[r.resourceType]}</p></td><td className="px-4 py-3">{r.ownerHospital?.name}</td><td className="px-4 py-3">{r.requesterHospital?.name}</td><td className="px-4 py-3">{num(r.requestedQuantity)}{r.approvedQuantity > 0 && <span className="text-xs text-ink-500"> ({r.approvedQuantity} approved)</span>}</td><td className="px-4 py-3"><UrgencyBadge urgency={r.urgency} /></td><td className="px-4 py-3"><StatusBadge status={r.status} /></td><td className="whitespace-nowrap px-4 py-3 text-ink-500">{fmtDateTime(r.updatedAt)}</td></tr>)}</tbody></table></div>
            <div className="flex items-center justify-between px-4 py-3 text-sm text-ink-500"><span>{num(list.total)} requests</span><div className="flex items-center gap-2"><button className="btn btn-outline btn-sm" disabled={page <= 1} onClick={() => setPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button><span>Page {list.page} of {list.pages}</span><button className="btn btn-outline btn-sm" disabled={page >= list.pages} onClick={() => setPage(page + 1)}><ChevronRight className="h-4 w-4" /></button></div></div>
          </>
        )}
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        <div className="card">
          <h3 className="border-b border-ink-100 p-4 font-bold text-ink-800">Hospital participation</h3>
          {!data.participation.top.length ? <EmptyState icon={Building2} title="No participation yet" /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="bg-ink-50/60 text-left text-xs font-semibold uppercase text-ink-500"><th className="px-4 py-2.5">Hospital</th><th className="px-4 py-2.5">Listings</th><th className="px-4 py-2.5">Sent</th><th className="px-4 py-2.5">Received</th><th className="px-4 py-2.5">Fulfilled</th></tr></thead>
              <tbody>{data.participation.top.map((h) => <tr key={h._id} className="border-t border-ink-100"><td className="px-4 py-2.5"><p className="font-medium text-ink-800">{h.name}</p><p className="text-xs text-ink-500">{h.code}{h.city ? ` · ${h.city}` : ''}</p></td><td className="px-4 py-2.5">{h.published}</td><td className="px-4 py-2.5">{h.sent}</td><td className="px-4 py-2.5">{h.received}</td><td className="px-4 py-2.5">{h.completedGiven}</td></tr>)}</tbody></table></div>
          )}
        </div>
        <div className="card">
          <h3 className="flex items-center gap-2 border-b border-ink-100 p-4 font-bold text-ink-800"><ScrollText className="h-4 w-4 text-ink-400" />Exchange audit trail</h3>
          {!audit?.length ? <EmptyState icon={ScrollText} title="No exchange activity yet" /> : (
            <ul className="max-h-[420px] divide-y divide-ink-100 overflow-y-auto">{audit.map((a) => <li key={a._id} className="px-4 py-2.5 text-sm"><p className="text-ink-800">{a.summary}</p><p className="text-xs text-ink-500">{a.action} · {a.hospital?.name || 'platform'} · {fmtDateTime(a.createdAt)}</p></li>)}</ul>
          )}
        </div>
      </div>
    </>
  );
}
