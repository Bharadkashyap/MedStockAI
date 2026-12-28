import { useNavigate } from 'react-router-dom';
import { Building2, Clock, Droplets, Pill, Share2, Trash2, Users, CheckCircle2 } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import { Badge, Note, PageHeader, PageLoader, Panel, StatCard } from '../../components/ui';
import { REQUEST_STATUS, URGENCY, fmtDateTime, num } from '../../utils/format';

const upt = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return `${d ? d + 'd ' : ''}${h}h ${m}m`; };

export default function SuperDashboard() {
  const nav = useNavigate();
  const { data, loading } = useFetch('/admin/overview');
  if (loading || !data) return <PageLoader />;
  const c = data.cards, h = data.health;
  return (
    <>
      <PageHeader title="System overview" subtitle="All registered hospitals, their stock, requests and system health." />
      {c.pending > 0 && (
        <div className="mb-5"><Note tone="amber"><div className="flex flex-wrap items-center justify-between gap-2"><span><b>{c.pending}</b> hospital registration(s) are waiting for your approval.</span><button className="btn btn-primary btn-sm" onClick={() => nav('/hospitals')}>Review now</button></div></Note></div>
      )}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Building2} tone="purple" label="Hospitals" value={c.hospitals} hint={`${c.approved} approved · ${c.suspended} suspended · ${c.deactivated} deactivated`} onClick={() => nav('/hospitals')} />
        <StatCard icon={Clock} tone="pink" label="Awaiting approval" value={c.pending} onClick={() => nav('/hospitals')} />
        <StatCard icon={Users} tone="teal" label="System users" value={c.users} onClick={() => nav('/admin-users')} />
        <StatCard icon={Share2} tone="purple" label="Open requests" value={c.openRequests} hint={`${c.pendingRequests} pending · ${c.completedRequests} completed`} onClick={() => nav('/system-requests')} />
        <StatCard icon={Pill} tone="purple" label="Medicine units available" value={num(c.medicineUnits)} onClick={() => nav('/system-inventory')} />
        <StatCard icon={Droplets} tone="blue" label="Blood units available" value={num(c.bloodUnits)} onClick={() => nav('/system-inventory')} />
        <StatCard icon={Trash2} tone="pink" label="Pending disposals" value={c.pendingDisposals} hint="Waiting for Hospital Admins" />
        <StatCard icon={CheckCircle2} tone="green" label="Database" value={h.database} hint={`Uptime ${upt(h.uptimeSeconds)}`} />
      </div>
      <div className="grid gap-5 xl:grid-cols-3">
        <Panel title="Pending / overdue requests" className="xl:col-span-2" bodyClassName="p-0" action={<button className="btn btn-ghost btn-sm text-brand-600" onClick={() => nav('/system-requests')}>View all</button>}>
          <DataTable embedded minWidth="min-w-[540px]" pageSize={5} rows={data.pendingRequests} emptyTitle="No open requests" columns={[
            { key: 'requestNumber', header: 'Request', cell: (r) => <span className="font-mono text-xs font-semibold text-ink-900">{r.requestNumber}</span> },
            { key: 'type', header: 'Type', cell: (r) => <Badge tone={r.type === 'blood' ? 'pink' : 'purple'}>{r.type}</Badge> },
            { key: 'route', header: 'From → To', accessor: (r) => `${r.from} ${r.to}`, cell: (r) => <span className="text-xs text-ink-600">{r.from} → {r.to}</span> },
            { key: 'urgency', header: 'Urgency', cell: (r) => <Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge> },
            { key: 'status', header: 'Status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge> },
            { key: 'ageHours', header: 'Age', align: 'right', cell: (r) => <span className={`whitespace-nowrap ${r.overdue ? 'font-semibold text-red-600' : 'text-ink-700'}`}>{r.ageHours}h{r.overdue ? ' · overdue' : ''}</span> },
          ]} />
        </Panel>
        <div className="space-y-5">
          <Panel title="Platform user summary">
            <ul className="divide-y divide-ink-100 text-[13px] tabular-nums">
              <li className="flex items-center justify-between py-2 first:pt-0"><span className="text-ink-600">Total registered users</span><b className="text-ink-900">{num(data.userSummary?.totalUsers ?? c.users)}</b></li>
              <li className="flex items-center justify-between py-2"><span className="text-ink-600">Active user accounts</span><b className="text-ink-900">{num(data.userSummary?.activeUsers ?? c.activeUsers ?? 0)}</b></li>
              <li className="flex items-center justify-between py-2"><span className="text-ink-600">Hospital accounts</span><b className="text-ink-900">{num(data.userSummary?.hospitalUsers ?? 0)}</b></li>
              <li className="flex items-center justify-between py-2 last:pb-0"><span className="text-ink-600">Platform admins</span><b className="text-ink-900">{num(data.userSummary?.superAdmins ?? 0)}</b></li>
            </ul>
          </Panel>
          <Panel title="System health" action={<button className="btn btn-ghost btn-sm text-teal-700 hover:text-teal-900" onClick={() => nav('/system-errors')}>Error Logs →</button>}>
            <ul className="divide-y divide-ink-100 text-[13px] tabular-nums">
              <li className="flex items-center justify-between py-1.5 first:pt-0"><span className="text-ink-500">Database</span><Badge tone={h.database === 'connected' ? 'green' : 'red'}>{h.database}</Badge></li>
              <li className="flex items-center justify-between py-1.5"><span className="text-ink-500">Name</span><b className="font-mono text-xs text-ink-900">{h.dbName}</b></li>
              <li className="flex items-center justify-between py-1.5"><span className="text-ink-500">Memory</span><b className="text-ink-900">{h.memoryMb} MB</b></li>
              <li className="flex items-center justify-between py-1.5"><span className="text-ink-500">Node</span><b className="font-mono text-xs text-ink-900">{h.node}</b></li>
              <li className="flex items-center justify-between py-1.5"><span className="text-ink-500">Last alert scan</span><b className="text-ink-900 text-xs">{h.lastAlertScanAt ? fmtDateTime(h.lastAlertScanAt) : 'Not yet'}</b></li>
              {Object.entries(h.collections).map(([k, v]) => <li key={k} className="flex items-center justify-between py-1.5 last:pb-0"><span className="capitalize text-ink-500">{k}</span><b className="text-ink-900">{num(v)}</b></li>)}
            </ul>
          </Panel>
        </div>
      </div>
      <div className="mt-5">
        <h3 className="mb-2.5 text-[15px] font-bold text-ink-900">Organisation-wise activity (last 30 days)</h3>
        <DataTable exportName="organisation-activity" rows={data.organisations} columns={[
          { key: 'name', header: 'Hospital', accessor: (o) => `${o.name} ${o.city || ''}`, cell: (o) => <div><p className="font-semibold text-ink-900">{o.name}</p><p className="text-xs text-ink-500">{o.code} · {o.city}</p></div> },
          { key: 'status', header: 'Status', cell: (o) => <Badge tone={o.status === 'approved' ? 'green' : 'amber'}>{o.status}</Badge> },
          { key: 'actions30d', header: 'Actions', align: 'right' },
          { key: 'activeUsers30d', header: 'Active users', align: 'right' },
          { key: 'sellableUnits', header: 'Medicine units', align: 'right', cell: (o) => num(o.sellableUnits) },
          { key: 'lowStock', header: 'Low-stock items', align: 'right' },
          { key: 'bloodAvailable', header: 'Blood units', align: 'right' },
          { key: 'lastActivity', header: 'Last activity', accessor: (o) => o.lastActivity || '', cell: (o) => (o.lastActivity ? fmtDateTime(o.lastActivity) : '-') },
        ]} />
      </div>
    </>
  );
}
