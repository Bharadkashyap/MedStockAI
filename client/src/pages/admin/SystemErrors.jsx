import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bug,
  CheckCircle2,
  Copy,
  Eye,
  History,
  Info,
  RefreshCw,
  Search,
  Server,
  Shield,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import Modal from '../../components/Modal';
import { Badge, PageHeader, PageLoader, Spinner, StatCard } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';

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

function severityTone(sev) {
  switch (sev) {
    case 'critical':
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

  // Filters
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('All');
  const [severity, setSeverity] = useState('All');
  const [moduleName, setModuleName] = useState('All');
  const [statusCode, setStatusCode] = useState('All');

  // Bulk Selection & Action State
  const [selectedIds, setSelectedIds] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkModal, setBulkModal] = useState(null); // { action: 'resolved' | 'ignored' | 'delete', note: '' }
  const selectAllRef = useRef(null);

  // Detail Modal
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [newStatus, setNewStatus] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [deletingSingle, setDeletingSingle] = useState(false);

  const fetchIncidents = async (p = 1, { preserveSelection = false } = {}) => {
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
      const rows = data.data.incidents || [];
      setIncidents(rows);
      setStats(data.data.stats || {});
      setPagination(data.data.pagination || { page: 1, limit: 20, total: 0, pages: 1 });
      if (!preserveSelection) {
        setSelectedIds([]);
      } else {
        const validSet = new Set(rows.map((r) => r._id));
        setSelectedIds((prev) => prev.filter((id) => validSet.has(id)));
      }
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchIncidents(1);
  }, [status, severity, moduleName, statusCode]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedRows = useMemo(
    () => incidents.filter((inc) => selectedSet.has(inc._id)),
    [incidents, selectedSet]
  );

  const allSelected = incidents.length > 0 && selectedIds.length === incidents.length;
  const someSelected = selectedIds.length > 0 && selectedIds.length < incidents.length;

  useEffect(() => {
    if (selectAllRef.current) {
      selectAllRef.current.indeterminate = someSelected;
    }
  }, [someSelected]);

  const toggleSelectAll = () => {
    if (bulkBusy) return;
    if (allSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(incidents.map((inc) => inc._id));
    }
  };

  const toggleRow = (id) => {
    if (bulkBusy) return;
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const clearSelection = () => {
    if (!bulkBusy) setSelectedIds([]);
  };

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
      fetchIncidents(pagination.page, { preserveSelection: true });
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setUpdatingStatus(false);
    }
  };

  const handleSingleSoftDelete = async () => {
    if (!selectedIncident || selectedIncident.isProtected) return;
    setDeletingSingle(true);
    try {
      await api.delete(`/system-errors/${selectedIncident._id}`, {
        data: { reason: resolutionNote.trim() || 'Soft-deleted from incident details' },
      });
      toast.success(`Incident ${selectedIncident.incidentId} moved to soft-delete grace period`);
      setSelectedIncident(null);
      fetchIncidents(pagination.page);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setDeletingSingle(false);
    }
  };

  const executeBulkAction = async (action, note = '') => {
    if (!selectedIds.length || bulkBusy) return;

    if (action === 'resolved') {
      const hasCritical = selectedRows.some((r) => r.severity === 'critical' && r.status !== 'resolved');
      if (hasCritical && note.trim().length < 5) {
        toast.error('Enter a resolution note (at least 5 characters) because critical incidents are selected.');
        return;
      }
    }

    setBulkBusy(true);
    try {
      if (action === 'delete') {
        const { data } = await api.post('/system-errors/bulk-delete', {
          ids: selectedIds,
          reason: note.trim(),
        });
        const res = data.data || {};
        if (res.deletedCount > 0) {
          toast.success(`Soft-deleted ${res.deletedCount} incident(s)`);
        }
        if (res.skippedCount > 0) {
          const protectedCount = (res.skipped || []).filter((s) => /protected/i.test(s.reason)).length;
          const msg = protectedCount > 0
            ? `${res.skippedCount} record(s) skipped (${protectedCount} protected cannot be deleted).`
            : `${res.skippedCount} record(s) skipped.`;
          toast.error(msg);
        }
      } else {
        const { data } = await api.patch('/system-errors/bulk-status', {
          ids: selectedIds,
          status: action,
          note: note.trim(),
        });
        const res = data.data || {};
        if (res.updatedCount > 0) {
          toast.success(`Marked ${res.updatedCount} incident(s) as ${action}`);
        }
        if (res.skippedCount > 0) {
          toast.error(`${res.skippedCount} incident(s) skipped (${res.skipped[0]?.reason || 'no change needed'}).`);
        }
      }

      setBulkModal(null);
      setSelectedIds([]);
      await fetchIncidents(pagination.page);
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBulkBusy(false);
    }
  };

  const openBulkConfirm = (action) => {
    if (!selectedIds.length || bulkBusy) return;
    if (action === 'investigating') {
      executeBulkAction('investigating');
      return;
    }
    setBulkModal({ action, note: '' });
  };

  const copyText = (text, label) => {
    navigator.clipboard.writeText(text);
    toast.success(`${label} copied to clipboard`);
  };

  const hasCriticalSelected = selectedRows.some((r) => r.severity === 'critical' && r.status !== 'resolved');
  const protectedSelectedCount = selectedRows.filter((r) => r.isProtected).length;

  return (
    <div className="min-w-0 max-w-full space-y-5">
      <PageHeader
        title="System Health & Error Logs"
        subtitle="Persistent incident diagnostics, real-time API exceptions, and audit resolution history for Super Admin oversight."
        actions={
          <button
            type="button"
            onClick={() => fetchIncidents(pagination.page)}
            disabled={loading || bulkBusy}
            className="btn btn-outline inline-flex items-center gap-2"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
          </button>
        }
      />

      {/* KPI Statistic Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-5">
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
          hint="Auth & bad request events"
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
      <div className="card p-3.5 sm:p-4">
        <form onSubmit={handleSearch} className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:flex lg:flex-wrap lg:items-center">
          <div className="relative min-w-0 sm:col-span-2 lg:min-w-[220px] lg:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-400" />
            <input
              type="text"
              placeholder="Search ID, message, endpoint, hospital..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="input w-full pl-9 pr-3 text-sm"
            />
          </div>

          <select
            value={status}
            onChange={(e) => setStatus(e.target.value)}
            aria-label="Filter by status"
            className="input w-full lg:w-auto py-1.5 text-xs font-semibold text-ink-700"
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
            aria-label="Filter by severity"
            className="input w-full lg:w-auto py-1.5 text-xs font-semibold text-ink-700"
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
            aria-label="Filter by HTTP status code"
            className="input w-full lg:w-auto py-1.5 text-xs font-semibold text-ink-700"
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
            aria-label="Filter by module"
            className="input w-full lg:w-auto lg:max-w-[180px] py-1.5 text-xs font-semibold text-ink-700"
          >
            {MODULES.map((m) => (
              <option key={m} value={m}>
                Module: {m}
              </option>
            ))}
          </select>

          <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-1">
            <button type="submit" className="btn btn-primary btn-sm flex-1 sm:flex-initial">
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
                className="btn btn-outline btn-sm"
              >
                Reset
              </button>
            )}
          </div>
        </form>
      </div>

      {/* Compact Bulk Action Toolbar */}
      {selectedIds.length > 0 && (
        <div
          role="region"
          aria-label="Bulk error actions"
          className="card flex flex-wrap items-center justify-between gap-2.5 border-brand-200 bg-brand-50/70 px-3.5 py-2.5 animate-in fade-in"
        >
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="inline-flex items-center rounded-full bg-brand-600 px-2.5 py-0.5 font-bold text-white">
              {selectedIds.length} selected
            </span>
            <span className="text-ink-600 font-medium hidden sm:inline">
              Apply bulk action to selected error records
            </span>
            {protectedSelectedCount > 0 && (
              <Badge tone="teal">
                <Shield className="h-3 w-3" /> {protectedSelectedCount} protected
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => openBulkConfirm('resolved')}
              className="btn btn-teal btn-sm text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> Mark as Resolved
            </button>
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => openBulkConfirm('investigating')}
              className="btn btn-outline btn-sm text-xs bg-white"
            >
              {bulkBusy ? <Spinner className="h-3.5 w-3.5" /> : <Terminal className="h-3.5 w-3.5 text-amber-600" />}
              Mark as Investigating
            </button>
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => openBulkConfirm('ignored')}
              className="btn btn-outline btn-sm text-xs bg-white"
            >
              Mark as Ignored
            </button>
            <button
              type="button"
              disabled={bulkBusy || selectedIds.length === 0}
              onClick={() => openBulkConfirm('delete')}
              className="btn btn-danger btn-sm text-xs"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={clearSelection}
              className="btn btn-ghost btn-sm text-xs"
              aria-label="Clear selection"
            >
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          </div>
        </div>
      )}

      {/* Incidents Table & Responsive Mobile Cards */}
      <div className="card min-w-0 overflow-hidden">
        {loading ? (
          <PageLoader text="Loading persistent system incidents..." />
        ) : incidents.length === 0 ? (
          <div className="p-10 sm:p-12 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-teal-500 mb-3" />
            <h3 className="text-base font-bold text-ink-800">No System Errors Recorded</h3>
            <p className="mt-1 text-xs text-ink-500">
              No matching incidents found for the selected criteria. The platform is running smoothly.
            </p>
          </div>
        ) : (
          <>
            {/* Desktop / Tablet Fixed-Layout Table (fits viewport with zero horizontal scroll) */}
            <div className="hidden md:block w-full">
              <table className="w-full table-fixed border-collapse text-left text-sm">
                <thead className="border-b border-ink-100 bg-ink-50/70 text-[11px] font-semibold uppercase tracking-wider text-ink-500">
                  <tr>
                    <th className="w-10 px-3 py-3 text-center">
                      <input
                        ref={selectAllRef}
                        type="checkbox"
                        checked={allSelected}
                        disabled={bulkBusy || incidents.length === 0}
                        onChange={toggleSelectAll}
                        aria-label="Select all visible errors"
                        className="h-4 w-4 rounded border-ink-300 text-brand-600 cursor-pointer"
                      />
                    </th>
                    <th className="px-3 py-3">Incident &amp; Error Details</th>
                    <th className="w-[132px] px-2.5 py-3">Status / Severity</th>
                    <th className="hidden lg:table-cell w-[21%] px-2.5 py-3">Hospital &amp; Actor</th>
                    <th className="w-[116px] px-2.5 py-3">Last Seen</th>
                    <th className="w-[106px] px-3 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink-100 font-normal">
                  {incidents.map((inc) => {
                    const checked = selectedSet.has(inc._id);
                    return (
                      <tr
                        key={inc._id}
                        className={`transition-colors ${
                          checked ? 'bg-brand-50/50' : 'hover:bg-ink-50/50'
                        }`}
                      >
                        <td className="px-3 py-3 text-center align-top pt-3.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={bulkBusy}
                            onChange={() => toggleRow(inc._id)}
                            aria-label={`Select incident ${inc.incidentId}`}
                            className="h-4 w-4 rounded border-ink-300 text-brand-600 cursor-pointer"
                          />
                        </td>

                        <td className="px-3 py-3 align-top min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <span className="font-mono text-xs font-bold text-brand-700">
                              {inc.incidentId}
                            </span>
                            <span
                              className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                inc.statusCode >= 500
                                  ? 'bg-red-100 text-red-800'
                                  : inc.statusCode >= 400
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-teal-100 text-teal-800'
                              }`}
                            >
                              {inc.statusCode}
                            </span>
                            {inc.occurrenceCount > 1 && (
                              <span className="inline-flex items-center rounded-full bg-red-50 px-1.5 py-0.5 text-[10px] font-bold text-red-700 border border-red-200">
                                {inc.occurrenceCount}x
                              </span>
                            )}
                            {inc.isProtected && (
                              <Badge tone="teal" className="!text-[10px] !px-1.5">
                                <Shield className="h-2.5 w-2.5" /> Protected
                              </Badge>
                            )}
                          </div>

                          <p
                            className="text-xs font-semibold text-ink-900 line-clamp-2 break-words"
                            title={inc.message}
                          >
                            {inc.message}
                          </p>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-ink-500 min-w-0">
                            <span className="font-mono truncate max-w-full" title={`${inc.method} ${inc.endpoint}`}>
                              <span className="font-bold text-ink-700">{inc.method}</span> {inc.endpoint}
                            </span>
                            <span className="rounded bg-ink-100 px-1.5 py-0.5 text-[10px] font-medium text-ink-600 shrink-0">
                              {inc.module}
                            </span>
                          </div>

                          {/* Shown only on medium (md) screens where Hospital column is hidden */}
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-500 lg:hidden">
                            <span className="truncate">
                              {inc.hospitalName || 'Platform-wide'}
                            </span>
                            <span>·</span>
                            <span className="capitalize truncate">
                              {inc.userRole ? inc.userRole.replace(/_/g, ' ') : 'Anonymous'}
                            </span>
                          </div>
                        </td>

                        <td className="px-2.5 py-3 align-top">
                          <div className="flex flex-col items-start gap-1">
                            <Badge tone={statusTone(inc.status)} className="!text-[11px]">
                              {inc.status}
                            </Badge>
                            <Badge tone={severityTone(inc.severity)} className="!text-[11px]">
                              {inc.severity}
                            </Badge>
                          </div>
                        </td>

                        <td className="hidden lg:table-cell px-2.5 py-3 align-top min-w-0 text-xs">
                          <div className="min-w-0">
                            {inc.hospitalName ? (
                              <p className="font-semibold text-ink-900 truncate" title={inc.hospitalName}>
                                {inc.hospitalName}
                              </p>
                            ) : (
                              <p className="text-ink-400 italic">Platform-wide</p>
                            )}
                            <p className="mt-0.5 capitalize text-[11px] text-ink-600 truncate">
                              {inc.userRole ? inc.userRole.replace(/_/g, ' ') : 'Anonymous'}
                            </p>
                            {inc.userEmail && (
                              <p className="text-[10px] text-ink-400 truncate" title={inc.userEmail}>
                                {inc.userEmail}
                              </p>
                            )}
                          </div>
                        </td>

                        <td className="px-2.5 py-3 align-top text-xs text-ink-500 break-words">
                          {fmtDateTime(inc.lastSeenAt)}
                        </td>

                        <td className="px-3 py-3 align-top text-right">
                          <button
                            type="button"
                            onClick={() => openDetail(inc)}
                            className="btn btn-outline btn-sm inline-flex items-center gap-1 py-1 px-2 text-xs"
                          >
                            <Eye className="h-3.5 w-3.5" /> Details
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Card View (< md) */}
            <div className="md:hidden divide-y divide-ink-100">
              <div className="flex items-center justify-between bg-ink-50/70 px-3.5 py-2.5 text-xs font-semibold text-ink-600">
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allSelected}
                    disabled={bulkBusy || incidents.length === 0}
                    onChange={toggleSelectAll}
                    aria-label="Select all visible errors on mobile"
                    className="h-4 w-4 rounded border-ink-300 text-brand-600"
                  />
                  <span>Select all ({incidents.length})</span>
                </label>
                {selectedIds.length > 0 && (
                  <span className="text-brand-700 font-bold">{selectedIds.length} selected</span>
                )}
              </div>

              {incidents.map((inc) => {
                const checked = selectedSet.has(inc._id);
                return (
                  <div
                    key={inc._id}
                    className={`p-3.5 space-y-2.5 transition-colors ${
                      checked ? 'bg-brand-50/50' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <label className="flex items-center gap-2 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={checked}
                          disabled={bulkBusy}
                          onChange={() => toggleRow(inc._id)}
                          aria-label={`Select incident ${inc.incidentId}`}
                          className="h-4 w-4 shrink-0 rounded border-ink-300 text-brand-600"
                        />
                        <span className="font-mono text-xs font-bold text-brand-700 truncate">
                          {inc.incidentId}
                        </span>
                      </label>

                      <div className="flex flex-wrap items-center justify-end gap-1 shrink-0">
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                            inc.statusCode >= 500
                              ? 'bg-red-100 text-red-800'
                              : inc.statusCode >= 400
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-teal-100 text-teal-800'
                          }`}
                        >
                          {inc.statusCode}
                        </span>
                        <Badge tone={statusTone(inc.status)}>{inc.status}</Badge>
                        <Badge tone={severityTone(inc.severity)}>{inc.severity}</Badge>
                      </div>
                    </div>

                    <p className="text-xs font-semibold text-ink-900 line-clamp-2 break-words">
                      {inc.message}
                    </p>

                    <p className="text-[11px] font-mono text-ink-500 break-all">
                      <span className="font-bold text-ink-700">{inc.method}</span> {inc.endpoint}
                    </p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-ink-500">
                      <div className="min-w-0 truncate">
                        <span>{inc.hospitalName || 'Platform-wide'}</span>
                        <span> · </span>
                        <span>{fmtDateTime(inc.lastSeenAt)}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => openDetail(inc)}
                        className="btn btn-outline btn-sm inline-flex items-center gap-1 text-xs shrink-0"
                      >
                        <Eye className="h-3.5 w-3.5" /> View Details
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {/* Pagination bar */}
        {pagination.pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-ink-100 bg-ink-50/50 px-4 py-3 text-xs text-ink-600">
            <div>
              Showing page <strong>{pagination.page}</strong> of <strong>{pagination.pages}</strong> ({pagination.total} incidents)
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={pagination.page <= 1 || loading || bulkBusy}
                onClick={() => fetchIncidents(pagination.page - 1)}
                className="btn btn-outline btn-sm py-1 px-3"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={pagination.page >= pagination.pages || loading || bulkBusy}
                onClick={() => fetchIncidents(pagination.page + 1)}
                className="btn btn-outline btn-sm py-1 px-3"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Bulk Confirmation Dialog */}
      {bulkModal && (
        <Modal
          open={!!bulkModal}
          onClose={() => !bulkBusy && setBulkModal(null)}
          size="sm"
          title={
            bulkModal.action === 'delete'
              ? `Soft-delete ${selectedIds.length} incident(s)?`
              : bulkModal.action === 'resolved'
              ? `Mark ${selectedIds.length} incident(s) as Resolved?`
              : `Mark ${selectedIds.length} incident(s) as Ignored?`
          }
          footer={
            <>
              <button
                type="button"
                className="btn btn-outline"
                disabled={bulkBusy}
                onClick={() => setBulkModal(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={bulkBusy}
                className={`btn ${bulkModal.action === 'delete' ? 'btn-danger' : 'btn-primary'}`}
                onClick={() => executeBulkAction(bulkModal.action, bulkModal.note)}
              >
                {bulkBusy && <Spinner className="h-4 w-4 text-white" />}
                {bulkModal.action === 'delete'
                  ? 'Confirm Soft Delete'
                  : bulkModal.action === 'resolved'
                  ? 'Confirm Resolve'
                  : 'Confirm Ignore'}
              </button>
            </>
          }
        >
          <div className="space-y-3 text-sm text-ink-700">
            <p>
              {bulkModal.action === 'delete'
                ? 'Selected errors will be soft-deleted and hidden from operational views for the configured grace period.'
                : `This will transition ${selectedIds.length} selected incident(s) to "${bulkModal.action}". Mixed statuses that already match will be safely skipped.`}
            </p>

            {bulkModal.action === 'delete' && protectedSelectedCount > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
                <b>{protectedSelectedCount}</b> selected record(s) are marked <b>Protected</b> and will automatically be skipped.
              </div>
            )}

            {bulkModal.action === 'resolved' && hasCriticalSelected && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-2.5 text-xs text-red-800">
                Critical severity incident(s) are included in your selection. A resolution note of at least <b>5 characters</b> is required.
              </div>
            )}

            <div>
              <label className="label text-xs">
                {bulkModal.action === 'delete'
                  ? 'Deletion reason (optional)'
                  : bulkModal.action === 'resolved' && hasCriticalSelected
                  ? 'Resolution note (required for critical incidents) *'
                  : 'Note / Reason (optional)'}
              </label>
              <input
                type="text"
                maxLength={250}
                value={bulkModal.note}
                onChange={(e) => setBulkModal((prev) => ({ ...prev, note: e.target.value }))}
                placeholder={
                  bulkModal.action === 'delete'
                    ? 'e.g. Duplicate or obsolete resolved diagnostics'
                    : 'Enter resolution or triage note...'
                }
                className="input text-xs"
              />
            </div>
          </div>
        </Modal>
      )}

      {/* Detailed Technical Report Modal */}
      {selectedIncident && (
        <Modal
          title={`Technical Incident Report: ${selectedIncident.incidentId}`}
          open={!!selectedIncident}
          onClose={() => setSelectedIncident(null)}
          size="lg"
        >
          {detailLoading ? (
            <PageLoader text="Loading technical diagnostics..." />
          ) : (
            <div className="space-y-5 min-w-0">
              {/* Top Overview Banner */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-200 bg-ink-50/70 p-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base sm:text-lg font-extrabold text-ink-900">
                      {selectedIncident.incidentId}
                    </span>
                    <Badge tone={statusTone(selectedIncident.status)}>{selectedIncident.status}</Badge>
                    <Badge tone={severityTone(selectedIncident.severity)}>{selectedIncident.severity}</Badge>
                    <span className="rounded bg-ink-200 px-2 py-0.5 font-mono text-xs font-bold text-ink-800">
                      HTTP {selectedIncident.statusCode}
                    </span>
                    {selectedIncident.isProtected && <Badge tone="teal">Protected</Badge>}
                  </div>
                  <p className="text-xs text-ink-600">
                    First detected: <strong>{fmtDateTime(selectedIncident.firstSeenAt)}</strong> · Last seen:{' '}
                    <strong>{fmtDateTime(selectedIncident.lastSeenAt)}</strong> ({selectedIncident.occurrenceCount}{' '}
                    occurrence(s))
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText(selectedIncident.incidentId, 'Incident ID')}
                    className="btn btn-outline btn-sm inline-flex items-center gap-1 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy ID
                  </button>
                  {!selectedIncident.isProtected && (
                    <button
                      type="button"
                      disabled={deletingSingle}
                      onClick={handleSingleSoftDelete}
                      className="btn btn-outline btn-sm text-red-600 border-red-200 hover:bg-red-50 inline-flex items-center gap-1 text-xs"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {deletingSingle ? 'Deleting...' : 'Soft Delete'}
                    </button>
                  )}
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
                      Resolution / Investigation Notes{' '}
                      {newStatus === 'resolved' && selectedIncident.severity === 'critical'
                        ? '(Mandatory for Critical)'
                        : '(Optional)'}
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
                    disabled={
                      updatingStatus ||
                      (newStatus === selectedIncident.status &&
                        resolutionNote === (selectedIncident.resolutionNote || ''))
                    }
                    className="btn btn-primary btn-sm inline-flex items-center gap-2"
                  >
                    {updatingStatus ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    )}
                    Save Status &amp; Append Audit Record
                  </button>
                </div>
              </form>

              {/* Diagnostics Columns */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-w-0">
                <div className="rounded-xl border border-ink-200 p-4 space-y-2.5 text-xs min-w-0">
                  <h5 className="font-bold text-ink-900 uppercase tracking-wider text-[11px] border-b pb-1.5">
                    Request &amp; Environment
                  </h5>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Endpoint:</span>
                    <span className="font-mono font-bold text-ink-800 break-all text-right">
                      {selectedIncident.method} {selectedIncident.endpoint}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Request ID:</span>
                    <span className="font-mono text-ink-700 truncate min-w-0" title={selectedIncident.requestId}>
                      {selectedIncident.requestId}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Affected Module:</span>
                    <span className="font-semibold text-ink-800 text-right">{selectedIncident.module}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Execution Latency:</span>
                    <span className="font-semibold text-ink-800">{selectedIncident.durationMs} ms</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Environment:</span>
                    <span className="font-mono text-ink-800 text-right">
                      {selectedIncident.serverEnv} (Node {selectedIncident.nodeVersion})
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Database Connection:</span>
                    <span className="font-semibold text-teal-700">{selectedIncident.databaseStatus}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-ink-200 p-4 space-y-2.5 text-xs min-w-0">
                  <h5 className="font-bold text-ink-900 uppercase tracking-wider text-[11px] border-b pb-1.5">
                    Tenant &amp; Actor Attribution
                  </h5>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Hospital:</span>
                    <span className="font-semibold text-ink-900 text-right break-words">
                      {selectedIncident.hospitalName || 'Platform Core (System)'}
                    </span>
                  </div>
                  {selectedIncident.hospital?.code && (
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-500 shrink-0">Hospital Code:</span>
                      <span className="font-mono font-bold">{selectedIncident.hospital.code}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Authenticated Role:</span>
                    <span className="font-semibold capitalize text-ink-800">
                      {selectedIncident.userRole || 'Unauthenticated'}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">User Email:</span>
                    <span className="text-ink-700 break-all text-right">{selectedIncident.userEmail || 'N/A'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">Client IP Address:</span>
                    <span className="font-mono text-ink-700">{selectedIncident.ipAddress || '127.0.0.1'}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-500 shrink-0">User Agent:</span>
                    <span className="truncate min-w-0 text-ink-500" title={selectedIncident.userAgent}>
                      {selectedIncident.userAgent || 'Unknown'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Error Message & Stack Trace */}
              <div className="min-w-0">
                <div className="flex items-center justify-between mb-1.5">
                  <h5 className="font-bold text-ink-900 text-xs uppercase tracking-wider">
                    Error Details &amp; Stack Trace
                  </h5>
                  <button
                    type="button"
                    onClick={() =>
                      copyText(
                        `${selectedIncident.errorType}: ${selectedIncident.message}\n\n${selectedIncident.stackTrace || ''}`,
                        'Stack trace'
                      )
                    }
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-600 hover:text-teal-800"
                  >
                    <Copy className="h-3 w-3" /> Copy Stack Trace
                  </button>
                </div>

                <div className="rounded-xl border border-lavender-200 bg-[#F4F3FA] p-4 font-mono text-xs text-ink-800 overflow-y-auto max-h-72">
                  <div className="text-danger-600 font-bold mb-2 break-words">
                    [{selectedIncident.errorType}] {selectedIncident.message}
                  </div>
                  {selectedIncident.stackTrace ? (
                    <pre className="whitespace-pre-wrap break-words text-[11px] leading-relaxed text-ink-600">
                      {selectedIncident.stackTrace}
                    </pre>
                  ) : (
                    <p className="text-ink-400 italic">No stack trace captured for this incident.</p>
                  )}
                </div>
              </div>

              {/* Sanitized Request Payload */}
              {selectedIncident.requestBody && Object.keys(selectedIncident.requestBody).length > 0 && (
                <div className="min-w-0">
                  <h5 className="font-bold text-ink-900 text-xs uppercase tracking-wider mb-1.5">
                    Sanitized Request Body (Confidential Fields Redacted)
                  </h5>
                  <div className="rounded-xl border border-ink-200 bg-ink-50 p-3 font-mono text-xs text-ink-800 overflow-y-auto max-h-40">
                    <pre className="whitespace-pre-wrap break-words text-[11px]">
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
                        <li key={h._id || i} className="p-3 hover:bg-ink-50/50 flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-semibold text-ink-900">{h.changedByName || 'Administrator'}</span>
                              <span className="text-ink-400">changed status from</span>
                              <Badge tone="gray">{h.previousStatus}</Badge>
                              <span className="text-ink-400">&rarr;</span>
                              <Badge tone={statusTone(h.newStatus)}>{h.newStatus}</Badge>
                            </div>
                            {h.note && (
                              <p className="mt-1.5 text-xs text-ink-700 bg-ink-50 rounded-lg p-2 border border-ink-100 font-sans break-words">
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
          )}
        </Modal>
      )}
    </div>
  );
}
