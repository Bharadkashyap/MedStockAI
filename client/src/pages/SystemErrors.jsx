import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  Filter,
  History,
  Info,
  RefreshCw,
  Search,
  Server,
  ShieldAlert,
  Terminal,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import Modal from '../components/Modal';
import { Badge, Note, PageHeader, PageLoader, StatCard } from '../components/ui';
import { fmtDateTime } from '../utils/format';

const MODULES = [
  'All',
  'Authentication',
  'Inventory',
  'Billing & Sales',
  'Blood Bank',
  'Emergency Resource Exchange',
  'Procurement',
  'Reports & Analytics',
  'Hospital & User Management',
  'Frontend UI',
  'System Core',
];

const SEVERITIES = ['All', 'critical', 'high', 'medium', 'low'];
const STATUSES = ['All', 'unresolved', 'investigating', 'resolved', 'ignored'];

function severityTone(sev) {
  switch (sev) {
    case 'critical':
      return 'red';
    case 'high':
      return 'red';
    case 'medium':
      return 'amber';
    default:
      return 'blue';
  }
}

function statusTone(st) {
  switch (st) {
    case 'unresolved':
      return 'red';
    case 'investigating':
      return 'amber';
    case 'resolved':
      return 'green';
    default:
      return 'gray';
  }
}

