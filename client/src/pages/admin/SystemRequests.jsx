import { useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, CheckCircle2, Clock, Share2 } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import DataTable from '../../components/DataTable';
import { Badge, PageHeader, PageLoader, StatCard } from '../../components/ui';
import { REQUEST_STATUS, URGENCY, fmtDateTime, shortDay } from '../../utils/format';

const tip = { contentStyle: { borderRadius: 12, border: '1px solid #DDD4F8', boxShadow: '0 8px 24px -8px rgba(139,117,232,.16)', fontSize: 12, color: '#28283D' } };

// `embedded` = shown as a tab inside the Resource Exchange monitor
export default function SystemRequests({ embedded = false }) {
  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const { data, loading } = useFetch('/admin/requests', { status: status || undefined, type: type || undefined });
  if (!data && loading) return <PageLoader />;
  const sum = (s) => (data?.byStatus || []).filter((b) => b.status === s).reduce((a, b) => a + b.count, 0);
  const overdue = (data?.rows || []).filter((r) => r.overdue).length;
  return (
    <>
      {!embedded && <PageHeader title="Request activity" subtitle={`Medicine and blood requests between hospitals. Pending requests older than ${data?.alertHours ?? 24} hours are flagged overdue.`} />}
      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard icon={Clock} tone="amber" label="Pending" value={sum('pending')} />
        <StatCard icon={Share2} tone="purple" label="Approved / dispatched" value={sum('accepted') + sum('dispatched')} />
        <StatCard icon={CheckCircle2} tone="green" label="Received" value={sum('received')} hint={`${sum('rejected')} rejected · ${sum('cancelled')} cancelled`} />
        <StatCard icon={AlertTriangle} tone="red" label="Overdue (in list)" value={overdue} />
      </div>
      <div className="card mb-5 p-5">
        <h3 className="mb-3 font-bold text-ink-800">Requests created, last 30 days</h3>
        {data?.byDay?.length ? <div className="h-52"><ResponsiveContainer><BarChart data={data.byDay} margin={{ left: -20, right: 8 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#E8E6F0" vertical={false} /><XAxis dataKey="date" tickFormatter={shortDay} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} /><YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#70738A' }} axisLine={false} tickLine={false} />
          <Tooltip {...tip} labelFormatter={shortDay} formatter={(v) => [v, 'Requests']} /><Bar dataKey="count" fill="#91C9EF" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer></div> : <p className="py-8 text-center text-sm text-ink-500">No requests in the last 30 days.</p>}
      </div>
      <DataTable loading={loading} rows={data?.rows || []} exportName="requests" pageSize={10}
        toolbar={<><select className="input !w-auto" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status"><option value="">All statuses</option>{Object.entries(REQUEST_STATUS).map(([k, v]) => <option key={k} value={k}>{v[1]}</option>)}</select>
          <select className="input !w-auto" value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">Medicine & blood</option><option value="medicine">Medicine</option><option value="blood">Blood</option></select></>}
        columns={[
          { key: 'requestNumber', header: 'Request', cell: (r) => <div><p className="font-bold">{r.requestNumber}</p><p className="text-xs text-ink-500">{fmtDateTime(r.createdAt)}</p></div> },
          { key: 'type', header: 'Type', cell: (r) => <Badge tone={r.type === 'blood' ? 'red' : 'blue'}>{r.type}</Badge> },
          { key: 'item', header: 'Item', accessor: (r) => (r.type === 'medicine' ? `${r.medicine?.name} ${r.medicine?.quantity}` : `${r.blood?.bloodGroup} ${r.blood?.component} ${r.blood?.units}`), cell: (r) => (r.type === 'medicine' ? `${r.medicine?.quantity} × ${r.medicine?.name}${r.medicine?.strength ? ' ' + r.medicine.strength : ''}` : `${r.blood?.units} × ${r.blood?.bloodGroup} ${r.blood?.component}`) },
          { key: 'route', header: 'From → To', accessor: (r) => `${r.fromHospital?.name} ${r.toHospital?.name}`, cell: (r) => <span className="text-xs">{r.fromHospital?.name} → {r.toHospital?.name}</span> },
          { key: 'urgency', header: 'Urgency', cell: (r) => <Badge tone={URGENCY[r.urgency][0]}>{URGENCY[r.urgency][1]}</Badge> },
          { key: 'status', header: 'Status', cell: (r) => <Badge tone={REQUEST_STATUS[r.status][0]}>{REQUEST_STATUS[r.status][1]}</Badge> },
          { key: 'ageHours', header: 'Age', align: 'right', cell: (r) => <span className={r.overdue ? 'font-bold text-red-600' : ''}>{r.ageHours}h{r.overdue ? ' · overdue' : ''}</span> },
        ]} />
    </>
  );
}
