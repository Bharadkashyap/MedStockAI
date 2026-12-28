import { useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Clock, Database, Eye, Play, RotateCcw, Save, ShieldCheck, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import Modal, { ConfirmDialog } from '../../components/Modal';
import { Badge, Checkbox, Input, Note, PageHeader, PageLoader, Spinner, Tabs } from '../../components/ui';
import { fmtDateTime, num } from '../../utils/format';

const TOGGLES = [
  ['notifyOnLowStock', 'Low-stock / out-of-stock alerts (medicines)'],
  ['notifyOnExpiry', 'Expiry alerts (medicines and blood units)'],
  ['notifyOnBloodShortage', 'Blood shortage alerts (per blood group)'],
  ['notifyOnNewRequest', 'Notify a hospital when it receives a new request'],
];

const CLEANUP_STATUS_TONES = {
  idle: 'gray',
  running: 'blue',
  success: 'green',
  failed: 'red',
};

const RETENTION_FIELDS = [
  {
    key: 'userActivityLogRetentionDays',
    label: 'User Activity Log Retention (days)',
    hint: 'Active hospital user activity logs are soft-deleted after this period (1–3650 days).',
    min: 1,
    max: 3650,
  },
  {
    key: 'systemAuditLogRetentionDays',
    label: 'System Audit Log Retention (days)',
    hint: 'Administrative & system audit logs follow this retention period (1–3650 days). Protected compliance logs are preserved.',
    min: 1,
    max: 3650,
  },
  {
    key: 'resolvedIssueRetentionDays',
    label: 'Resolved Issue Retention (days)',
    hint: 'Calculated from the issue resolved date. Unresolved or reopened issues are never deleted (1–3650 days).',
    min: 1,
    max: 3650,
  },
  {
    key: 'softDeleteGraceDays',
    label: 'Soft Delete Grace Period (days)',
    hint: 'Soft-deleted records remain hidden in MongoDB for this recovery window before permanent hard delete (1–365 days).',
    min: 1,
    max: 365,
  },
];

export default function SystemSettings() {
  const { data, loading, reload } = useFetch('/admin/system-settings');
  const { data: retentionData, loading: retentionLoading, reload: reloadRetention } = useFetch('/admin/retention');
  const [s, setS] = useState(null);
  const [retForm, setRetForm] = useState({
    userActivityLogRetentionDays: 60,
    systemAuditLogRetentionDays: 60,
    resolvedIssueRetentionDays: 30,
    softDeleteGraceDays: 30,
  });
  const [retErrors, setRetErrors] = useState({});
  const [saving, setSaving] = useState(false);
  const [savingRetention, setSavingRetention] = useState(false);
  const [confirmCleanup, setConfirmCleanup] = useState(false);
  const [runningCleanup, setRunningCleanup] = useState(false);
  const [inspectOpen, setInspectOpen] = useState(false);
  const [inspectType, setInspectType] = useState('issues');
  const [inspectItems, setInspectItems] = useState([]);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [reopeningId, setReopeningId] = useState(null);

  useEffect(() => {
    if (data) setS(data);
  }, [data]);

  useEffect(() => {
    if (retentionData?.config) {
      setRetForm({
        userActivityLogRetentionDays: retentionData.config.userActivityLogRetentionDays ?? 60,
        systemAuditLogRetentionDays: retentionData.config.systemAuditLogRetentionDays ?? 60,
        resolvedIssueRetentionDays: retentionData.config.resolvedIssueRetentionDays ?? 30,
        softDeleteGraceDays: retentionData.config.softDeleteGraceDays ?? 30,
      });
    }
  }, [retentionData]);

  if (loading || !s) return <PageLoader />;

  const numInput = (k) => (e) => setS({ ...s, [k]: e.target.value });

  const validateRetentionForm = () => {
    const errs = {};
    const parsed = {};
    for (const f of RETENTION_FIELDS) {
      const raw = retForm[f.key];
      const val = Number(raw);
      if (raw === '' || raw === null || raw === undefined || !Number.isInteger(val) || val < f.min || val > f.max) {
        errs[f.key] = `Enter a whole number between ${f.min} and ${f.max} days`;
      } else {
        parsed[f.key] = val;
      }
    }
    setRetErrors(errs);
    return { valid: Object.keys(errs).length === 0, parsed };
  };

  const save = async () => {
    setSaving(true);
    try {
      await api.put('/admin/system-settings', s);
      toast.success('System settings saved');
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const saveRetention = async () => {
    const { valid, parsed } = validateRetentionForm();
    if (!valid) {
      toast.error('Please fix invalid retention values before saving');
      return;
    }
    setSavingRetention(true);
    try {
      await api.put('/admin/retention', parsed);
      toast.success('Data retention settings saved');
      reloadRetention();
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSavingRetention(false);
    }
  };

  const runCleanupNow = async () => {
    setRunningCleanup(true);
    try {
      const res = await api.post('/admin/retention/cleanup');
      const sum = res.data?.data?.summary;
      if (sum) {
        toast.success(
          `Cleanup finished: ${sum.totalSoftDeletedRun || 0} soft-deleted, ${sum.totalHardDeletedRun || 0} permanently deleted.`
        );
      } else {
        toast.success('Database cleanup executed successfully');
      }
      reloadRetention();
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRunningCleanup(false);
      setConfirmCleanup(false);
    }
  };

  const loadDeletedPreview = async (type = inspectType) => {
    setInspectLoading(true);
    try {
      const res = await api.get(`/admin/retention/deleted?type=${type}&limit=50`);
      setInspectItems(res.data?.data?.items || []);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setInspectLoading(false);
    }
  };

  const openInspector = (type = 'issues') => {
    setInspectType(type);
    setInspectOpen(true);
    loadDeletedPreview(type);
  };

  const reopenDeletedIssue = async (item) => {
    setReopeningId(item._id);
    try {
      await api.patch(`/system-errors/${item._id}/status`, {
        status: 'unresolved',
        note: 'Restored by Super Admin from grace-period retention inspection',
      });
      toast.success(`Incident ${item.incidentId} reopened and restored`);
      loadDeletedPreview('issues');
      reloadRetention();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setReopeningId(null);
    }
  };

  const schedule = retentionData?.schedule || {};
  const totals = retentionData?.totals || {};
  const activeCounts = totals.activeCounts || {};

  return (
    <>
      <PageHeader
        title="System settings & alerts"
        subtitle="Defaults for new hospitals, blood alert thresholds, notification rules and centralized log retention for the whole network."
        actions={
          <button className="btn btn-primary" onClick={save} disabled={saving}>
            {saving && <Spinner className="h-4 w-4 text-white" />}Save settings
          </button>
        }
      />

      <div className="grid gap-5 xl:grid-cols-2">
        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Defaults for new hospitals</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Near-expiry window (days)"
              type="number"
              min="1"
              value={s.defaultNearExpiryDays}
              onChange={numInput('defaultNearExpiryDays')}
            />
            <Input
              label="Critical-expiry window (days)"
              type="number"
              min="1"
              value={s.defaultCriticalExpiryDays}
              onChange={numInput('defaultCriticalExpiryDays')}
            />
          </div>
          <Note tone="blue">
            Each hospital copies these values when it is first set up. Hospital Admins can then change their own medicine alert windows.
          </Note>
        </div>

        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Blood alert thresholds (all hospitals)</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Low-stock threshold (units per group)"
              type="number"
              min="0"
              value={s.bloodLowStockThreshold}
              onChange={numInput('bloodLowStockThreshold')}
              hint="At or below this many available units, a shortage alert is raised."
            />
            <Input
              label="Near-expiry window (days)"
              type="number"
              min="1"
              value={s.bloodNearExpiryDays}
              onChange={numInput('bloodNearExpiryDays')}
            />
          </div>
        </div>

        <div className="card space-y-3 p-5">
          <h3 className="font-bold text-ink-800">Notification rules</h3>
          {TOGGLES.map(([k, l]) => (
            <Checkbox
              key={k}
              label={l}
              checked={!!s[k]}
              onChange={(e) => setS({ ...s, [k]: e.target.checked })}
            />
          ))}
        </div>

        <div className="card space-y-4 p-5">
          <h3 className="font-bold text-ink-800">Requests &amp; transfer policy</h3>
          <Input
            label="Flag a request as overdue after (hours)"
            type="number"
            min="1"
            value={s.pendingRequestAlertHours}
            onChange={numInput('pendingRequestAlertHours')}
          />
          <Checkbox label="Stock transfers need the donor Hospital Admin's final approval" checked disabled readOnly />
          <p className="text-xs text-ink-500">
            This policy is always on: Pharmacists and Blood Bank Staff can respond to and dispatch requests but can never approve a transfer.
          </p>
        </div>
      </div>

      {/* Data Retention & Cleanup Settings */}
      <div className="card mt-6 p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-ink-100 pb-4">
          <div>
            <div className="flex items-center gap-2">
              <Database className="h-5 w-5 text-brand-600" />
              <h2 className="text-lg font-extrabold text-ink-900">Data Retention &amp; Cleanup Settings</h2>
              <Badge tone={CLEANUP_STATUS_TONES[schedule.lastCleanupStatus] || 'gray'}>
                Status: {schedule.lastCleanupStatus || 'idle'}
              </Badge>
            </div>
            <p className="mt-1 text-xs sm:text-sm text-ink-500">
              Configure how long operational logs and resolved system issues remain active before soft deletion, and the grace period before permanent database cleanup.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="btn btn-outline inline-flex items-center gap-1.5"
              onClick={() => openInspector('issues')}
            >
              <Eye className="h-4 w-4 text-ink-600" />
              Inspect Grace Period
            </button>
            <button
              type="button"
              className="btn btn-outline inline-flex items-center gap-1.5"
              onClick={() => setConfirmCleanup(true)}
              disabled={runningCleanup || schedule.isRunning}
            >
              <Play className="h-4 w-4 text-amber-600" />
              Run Cleanup Now
            </button>
            <button
              type="button"
              className="btn btn-primary inline-flex items-center gap-1.5"
              onClick={saveRetention}
              disabled={savingRetention}
            >
              {savingRetention ? <Spinner className="h-4 w-4 text-white" /> : <Save className="h-4 w-4" />}
              Save Retention Settings
            </button>
          </div>
        </div>

        {/* Execution Telemetry Cards */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4 tabular-nums">
          <div className="rounded-lg border border-ink-200/70 bg-ink-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-ink-500">
              <span>Last Cleanup Execution</span>
              <Clock className="h-4 w-4 text-brand-600" />
            </div>
            <p className="mt-1.5 text-sm font-bold text-ink-900">
              {retentionLoading ? 'Loading…' : schedule.lastCleanupAt ? fmtDateTime(schedule.lastCleanupAt) : 'Not executed yet'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-500">
              {schedule.lastCleanupTrigger ? `Trigger: ${schedule.lastCleanupTrigger}` : 'Runs automatically every 24h'}
            </p>
          </div>

          <div className="rounded-lg border border-ink-200/70 bg-ink-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-ink-500">
              <span>Next Scheduled Cleanup</span>
              <CalendarClock className="h-4 w-4 text-teal-600" />
            </div>
            <p className="mt-1.5 text-sm font-bold text-ink-900">
              {retentionLoading ? 'Loading…' : schedule.nextScheduledCleanupAt ? fmtDateTime(schedule.nextScheduledCleanupAt) : 'Pending first cycle'}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-500">
              Interval: Every {schedule.intervalHours || 24} hours
            </p>
          </div>

          <div className="rounded-lg border border-ink-200/70 bg-ink-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-ink-500">
              <span>Total Records Soft Deleted</span>
              <ShieldCheck className="h-4 w-4 text-amber-600" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-ink-900">
              {num(totals.totalRecordsSoftDeleted || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-500">
              {num(totals.pendingHardDeleteCount || 0)} currently in grace period
            </p>
          </div>

          <div className="rounded-lg border border-ink-200/70 bg-ink-50/60 p-3.5">
            <div className="flex items-center justify-between text-xs font-medium text-ink-500">
              <span>Total Records Permanently Deleted</span>
              <Trash2 className="h-4 w-4 text-red-600" />
            </div>
            <p className="mt-1.5 text-xl font-bold text-ink-900">
              {num(totals.totalRecordsHardDeleted || 0)}
            </p>
            <p className="mt-0.5 text-[11px] text-ink-500">
              Only expired soft-deleted items are purged
            </p>
          </div>
        </div>

        {schedule.lastCleanupStatus === 'failed' && schedule.lastCleanupError && (
          <div className="mt-4">
            <Note tone="red">
              Last scheduled/manual cleanup reported an error: <b>{schedule.lastCleanupError}</b>
            </Note>
          </div>
        )}

        {/* Retention Form Inputs */}
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          {RETENTION_FIELDS.map((field) => (
            <Input
              key={field.key}
              label={field.label}
              type="number"
              min={field.min}
              max={field.max}
              step="1"
              value={retForm[field.key]}
              error={retErrors[field.key]}
              hint={field.hint}
              onChange={(e) => {
                setRetForm((prev) => ({ ...prev, [field.key]: e.target.value }));
                if (retErrors[field.key]) {
                  setRetErrors((prev) => ({ ...prev, [field.key]: '' }));
                }
              }}
            />
          ))}
        </div>

        {/* Live Coverage & Safety Info */}
        <div className="mt-5 grid gap-3 rounded-xl border border-brand-100 bg-brand-50/40 p-4 sm:grid-cols-2 lg:grid-cols-4 text-xs">
          <div>
            <span className="text-ink-500">Active User Activity Logs</span>
            <p className="font-bold text-ink-900">{num(activeCounts.userActivityLogs || 0)}</p>
          </div>
          <div>
            <span className="text-ink-500">Active System Audit Logs</span>
            <p className="font-bold text-ink-900">{num(activeCounts.systemAuditLogs || 0)}</p>
          </div>
          <div>
            <span className="text-ink-500">Active Resolved Issues</span>
            <p className="font-bold text-ink-900">{num(activeCounts.resolvedIssues || 0)}</p>
          </div>
          <div>
            <span className="text-ink-500">Protected Open / In-Progress Issues</span>
            <p className="font-bold text-teal-700">{num(activeCounts.unresolvedIssues || 0)} preserved</p>
          </div>
        </div>

        <div className="mt-4">
          <Note tone="teal">
            <div className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" />
              <span>
                Two-stage lifecycle protection: expired logs and resolved issues are first <b>soft-deleted</b> and hidden from dashboards/reports, then permanently removed only after the <b>Soft Delete Grace Period</b> expires. Medicine inventory, blood stock, sales, billing, users, and hospital records are never touched by automated cleanup.
              </span>
            </div>
          </Note>
        </div>
      </div>

      <ConfirmDialog
        open={confirmCleanup}
        onClose={() => !runningCleanup && setConfirmCleanup(false)}
        onConfirm={runCleanupNow}
        loading={runningCleanup}
        confirmText="Execute Cleanup"
        title="Run database cleanup now?"
        message="This will evaluate expired logs and resolved issues against the saved retention periods, soft-delete newly expired records, and permanently remove records whose soft-delete grace period has expired. Active grace-period records and unresolved issues will never be bypassed or deleted prematurely."
      />

      <Modal
        open={inspectOpen}
        onClose={() => setInspectOpen(false)}
        size="lg"
        title="Soft-Deleted Records (Grace Period)"
        subtitle="Authorized Super Admin inspection of records hidden from operational views while awaiting permanent cleanup."
      >
        <div className="space-y-4">
          <Tabs
            value={inspectType}
            onChange={(val) => {
              setInspectType(val);
              loadDeletedPreview(val);
            }}
            tabs={[
              { value: 'issues', label: 'Resolved Issues', count: totals.pendingBreakdown?.resolvedIssues || 0 },
              { value: 'audit', label: 'Audit & Activity Logs', count: totals.pendingBreakdown?.auditLogs || 0 },
            ]}
          />

          {inspectLoading ? (
            <PageLoader text="Loading grace-period records…" />
          ) : inspectItems.length === 0 ? (
            <div className="rounded-xl border border-ink-100 bg-ink-50/40 p-8 text-center text-sm text-ink-500">
              No soft-deleted {inspectType === 'issues' ? 'issues' : 'audit logs'} are currently in the grace period.
            </div>
          ) : (
            <div className="max-h-96 overflow-y-auto divide-y divide-ink-100 rounded-xl border border-ink-100">
              {inspectItems.map((item) => (
                <div key={item._id} className="flex flex-wrap items-center justify-between gap-3 p-3.5 text-xs">
                  <div className="min-w-0 flex-1 space-y-1">
                    {inspectType === 'issues' ? (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-bold text-brand-700">{item.incidentId}</span>
                          <Badge tone="gray">{item.severity}</Badge>
                          <span className="text-ink-500">{item.module}</span>
                        </div>
                        <p className="font-medium text-ink-800 truncate">{item.message}</p>
                      </>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-2">
                          <code className="rounded bg-ink-100 px-1.5 py-0.5 font-semibold">{item.action}</code>
                          <Badge tone={item.logCategory === 'system_audit' ? 'purple' : 'blue'}>
                            {item.logCategory === 'system_audit' ? 'System Audit' : 'User Activity'}
                          </Badge>
                          {item.hospital?.name && <span className="text-ink-500">{item.hospital.name}</span>}
                        </div>
                        <p className="font-medium text-ink-800 truncate">{item.summary}</p>
                      </>
                    )}
                    <p className="text-[11px] text-ink-500">
                      Soft-deleted: <b>{fmtDateTime(item.deletedAt)}</b> · Scheduled purge: <b>{fmtDateTime(item.scheduledHardDeleteAt)}</b>
                      {item.deletionReason ? ` · ${item.deletionReason}` : ''}
                    </p>
                  </div>

                  {inspectType === 'issues' && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm inline-flex items-center gap-1"
                      disabled={reopeningId === item._id}
                      onClick={() => reopenDeletedIssue(item)}
                    >
                      {reopeningId === item._id ? <Spinner className="h-3.5 w-3.5" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      Reopen Issue
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