export default function SystemErrors() {
  const [incidents, setIncidents] = useState([]);
  const [stats, setStats] = useState({
    total: 0,
    unresolved: 0,
    investigating: 0,
    resolved: 0,
    fourXx: 0,
    fiveXx: 0,
    critical: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 20, total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [severity, setSeverity] = useState('All');
  const [moduleName, setModuleName] = useState('All');
  const [statusCode, setStatusCode] = useState('All');

  // Detail Modal
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);

  const fetchIncidents = async (p = 1) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: p,
        limit: 20,
        search,
        status: status === 'All' ? 'all' : status,
        severity: severity === 'All' ? 'all' : severity,
        module: moduleName === 'All' ? 'all' : moduleName,
        statusCode: statusCode === 'All' ? 'all' : statusCode,
      });

      const { data } = await api.get(`/system-errors?${params.toString()}`);
      setIncidents(data.data.incidents || []);
      setStats(data.data.stats || {});
      setPagination(data.data.pagination || { page: 1, limit: 20, total: 0, pages: 1 });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents(1);
  }, [status, severity, moduleName, statusCode]);

  const handleSearch = (e) => {
    e.preventDefault();
    fetchIncidents(1);
  };

  const openDetail = async (incident) => {
    setSelectedIncident(incident);
    setNewStatus(incident.status);
    setResolutionNote(incident.resolutionNote || '');
    setDetailLoading(true);

    try {
      const { data } = await api.get(`/system-errors/${incident._id}`);
      setSelectedIncident(data.data);
      setNewStatus(data.data.status);
      setResolutionNote(data.data.resolutionNote || '');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setDetailLoading(false);
    }
  };

  const handleStatusUpdate = async (e) => {
    e.preventDefault();
    if (!selectedIncident) return;

    if (newStatus === 'resolved' && selectedIncident.severity === 'critical') {
      if (!resolutionNote.trim() || resolutionNote.trim().length < 5) {
        return toast.error('A meaningful resolution note (at least 5 characters) is required for critical incidents.');
      }
    }

    setUpdatingStatus(true);
    try {
      const { data } = await api.patch(`/system-errors/${selectedIncident._id}/status`, {
        status: newStatus,
        note: resolutionNote,
      });

      toast.success(`Incident status updated to ${newStatus}`);
      setSelectedIncident(data.data);
      fetchIncidents(pagination.page);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const copyText = (text, label) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard`);
  };

  return (
    <>
      <PageHeader
        title="System Health &amp; Error Logs"
        subtitle="Persistent incident diagnostics, real-time API exceptions, and audit resolution history for Super Admin oversight."
        actions={
          <button
            type="button"
            onClick={() => fetchIncidents(pagination.page)}
            disabled={loading}
            className="btn btn-outline inline-flex items-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      {/* KPI Statistic Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <StatCard
          icon={Server}
          tone="blue"
          label="Total Incidents"
          value={stats.total}
          hint={`${stats.investigating || 0} investigating`}
        />
        <StatCard
          icon={AlertTriangle}
          tone="red"
          label="Unresolved Errors"
          value={stats.unresolved}
          hint="Requires administrator review"
        />
        <StatCard
          icon={Bug}
          tone="red"
          label="5xx Server Errors"
          value={stats.fiveXx}
          hint="Internal server / DB faults"
        />
        <StatCard
          icon={Info}
          tone="amber"
          label="4xx Client Errors"
          value={stats.fourXx}
          hint="Auth &amp; bad request events"
        />
        <StatCard
          icon={ShieldAlert}
          tone="purple"
          label="Critical Severity"
          value={stats.critical}
          hint="Database / high risk faults"
        />
      </div>

      {/* Filter and Search Bar */}
      <div className="card mt-6 p-4">
        <form onSubmit={handleSearch} className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-[180px] sm:min-w-[240px] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-ink-400" />
            <input
              type="text"
              placeholder="Search by incident ID, error message, endpoint, or hospital..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input w-full pl-9 pr-3 text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              className="input py-1.5 text-xs font-semibold text-ink-700"
            >
              <option value="All">Status: All</option>
              <option value="unresolved">Status: Unresolved</option>
              <option value="investigating">Status: Investigating</option>
              <option value="resolved">Status: Resolved</option>
              <option value="ignored">Status: Ignored</option>
            </select>

            <select
              value={severity}
              onChange={(e) => setSeverity(e.target.value)}
              className="input py-1.5 text-xs font-semibold text-ink-700"
            >
              <option value="All">Severity: All</option>
              <option value="critical">Critical</option>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low</option>
            </select>

            <select
              value={statusCode}
              onChange={(e) => setStatusCode(e.target.value)}
              className="input py-1.5 text-xs font-semibold text-ink-700"
            >
              <option value="All">HTTP: All</option>
              <option value="5xx">5xx Server Errors</option>
              <option value="4xx">4xx Client Errors</option>
              <option value="500">500 Internal</option>
              <option value="400">400 Bad Request</option>
              <option value="401">401 Unauthorized</option>
              <option value="403">403 Forbidden</option>
              <option value="404">404 Not Found</option>
            </select>

            <select
              value={moduleName}
              onChange={(e) => setModuleName(e.target.value)}
              className="input py-1.5 text-xs font-semibold text-ink-700 max-w-[160px]"
            >
              {MODULES.map((m) => (
                <option key={m} value={m}>
                  Module: {m}
                </option>
              ))}
            </select>

            <button type="submit" className="btn btn-primary py-1.5 text-xs">
              Apply Filters
            </button>
            {(search || status !== 'All' || severity !== 'All' || moduleName !== 'All' || statusCode !== 'All') && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatus('All');
                  setSeverity('All');
                  setModuleName('All');
                  setStatusCode('All');
                }}
                className="btn btn-outline py-1.5 text-xs"
              >
                Reset
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Incidents Table */}
      <div className="card mt-6 overflow-hidden">
        {loading ? (
          <PageLoader text="Loading persistent system incidents..." />
        ) : incidents.length === 0 ? (
          <div className="p-12 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-teal-500 mb-3" />
            <h3 className="text-base font-bold text-ink-800">No System Errors Recorded</h3>
            <p className="mt-1 text-xs text-ink-500">
              No matching incidents found for the selected criteria. The platform is running smoothly.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-ink-100 bg-ink-50/70 text-xs font-semibold uppercase tracking-wider text-ink-500">
                <tr>
                  <th className="px-5 py-3.5">Incident ID</th>
                  <th className="px-4 py-3.5">Status</th>
                  <th className="px-4 py-3.5">Severity</th>
                  <th className="px-4 py-3.5">HTTP</th>
                  <th className="px-4 py-3.5">Module &amp; Endpoint</th>
                  <th className="px-4 py-3.5">Hospital</th>
                  <th className="px-4 py-3.5">User</th>
                  <th className="px-4 py-3.5">Count</th>
                  <th className="px-4 py-3.5">Last Seen</th>
                  <th className="px-5 py-3.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-ink-100 font-normal">
                {incidents.map((inc) => (
                  <tr key={inc._id} className="hover:bg-ink-50/50 transition-colors">
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono font-bold text-xs text-brand-700">{inc.incidentId}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={statusTone(inc.status)}>{inc.status}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <Badge tone={severityTone(inc.severity)}>{inc.severity}</Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <span
                        className={`inline-block rounded px-1.5 py-0.5 font-mono text-xs font-bold ${
                          inc.statusCode >= 500
                            ? 'bg-red-100 text-red-800'
                            : inc.statusCode >= 400
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-teal-100 text-teal-800'
                        }`}
                      >
                        {inc.statusCode}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 max-w-[260px]">
                      <p className="font-semibold text-ink-900 truncate" title={inc.message}>
                        {inc.message}
                      </p>
                      <p className="text-xs text-ink-500 font-mono truncate" title={inc.endpoint}>
                        <span className="font-bold text-ink-700">{inc.method}</span> {inc.endpoint}
                      </p>
                    </td>
                    <td className="px-4 py-3.5 text-xs text-ink-700">
                      {inc.hospitalName ? (
                        <div>
                          <p className="font-semibold text-ink-900 truncate max-w-[140px]">{inc.hospitalName}</p>
                          {inc.hospital?.code && <p className="font-mono text-[10px] text-ink-400">{inc.hospital.code}</p>}
                        </div>
                      ) : (
                        <span className="text-ink-400 italic">Platform-wide</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-ink-600">
                      {inc.userRole ? (
                        <div>
                          <p className="capitalize font-medium text-ink-800">{inc.userRole.replace(/_/g, ' ')}</p>
                          {inc.userEmail && <p className="text-[10px] text-ink-400 truncate max-w-[120px]">{inc.userEmail}</p>}
                        </div>
                      ) : (
                        <span className="text-ink-400">Anonymous</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {inc.occurrenceCount > 1 ? (
                        <span className="inline-flex items-center rounded-full bg-red-50 px-2 py-0.5 font-bold text-red-700 border border-red-200">
                          {inc.occurrenceCount}x
                        </span>
                      ) : (
                        <span className="text-ink-400">1x</span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-ink-500 whitespace-nowrap">
                      {fmtDateTime(inc.lastSeenAt)}
                    </td>
                    <td className="px-5 py-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDetail(inc)}
                        className="btn btn-outline btn-sm inline-flex items-center gap-1.5 py-1 px-2.5 text-xs"
                      >
                        <Eye className="h-3.5 w-3.5" /> Inspect
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination bar */}
        {pagination.pages > 1 && (
          <div className="flex items-center justify-between border-t border-ink-100 bg-ink-50/50 px-5 py-3 text-xs text-ink-600">
            <div>
              Showing page <strong>{pagination.page}</strong> of <strong>{pagination.pages}</strong> ({pagination.total} incidents total)
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loading}
                onClick={() => fetchIncidents(pagination.page - 1)}
                className="btn btn-outline btn-sm py-1 px-3"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.pages || loading}
                onClick={() => fetchIncidents(pagination.page + 1)}
                className="btn btn-outline btn-sm py-1 px-3"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detailed Technical Report Modal */}
      {selectedIncident && (
        <Modal
          title={`Technical Incident Report: ${selectedIncident.incidentId}`}
          open={!!selectedIncident}
          onClose={() => setSelectedIncident(null)}
          className="max-w-4xl"
        >
          <div className="space-y-6">
            {/* Top Overview Banner */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-200 bg-ink-50/70 p-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-extrabold text-ink-900">{selectedIncident.incidentId}</span>
                  <Badge tone={statusTone(selectedIncident.status)}>{selectedIncident.status}</Badge>
                  <Badge tone={severityTone(selectedIncident.severity)}>{selectedIncident.severity}</Badge>
                  <span className="rounded bg-ink-200 px-2 py-0.5 font-mono text-xs font-bold text-ink-800">
                    HTTP {selectedIncident.statusCode}
                  </span>
                </div>
                <p className="text-xs text-ink-600">
                  First detected: <strong>{fmtDateTime(selectedIncident.firstSeenAt)}</strong> · Last seen: <strong>{fmtDateTime(selectedIncident.lastSeenAt)}</strong> ({selectedIncident.occurrenceCount} total occurrence(s))
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(selectedIncident.incidentId, 'Incident ID')}
                  className="btn btn-outline btn-sm inline-flex items-center gap-1 text-xs"
                >
                  <Copy className="h-3.5 w-3.5" /> Copy ID
                </button>
              </div>
            </div>

            {/* Status Transition Control (Super Admin Action) */}
            <form onSubmit={handleStatusUpdate} className="card rounded-xl border border-teal-200 bg-teal-50/40 p-4">
              <div className="flex items-center gap-2 mb-3">
                <Terminal className="h-4 w-4 text-teal-700" />
                <h4 className="text-sm font-bold text-teal-950">Investigation &amp; Resolution Management</h4>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="text-xs font-semibold text-ink-700">Status Transition</label>
                  <select
                    value={newStatus}
                    onChange={(e) => setNewStatus(e.target.value)}
                    className="input mt-1 w-full text-xs font-semibold"
                  >
                    <option value="unresolved">Unresolved</option>
                    <option value="investigating">Investigating</option>
                    <option value="resolved">Resolved</option>
                    <option value="ignored">Ignored</option>
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="text-xs font-semibold text-ink-700">
                    Resolution / Investigation Notes {newStatus === 'resolved' && selectedIncident.severity === 'critical' ? '(Mandatory for Critical)' : '(Optional)'}
                  </label>
                  <input
                    type="text"
                    placeholder="Enter root cause analysis, fix details, or investigation status..."
                    value={resolutionNote}
                    onChange={(e) => setResolutionNote(e.target.value)}
                    className="input mt-1 w-full text-xs"
                  />
                </div>
              </div>

              <div className="mt-3 flex justify-end">
                <button
                  type="submit"
                  disabled={updatingStatus || (newStatus === selectedIncident.status && resolutionNote === (selectedIncident.resolutionNote || ''))}
                  className="btn btn-primary btn-sm inline-flex items-center gap-2"
                >
                  {updatingStatus ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  Save Status &amp; Append Audit Record
                </button>
              </div>
            </form>

            {/* Diagnostics Tabs / Columns */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Context Block */}
              <div className="rounded-xl border border-ink-200 p-4 space-y-2.5 text-xs">
                <h5 className="font-bold text-ink-900 uppercase tracking-wider text-[11px] border-b pb-1.5">
                  Request &amp; Environment
                </h5>
                <div className="flex justify-between"><span className="text-ink-500">Endpoint:</span> <span className="font-mono font-bold text-ink-800">{selectedIncident.method} {selectedIncident.endpoint}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Request ID:</span> <span className="font-mono text-ink-700 truncate max-w-[200px]" title={selectedIncident.requestId}>{selectedIncident.requestId}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Affected Module:</span> <span className="font-semibold text-ink-800">{selectedIncident.module}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Execution Latency:</span> <span className="font-semibold text-ink-800">{selectedIncident.durationMs} ms</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Environment:</span> <span className="font-mono text-ink-800">{selectedIncident.serverEnv} (Node {selectedIncident.nodeVersion})</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Database Connection:</span> <span className="font-semibold text-teal-700">{selectedIncident.databaseStatus}</span></div>
              </div>

              {/* Tenant & User Block */}
              <div className="rounded-xl border border-ink-200 p-4 space-y-2.5 text-xs">
                <h5 className="font-bold text-ink-900 uppercase tracking-wider text-[11px] border-b pb-1.5">
                  Tenant &amp; Actor Attribution
                </h5>
                <div className="flex justify-between"><span className="text-ink-500">Hospital:</span> <span className="font-semibold text-ink-900">{selectedIncident.hospitalName || 'Platform Core (System)'}</span></div>
                {selectedIncident.hospital?.code && <div className="flex justify-between"><span className="text-ink-500">Hospital Code:</span> <span className="font-mono font-bold">{selectedIncident.hospital.code}</span></div>}
                <div className="flex justify-between"><span className="text-ink-500">Authenticated Role:</span> <span className="font-semibold capitalize text-ink-800">{selectedIncident.userRole || 'Unauthenticated'}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">User Email:</span> <span className="text-ink-700">{selectedIncident.userEmail || 'N/A'}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">Client IP Address:</span> <span className="font-mono text-ink-700">{selectedIncident.ipAddress || '127.0.0.1'}</span></div>
                <div className="flex justify-between"><span className="text-ink-500">User Agent:</span> <span className="truncate max-w-[200px] text-ink-500" title={selectedIncident.userAgent}>{selectedIncident.userAgent || 'Unknown'}</span></div>
              </div>
            </div>

            {/* Error Message & Stack Trace */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <h5 className="font-bold text-ink-900 text-xs uppercase tracking-wider">
                  Error Details &amp; Stack Trace
                </h5>
                <button
                  type="button"
                  onClick={() => copyText(`${selectedIncident.errorType}: ${selectedIncident.message}\n\n${selectedIncident.stackTrace || ''}`, 'Stack trace')}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 hover:text-teal-800"
                >
                  <Copy className="h-3 w-3" /> Copy Stack Trace
                </button>
              </div>

              <div className="rounded-xl border border-ink-900 bg-ink-950 p-4 font-mono text-xs text-ink-100 overflow-x-auto max-h-72">
                <div className="text-red-400 font-bold mb-2">
                  [{selectedIncident.errorType}] {selectedIncident.message}
                </div>
                {selectedIncident.stackTrace ? (
                  <pre className="whitespace-pre-wrap text-[11px] leading-relaxed text-ink-300">
                    {selectedIncident.stackTrace}
                  </pre>
                ) : (
                  <p className="text-ink-500 italic">No stack trace captured for this incident.</p>
                )}
              </div>
            </div>

            {/* Sanitized Request Payload (if available) */}
            {selectedIncident.requestBody && Object.keys(selectedIncident.requestBody).length > 0 && (
              <div>
                <h5 className="font-bold text-ink-900 text-xs uppercase tracking-wider mb-1.5">
                  Sanitized Request Body (Confidential Fields Redacted)
                </h5>
                <div className="rounded-xl border border-ink-200 bg-ink-50 p-3 font-mono text-xs text-ink-800 overflow-x-auto max-h-40">
                  <pre className="whitespace-pre-wrap text-[11px]">
                    {JSON.stringify(selectedIncident.requestBody, null, 2)}
                  </pre>
                </div>
              </div>
            )}

            {/* Protected Status Change Audit History */}
            <div>
              <div className="flex items-center gap-2 mb-2">
                <History className="h-4 w-4 text-ink-700" />
                <h5 className="font-bold text-ink-900 text-xs uppercase tracking-wider">
                  Protected Audit &amp; Resolution History
                </h5>
              </div>

              <div className="rounded-xl border border-ink-200 bg-white overflow-hidden">
                {selectedIncident.history && selectedIncident.history.length > 0 ? (
                  <ul className="divide-y divide-ink-100 text-xs">
                    {selectedIncident.history.map((h, i) => (
                      <li key={h._id || i} className="p-3 hover:bg-ink-50/50 flex items-start justify-between gap-3">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-ink-900">{h.changedByName || 'Administrator'}</span>
                            <span className="text-ink-400">changed status from</span>
                            <Badge tone="gray">{h.previousStatus}</Badge>
                            <span className="text-ink-400">&rarr;</span>
                            <Badge tone={statusTone(h.newStatus)}>{h.newStatus}</Badge>
                          </div>
                          {h.note && (
                            <p className="mt-1.5 text-xs text-ink-700 bg-ink-50 rounded-lg p-2 border border-ink-100 font-sans">
                              &ldquo;{h.note}&rdquo;
                            </p>
                          )}
                        </div>
                        <span className="text-[11px] text-ink-400 whitespace-nowrap">
                          {fmtDateTime(h.changedAt)}
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="p-4 text-xs text-ink-400 italic text-center">No status changes recorded yet.</p>
                )}
              </div>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
