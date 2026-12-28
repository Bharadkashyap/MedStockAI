import { useNavigate } from 'react-router-dom';
import { Droplets, ShieldQuestion, Lock, CalendarClock, Inbox, Send, ListChecks, AlertTriangle } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import { Badge, EmptyState, PageHeader, PageLoader, Panel, StatCard } from '../../components/ui';
import HospitalIdentityBanner from '../../components/HospitalIdentityBanner';
import { REQUEST_STATUS, URGENCY, fmtDate, fmtDateTime } from '../../utils/format';

const TILE = { ok: 'border-success-200 bg-success-50/70 text-success-700', low: 'border-warning-200 bg-warning-50/80 text-warning-700', out: 'border-danger-200 bg-danger-50/80 text-danger-700' };
const LABEL = { ok: 'In stock', low: 'Low', out: 'None' };

export default function BloodDashboard() {
  const nav = useNavigate();
  const { user } = useAuth();
  const { data, loading, error } = useFetch('/dashboard');
  if (loading) return <PageLoader />;
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  const c = data.cards;

  return (
    <>
      {/* Prominent Hospital Identity Banner for Blood Bank Staff */}
      <HospitalIdentityBanner hospital={data.hospital} user={user} />

      <PageHeader title={`Hello, ${user.name.split(' ')[0]}`} subtitle="Blood bank overview: availability by group, expiring units and request activity."
        actions={<>
          <button className="btn btn-primary" onClick={() => nav('/blood')}><Droplets className="h-4 w-4" /> Blood inventory</button>
          <button className="btn btn-outline" onClick={() => nav('/blood/network')}>Find blood</button>
        </>} />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Droplets} tone="blue" label="Available units" value={c.available} hint={`${c.reserved} reserved`} onClick={() => nav('/blood')} />
        <StatCard icon={ShieldQuestion} tone="pink" label="Pending screening" value={c.pendingScreening} hint="Held in quarantine" onClick={() => nav('/blood')} />
        <StatCard icon={Lock} tone="purple" label="Quarantined" value={c.quarantined} onClick={() => nav('/blood')} />
        <StatCard icon={AlertTriangle} tone="amber" label="Groups low / empty" value={c.lowGroups} hint={`Threshold: ${data.threshold} unit(s)`} />
        <StatCard icon={CalendarClock} tone="pink" label="Expiring soon" value={c.expiringSoon} onClick={() => nav('/blood')} />
        <StatCard icon={Inbox} tone="teal" label="Incoming requests" value={c.incomingRequests} onClick={() => nav('/requests')} />
        <StatCard icon={Send} tone="purple" label="Outgoing requests" value={c.outgoingRequests} onClick={() => nav('/requests')} />
        <StatCard icon={ListChecks} tone="green" label="My open tasks" value={c.openTasks} onClick={() => nav('/tasks')} />
      </div>

      <Panel title="Availability by blood group" className="mt-5">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          {data.groups.map((g) => (
            <div key={g.group} className={`rounded-lg border p-3 text-center transition ${TILE[g.status]}`}>
              <p className="text-xl font-bold tracking-tight">{g.group}</p>
              <p className="mt-0.5 text-lg font-bold tabular-nums">{g.available}</p>
              <p className="text-[11px] font-semibold opacity-80">{LABEL[g.status]}</p>
            </div>
          ))}
        </div>
      </Panel>

      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Panel title="Expiring blood units" action={<button className="btn btn-ghost btn-sm text-brand-600" onClick={() => nav('/blood')}>View all</button>}>
          {data.expiringList.length === 0 ? <EmptyState title="Nothing expiring soon" /> : (
            <div className="divide-y divide-ink-100">
              {data.expiringList.map((u) => (
                <div key={u._id} className="-mx-2 flex items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition hover:bg-ink-50/80">
                  <div><p className="font-semibold text-ink-900">{u.unitNumber} · {u.bloodGroup}</p><p className="text-xs text-ink-500">{u.component} · {u.status}</p></div>
                  <div className="text-right"><Badge tone={u.expired ? 'red' : 'amber'}>{u.expired ? 'Expired' : `${u.daysLeft} day(s) left`}</Badge><p className="mt-0.5 text-xs text-ink-500 tabular-nums">{fmtDate(u.expiryDate)}</p></div>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <Panel title="Recent blood requests" action={<button className="btn btn-ghost btn-sm text-brand-600" onClick={() => nav('/requests')}>View all</button>}>
          {data.recentRequests.length === 0 ? <EmptyState title="No requests yet" /> : (
            <div className="divide-y divide-ink-100">
              {data.recentRequests.map((r) => (
                <div key={r._id} onClick={() => nav(`/requests?open=${r._id}`)} className="-mx-2 flex cursor-pointer items-center justify-between gap-3 rounded-lg px-2 py-2.5 text-sm transition hover:bg-ink-50/80">
                  <div><p className="font-semibold text-ink-900">{r.requestNumber} · {r.blood?.units} × {r.blood?.bloodGroup} {r.blood?.component}</p><p className="text-xs text-ink-500">{r.direction === 'incoming' ? 'From' : 'To'} {r.other} · {fmtDateTime(r.createdAt)}</p></div>
                  <div className="flex shrink-0 gap-1.5"><Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge><Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge></div>
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}
