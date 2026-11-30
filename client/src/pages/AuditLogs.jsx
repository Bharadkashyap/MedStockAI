import { useState } from 'react';
import { useFetch } from '../api/hooks';
import { useAuth } from '../context/AuthContext';
import DataTable from '../components/DataTable';
import { Badge, PageHeader } from '../components/ui';
import { ROLE_LABELS, ROLE_TONES, daysAgoInput, fmtDateTime } from '../utils/format';

const ACTIONS = [['', 'All actions'], ['auth', 'Login / password'], ['hospital', 'Hospital'], ['user', 'Users'], ['medicine', 'Medicines'], ['stock', 'Stock in / out'], ['sale', 'Sales'], ['po', 'Purchase orders'], ['request', 'Requests'], ['exchange', 'Resource exchange'], ['blood', 'Blood units'], ['disposal', 'Disposals'], ['count', 'Stock counts'], ['task', 'Tasks'], ['scan', 'Scans'], ['settings', 'Settings'], ['system', 'System']];

export default function AuditLogs() {
  const { isSuper, role } = useAuth();
  const [f, setF] = useState({ action: '', search: '', from: daysAgoInput(30), to: '', hospital: '' });
  const { data, loading } = useFetch('/audit', { action: f.action || undefined, search: f.search || undefined, from: f.from || undefined, to: f.to || undefined, hospital: f.hospital || undefined, limit: 500 });
  const { data: hospitals } = useFetch('/admin/hospitals', {}, isSuper);
  const subtitle = isSuper ? 'Every action taken in the system, across all hospitals.' : role === 'hospital_admin' ? 'Every action taken by users of your hospital.' : 'Your own recent activity.';
  const columns = [
    { key: 'createdAt', header: 'When', accessor: (a) => a.createdAt, cell: (a) => <span className="whitespace-nowrap">{fmtDateTime(a.createdAt)}</span> },
    { key: 'userName', header: 'User', accessor: (a) => a.userName || '', cell: (a) => <div><p className="font-semibold">{a.userName || '-'}</p>{a.role && <Badge tone={ROLE_TONES[a.role]}>{ROLE_LABELS[a.role]}</Badge>}</div> },
    ...(isSuper ? [{ key: 'hospital', header: 'Hospital', accessor: (a) => a.hospital?.name || 'System', cell: (a) => a.hospital?.name || <span className="text-ink-400">System</span> }] : []),
    { key: 'action', header: 'Action', cell: (a) => <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs">{a.action}</code> },
    { key: 'summary', header: 'Details', cell: (a) => <span className="text-sm">{a.summary || a.entity}</span> },
  ];
  return (
    <>
      <PageHeader title="Audit log" subtitle={subtitle} />
      <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
        <div><label className="label">Action</label><select className="input" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>{ACTIONS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
        {isSuper && <div><label className="label">Hospital</label><select className="input" value={f.hospital} onChange={(e) => setF({ ...f, hospital: e.target.value })}><option value="">All</option><option value="system">System only</option>{(hospitals || []).map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}</select></div>}
        <div><label className="label">From</label><input type="date" className="input" value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} /></div>
        <div><label className="label">To</label><input type="date" className="input" value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} /></div>
        <div className="min-w-[200px] flex-1"><label className="label">Search details</label><input className="input" placeholder="e.g. Paracetamol, REQ-000002" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} /></div>
        <button className="btn btn-outline" onClick={() => setF({ action: '', search: '', from: '', to: '', hospital: '' })}>Clear</button>
      </div>
      <DataTable columns={columns} rows={data || []} loading={loading} pageSize={15} exportName="audit-log" emptyTitle="No activity found" emptyText="Try a wider date range." />
    </>
  );
}
