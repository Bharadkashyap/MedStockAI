import { useNavigate } from 'react-router-dom';
import { Droplets, ShieldQuestion, Lock, CalendarClock, Inbox, Send, ListChecks, AlertTriangle } from 'lucide-react';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import { Badge, EmptyState, PageHeader, PageLoader, StatCard } from '../components/ui';
import HospitalIdentityBanner from '../components/HospitalIdentityBanner';
import { REQUEST_STATUS, URGENCY, fmtDate, fmtDateTime } from '../utils/format';

const TILE = { ok: 'border-emerald-200 bg-emerald-50 text-emerald-800', low: 'border-amber-200 bg-amber-50 text-amber-800', out: 'border-red-200 bg-red-50 text-red-800' };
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
        <StatCard icon={Droplets} tone="red" label="Available units" value={c.available} hint={`${c.reserved} reserved`} onClick={() => nav('/blood')} />
        <StatCard icon={ShieldQuestion} tone="amber" label="Pending screening" value={c.pendingScreening} hint="Held in quarantine" onClick={() => nav('/blood')} />
        <StatCard icon={Lock} tone="purple" label="Quarantined" value={c.quarantined} onClick={() => nav('/blood')} />
        <StatCard icon={AlertTriangle} tone="amber" label="Groups low / empty" value={c.lowGroups} hint={`Threshold: ${data.threshold} unit(s)`} />
        <StatCard icon={CalendarClock} tone="red" label="Expiring soon" value={c.expiringSoon} onClick={() => nav('/blood')} />
        <StatCard icon={Inbox} tone="blue" label="Incoming requests" value={c.incomingRequests} onClick={() => nav('/requests')} />
        <StatCard icon={Send} tone="teal" label="Outgoing requests" value={c.outgoingRequests} onClick={() => nav('/requests')} />
        <StatCard icon={ListChecks} tone="green" label="My open tasks" value={c.openTasks} onClick={() => nav('/tasks')} />
      </div>

      <div className="card mt-6 p-5">
        <h3 className="mb-3 font-bold text-ink-900">Availability by blood group</h3>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-8">
          {data.groups.map((g) => (
            <div key={g.group} className={`rounded-xl border p-3 text-center ${TILE[g.status]}`}>
              <p className="text-2xl font-extrabold">{g.group}</p>
              <p className="text-xl font-bold">{g.available}</p>
              <p className="text-xs font-semibold">{LABEL[g.status]}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <div className="card p-5">
          <h3 className="mb-3 font-bold text-ink-900">Expiring blood units</h3>
          {data.expiringList.length === 0 ? <EmptyState title="Nothing expiring soon" /> : (
            <div className="divide-y divide-ink-100">
              {data.expiringList.map((u) => (
                <div key={u._id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div><p className="font-semibold">{u.unitNumber} · {u.bloodGroup}</p><p className="text-xs text-ink-500">{u.component} · {u.status}</p></div>
                  <div className="text-right"><Badge tone={u.expired ? 'red' : 'amber'}>{u.expired ? 'Expired' : `${u.daysLeft} day(s) left`}</Badge><p className="mt-0.5 text-xs text-ink-500">{fmtDate(u.expiryDate)}</p></div>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="card p-5">
          <h3 className="mb-3 font-bold text-ink-900">Recent blood requests</h3>
          {data.recentRequests.length === 0 ? <EmptyState title="No requests yet" /> : (
            <div className="divide-y divide-ink-100">
              {data.recentRequests.map((r) => (
                <div key={r._id} onClick={() => nav(`/requests?open=${r._id}`)} className="flex cursor-pointer items-center justify-between gap-3 py-2.5 text-sm hover:bg-ink-50">
                  <div><p className="font-semibold">{r.requestNumber} · {r.blood?.units} x {r.blood?.bloodGroup} {r.blood?.component}</p><p className="text-xs text-ink-500">{r.direction === 'incoming' ? 'From' : 'To'} {r.other} · {fmtDateTime(r.createdAt)}</p></div>
                  <div className="flex gap-1"><Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge><Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge></div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
