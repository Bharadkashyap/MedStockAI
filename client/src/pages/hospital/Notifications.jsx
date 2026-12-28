import { useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  PackageCheck,
  PackageX,
  RefreshCw,
  Trash2,
  HeartPulse,
  Droplets,
  ExternalLink,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useFetch } from '../../api/hooks';
import { EmptyState, PageHeader, PageLoader, Spinner, Tabs, Badge } from '../../components/ui';
import { fmtDateTime } from '../../utils/format';
import NotificationDetailModal from '../../components/NotificationDetailModal';

const ICON = {
  low_stock: AlertTriangle,
  out_of_stock: PackageX,
  near_expiry: CalendarClock,
  expired: CalendarClock,
  po_received: PackageCheck,
  system: Bell,
  exchange: HeartPulse,
  blood_low: Droplets,
  blood_expired: CalendarClock,
  blood_near_expiry: CalendarClock,
  request: HeartPulse,
};

const TONE = {
  critical: 'bg-red-50 text-red-600',
  warning: 'bg-amber-50 text-amber-600',
  info: 'bg-brand-50 text-brand-600',
};

export default function Notifications() {
  const { data, loading, reload } = useFetch('/notifications');
  const [tab, setTab] = useState('all');
  const [busy, setBusy] = useState(false);
  const [selectedNotif, setSelectedNotif] = useState(null);

  const run = async (fn, msg) => {
    try {
      await fn();
      if (msg) toast.success(msg);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const scan = async () => {
    setBusy(true);
    await run(() => api.post('/notifications/scan'), 'Stock and expiry check completed');
    setBusy(false);
  };

  if (loading) return <PageLoader />;

  const items = (data?.items || []).filter(
    (n) => tab === 'all' || (tab === 'unread' ? !n.isRead : n.severity === tab)
  );

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle="Alerts are created automatically when stock runs low, batches near expiry, or urgent hospital requests arrive."
        actions={
          <>
            <button className="btn btn-outline" onClick={scan} disabled={busy}>
              {busy ? <Spinner className="h-4 w-4" /> : <RefreshCw className="h-4 w-4" />} Check now
            </button>
            <button
              className="btn btn-outline"
              onClick={() => run(() => api.patch('/notifications/read-all'), 'All marked as read')}
              disabled={!data?.unread}
            >
              <CheckCheck className="h-4 w-4" /> Mark all read
            </button>
            <button
              className="btn btn-outline"
              onClick={() => run(() => api.delete('/notifications/read'), 'Read notifications cleared')}
            >
              <Trash2 className="h-4 w-4" /> Clear read
            </button>
          </>
        }
      />

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'all', label: 'All', count: data?.items?.length || 0 },
            { value: 'unread', label: 'Unread', count: data?.unread || 0 },
            { value: 'critical', label: 'Critical' },
            { value: 'warning', label: 'Warnings' },
          ]}
        />
      </div>

      <div className="card divide-y divide-ink-100 overflow-hidden shadow-sm">
        {items.length === 0 ? (
          <EmptyState
            icon={Bell}
            title="You're all caught up"
            text="New alerts and notifications will appear here."
          />
        ) : (
          items.map((n) => {
            const Icon = ICON[n.type] || Bell;
            return (
              <div
                key={n._id}
                onClick={() => setSelectedNotif(n)}
                className={`group flex cursor-pointer items-start gap-4 p-4 transition hover:bg-ink-50/80 ${
                  n.isRead ? '' : 'bg-brand-50/40'
                }`}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => e.key === 'Enter' && setSelectedNotif(n)}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                    TONE[n.severity] || 'bg-ink-100 text-ink-600'
                  }`}
                >
                  <Icon className="h-5 w-5" />
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p
                      className={`text-sm ${
                        n.isRead ? 'font-medium text-ink-700' : 'font-bold text-ink-950'
                      }`}
                    >
                      {n.title}
                    </p>
                    {n.severity === 'critical' && (
                      <Badge tone="red" className="text-[10px] uppercase">
                        Critical
                      </Badge>
                    )}
                    {n.severity === 'warning' && (
                      <Badge tone="amber" className="text-[10px] uppercase">
                        Warning
                      </Badge>
                    )}
                  </div>

                  <p className="mt-0.5 line-clamp-2 text-sm text-ink-600">{n.message}</p>

                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-ink-400">
                    <span>{fmtDateTime(n.createdAt)}</span>
                    {n.medicine && (
                      <span className="font-medium text-teal-700">
                        • {n.medicine.name}
                      </span>
                    )}
                    {n.hospital && (
                      <span className="text-ink-500">
                        • {typeof n.hospital === 'object' ? n.hospital.name : n.hospital}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="flex shrink-0 items-center gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {!n.isRead && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm text-xs"
                      onClick={() => run(() => api.patch(`/notifications/${n._id}/read`))}
                    >
                      Mark read
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-ink-400 group-hover:text-brand-600"
                    onClick={() => setSelectedNotif(n)}
                    title="View details"
                  >
                    <ExternalLink className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Centered Notification Details Modal Overlay */}
      {selectedNotif && (
        <NotificationDetailModal
          notification={selectedNotif}
          open={!!selectedNotif}
          onClose={() => setSelectedNotif(null)}
          onMarkRead={async (notif) => {
            await run(() => api.patch(`/notifications/${notif._id}/read`));
            setSelectedNotif((prev) => (prev ? { ...prev, isRead: true } : null));
          }}
        />
      )}
    </>
  );
}
