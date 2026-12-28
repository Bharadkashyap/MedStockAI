import { useState } from 'react';
import { Activity, Building2, ShieldCheck } from 'lucide-react';
import { useFetch } from '../../api/hooks';
import { useAuth } from '../../context/AuthContext';
import DataTable from '../../components/DataTable';
import { Badge, Note, PageHeader, StatCard, Tabs } from '../../components/ui';
import { ROLE_LABELS, ROLE_TONES, daysAgoInput, fmtDateTime, num } from '../../utils/format';

const HOSPITAL_ACTIONS = [
  ['', 'All actions'],
  ['auth', 'Login / password'],
  ['hospital', 'Hospital profile'],
  ['user', 'Users'],
  ['medicine', 'Medicines'],
  ['stock', 'Stock in / out'],
  ['sale', 'Sales'],
  ['po', 'Purchase orders'],
  ['request', 'Requests'],
  ['exchange', 'Resource exchange'],
  ['blood', 'Blood units'],
  ['disposal', 'Disposals'],
  ['count', 'Stock counts'],
  ['task', 'Tasks'],
  ['scan', 'Scans'],
  ['settings', 'Settings'],
];

const PLATFORM_ACTIONS = [
  ['', 'All platform actions'],
  ['hospital', 'Hospital lifecycle'],
  ['system', 'Platform system & errors'],
  ['retention', 'Retention & cleanup'],
  ['user', 'Platform admins'],
  ['auth', 'Platform security'],
];

export default function AuditLogs() {
  const { isSuper, role } = useAuth();
  const [tab, setTab] = useState('logs'); // 'logs' | 'activity' (Super Admin aggregate tab)
  const [f, setF] = useState({ action: '', search: '', from: daysAgoInput(30), to: '', hospital: '', category: '' });

  const effectiveCategory = isSuper ? 'system_audit' : f.category || undefined;
  const { data, loading } = useFetch('/audit', {
    action: f.action || undefined,
    search: f.search || undefined,
    from: f.from || undefined,
    to: f.to || undefined,
    hospital: f.hospital || undefined,
    category: effectiveCategory,
    limit: 500,
  });
  const { data: hospitals } = useFetch('/admin/hospitals', {}, isSuper);
  const { data: summaryData, loading: summaryLoading } = useFetch('/audit/summary', { days: 30 }, isSuper && tab === 'activity');

  const subtitle = isSuper
    ? 'Platform-level events: hospital registrations, approvals, system settings, and platform security. Hospital employee records are private.'
    : role === 'hospital_admin'
    ? 'Every active action taken by users of your hospital.'
    : 'Your own recent activity.';

  const actionsList = isSuper ? PLATFORM_ACTIONS : HOSPITAL_ACTIONS;

  const columns = [
    { key: 'createdAt', header: 'When', accessor: (a) => a.createdAt, cell: (a) => <span className="whitespace-nowrap">{fmtDateTime(a.createdAt)}</span> },
    ...(isSuper
      ? [
          {
            key: 'scope',
            header: 'Actor / Scope',
            accessor: (a) => (a.role === 'super_admin' ? 'Platform Admin' : 'Platform Event'),
            cell: (a) => (
              <Badge tone={a.role === 'super_admin' ? 'purple' : 'blue'}>
                {a.role === 'super_admin' ? 'Platform Admin' : 'Platform Event'}
              </Badge>
            ),
          },
          {
            key: 'hospital',
            header: 'Hospital',
            accessor: (a) => a.hospital?.name || 'System',
            cell: (a) => a.hospital?.name || <span className="text-ink-400">System</span>,
          },
        ]
      : [
          {
            key: 'userName',
            header: 'User',
            accessor: (a) => a.userName || '',
            cell: (a) => (
              <div>
                <p className="font-semibold">{a.userName || '-'}</p>
                {a.role && <Badge tone={ROLE_TONES[a.role] || 'gray'}>{ROLE_LABELS[a.role] || a.role}</Badge>}
              </div>
            ),
          },
        ]),
    {
      key: 'action',
      header: 'Action',
      cell: (a) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <code className="rounded bg-ink-100 px-1.5 py-0.5 text-xs">{a.action}</code>
          {a.isProtected && <Badge tone="teal">Protected</Badge>}
        </div>
      ),
    },
    { key: 'summary', header: 'Details', cell: (a) => <span className="text-sm">{a.summary || a.entity}</span> },
  ];

  const summaryCols = [
    {
      key: 'name',
      header: 'Hospital',
      accessor: (h) => `${h.name} ${h.code} ${h.city || ''}`,
      cell: (h) => (
        <div>
          <p className="font-semibold text-ink-900">{h.name}</p>
          <p className="text-xs text-ink-500">{h.code} · {h.city || '-'}</p>
        </div>
      ),
    },
    { key: 'status', header: 'Status', cell: (h) => <Badge tone={h.status === 'approved' ? 'green' : 'amber'}>{h.status}</Badge> },
    { key: 'totalEvents', header: 'Total Events (30d)', align: 'right', cell: (h) => <b>{num(h.totalEvents)}</b> },
    { key: 'operationalEvents', header: 'Operational Events', align: 'right', cell: (h) => num(h.operationalEvents) },
    { key: 'systemEvents', header: 'System Events', align: 'right', cell: (h) => num(h.systemEvents) },
    {
      key: 'lastActivityAt',
      header: 'Last Activity',
      accessor: (h) => h.lastActivityAt || '',
      cell: (h) => (h.lastActivityAt ? fmtDateTime(h.lastActivityAt) : '-'),
    },
  ];

  return (
    <>
      <PageHeader title="Audit log" subtitle={subtitle} />

      {isSuper && (
        <div className="mb-4 space-y-3">
          <Note tone="blue">
            Super Admin view is restricted to platform-level logs and aggregate hospital counts. Individual employee names, logins, billing, medicine, and stock logs are private to each hospital.
          </Note>
          <Tabs
            value={tab}
            onChange={setTab}
            tabs={[
              { value: 'logs', label: 'Platform Audit Logs' },
              { value: 'activity', label: 'Aggregate Hospital Activity' },
            ]}
          />
        </div>
      )}

      {isSuper && tab === 'activity' ? (
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard icon={ShieldCheck} tone="purple" label="Platform Events (30d)" value={num(summaryData?.platformEvents || 0)} />
            <StatCard icon={Activity} tone="teal" label="Hospital Events (30d)" value={num(summaryData?.totalHospitalEvents || 0)} />
            <StatCard icon={Building2} label="Hospitals Tracked" value={summaryData?.hospitals?.length || 0} />
          </div>
          <DataTable
            columns={summaryCols}
            rows={summaryData?.hospitals || []}
            loading={summaryLoading}
            pageSize={15}
            exportName="hospital-activity-summary"
            searchPlaceholder="Search hospital…"
            emptyTitle="No hospital activity recorded"
          />
        </div>
      ) : (
        <>
          <div className="card mb-4 flex flex-wrap items-end gap-3 p-4">
            <div>
              <label className="label">Action</label>
              <select className="input" value={f.action} onChange={(e) => setF({ ...f, action: e.target.value })}>
                {actionsList.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </div>
            {!isSuper && role === 'hospital_admin' && (
              <div>
                <label className="label">Log Type</label>
                <select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
                  <option value="">All logs</option>
                  <option value="user_activity">User Activity</option>
                  <option value="system_audit">System Audit</option>
                </select>
              </div>
            )}
            {isSuper && (
              <div>
                <label className="label">Hospital</label>
                <select className="input" value={f.hospital} onChange={(e) => setF({ ...f, hospital: e.target.value })}>
                  <option value="">All platform &amp; hospital lifecycle</option>
                  <option value="system">Platform system only</option>
                  {(hospitals || []).map((h) => <option key={h._id} value={h._id}>{h.name}</option>)}
                </select>
              </div>
            )}
            <div>
              <label className="label">From</label>
              <input type="date" className="input" value={f.from} max={f.to || undefined} onChange={(e) => setF({ ...f, from: e.target.value })} />
            </div>
            <div>
              <label className="label">To</label>
              <input type="date" className="input" value={f.to} min={f.from || undefined} onChange={(e) => setF({ ...f, to: e.target.value })} />
            </div>
            <div className="min-w-[200px] flex-1">
              <label className="label">Search details</label>
              <input className="input" placeholder={isSuper ? 'e.g. Hospital approved, retention' : 'e.g. Paracetamol, REQ-000002'} value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
            </div>
            <button className="btn btn-outline" onClick={() => setF({ action: '', search: '', from: '', to: '', hospital: '', category: '' })}>Clear</button>
          </div>
          <DataTable
            columns={columns}
            rows={data || []}
            loading={loading}
            pageSize={15}
            exportName={isSuper ? 'platform-audit-log' : 'audit-log'}
            emptyTitle="No activity found"
            emptyText="Try a wider date range."
          />
        </>
      )}
    </>
  );
}
