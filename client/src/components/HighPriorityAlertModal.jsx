import { useEffect, useState, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  AlertOctagon,
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Eye,
  ShieldAlert,
  X,
  CheckCircle2,
} from 'lucide-react';
import api from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Badge } from './ui';
import { fmtDateTime } from '../utils/format';
import NotificationDetailModal from './NotificationDetailModal';

export default function HighPriorityAlertModal() {
  const { user, isSuper } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [queue, setQueue] = useState([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [detailAlert, setDetailAlert] = useState(null);
  const [busy, setBusy] = useState(false);

  // Storage key for dismissed or acknowledged alert IDs
  const storageKey = user ? `medstock_ack_alerts_${user._id}` : null;

  const getAcknowledgedSet = useCallback(() => {
    if (!storageKey) return new Set();
    try {
      const stored = localStorage.getItem(storageKey);
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  }, [storageKey]);

  const markAcknowledgedInStorage = useCallback(
    (alertId) => {
      if (!storageKey || !alertId) return;
      try {
        const currentSet = getAcknowledgedSet();
        currentSet.add(alertId);
        // Keep max 500 recent IDs to avoid storage bloat
        const arr = Array.from(currentSet).slice(-500);
        localStorage.setItem(storageKey, JSON.stringify(arr));
      } catch {
        // ignore
      }
    },
    [storageKey, getAcknowledgedSet]
  );

  // Poll high-priority alerts from backend
  const fetchAlerts = useCallback(async () => {
    if (!user || isSuper) return;
    try {
      const res = await api.get('/notifications/high-priority');
      const alerts = res.data.data || [];
      const ackSet = getAcknowledgedSet();

      // Filter: only genuine high priority and critical events not yet acknowledged
      const unacknowledged = alerts.filter(
        (a) => !ackSet.has(a._id) && !a.isRead
      );

      setQueue(unacknowledged);
      setCurrentIndex((prev) =>
        prev >= unacknowledged.length ? Math.max(0, unacknowledged.length - 1) : prev
      );
    } catch {
      // ignore network errors during background polling
    }
  }, [user, isSuper, getAcknowledgedSet]);

  useEffect(() => {
    fetchAlerts();
    const interval = setInterval(fetchAlerts, 25000); // 25s polling
    return () => clearInterval(interval);
  }, [fetchAlerts, location.pathname]);

  if (!queue.length) return null;

  const currentAlert = queue[currentIndex] || queue[0];
  if (!currentAlert) return null;

  const isCritical = currentAlert.severity === 'critical';

  const handleAcknowledge = async () => {
    setBusy(true);
    try {
      await api.patch(`/notifications/${currentAlert._id}/read`);
    } catch {
      // continue even if offline
    } finally {
      markAcknowledgedInStorage(currentAlert._id);
      setQueue((prev) => prev.filter((a) => a._id !== currentAlert._id));
      setBusy(false);
    }
  };

  const handleDismiss = () => {
    markAcknowledgedInStorage(currentAlert._id);
    setQueue((prev) => prev.filter((a) => a._id !== currentAlert._id));
  };

  const handleAction = async () => {
    markAcknowledgedInStorage(currentAlert._id);
    try {
      await api.patch(`/notifications/${currentAlert._id}/read`);
    } catch {
      // continue
    }
    setQueue((prev) => prev.filter((a) => a._id !== currentAlert._id));
    if (currentAlert.link) {
      navigate(currentAlert.link);
    }
  };

  const getActionTitle = () => {
    const link = currentAlert.link || '';
    if (link.startsWith('/requests') || link.startsWith('/exchange')) return 'Respond to Request';
    if (link.startsWith('/expiry')) return 'Review Expiry';
    if (link.startsWith('/low-stock')) return 'Review Low Stock';
    if (link.startsWith('/medicines') || link.startsWith('/blood')) return 'View Inventory';
    if (link.startsWith('/approvals')) return 'Review Disposals';
    return 'Take Action';
  };

  const content = (
    <>
      {/* Centered High Priority Modal Overlay */}
      <div className="fixed inset-0 z-[999] flex items-center justify-center p-3 sm:p-4 bg-[#28283D]/40 backdrop-blur-[3px] animate-in fade-in">
        <div
          className={`relative w-full max-w-lg overflow-hidden rounded-xl bg-white shadow-pop border anim-pop ${
            isCritical
              ? 'border-danger-200 border-t-4 border-t-danger-500'
              : 'border-warning-200 border-t-4 border-t-warning-500'
          }`}
          role="alertdialog"
          aria-modal="true"
        >
          {/* Header Banner */}
          <div
            className={`flex items-center justify-between px-4 py-3.5 sm:px-5 border-b ${
              isCritical ? 'bg-danger-50 border-danger-100 text-danger-700' : 'bg-warning-50 border-warning-100 text-warning-700'
            }`}
          >
            <div className="flex items-center gap-3">
              <div className={`flex h-9 w-9 items-center justify-center rounded-lg shrink-0 ring-1 ring-inset ${isCritical ? 'bg-white text-danger-500 ring-danger-200' : 'bg-white text-warning-600 ring-warning-200'}`}>
                {isCritical ? (
                  <AlertOctagon className="h-[18px] w-[18px]" />
                ) : (
                  <AlertTriangle className="h-[18px] w-[18px]" />
                )}
              </div>
              <div>
                <p className="text-xs font-bold tracking-wider uppercase">
                  {isCritical ? 'Critical Alert' : 'High Priority Alert'}
                </p>
                <p className="text-xs opacity-80 capitalize">
                  {currentAlert.type.replace(/_/g, ' ')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {queue.length > 1 && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset ring-ink-200/70 tabular-nums">
                  {currentIndex + 1} of {queue.length}
                </span>
              )}
              <button
                type="button"
                onClick={handleDismiss}
                className="rounded-lg p-1.5 text-ink-500 hover:bg-black/5 hover:text-ink-800"
                title="Dismiss"
              >
                <X className="h-[18px] w-[18px]" />
              </button>
            </div>
          </div>

          {/* Modal Content */}
          <div className="p-4 sm:p-6">
            <div className="mb-4">
              <div className="flex items-center justify-between gap-2">
                <Badge tone={isCritical ? 'red' : 'amber'}>
                  {currentAlert.severity.toUpperCase()}
                </Badge>
                <span className="text-xs font-mono text-ink-400">
                  REF: {currentAlert._id.slice(-8).toUpperCase()}
                </span>
              </div>
              <h3 className="mt-2 text-lg font-bold text-ink-950">
                {currentAlert.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-700 whitespace-pre-wrap">
                {currentAlert.message}
              </p>
            </div>

            {/* Context details */}
            <div className="mb-6 space-y-1.5 rounded-xl border border-ink-100 bg-ink-50/70 p-3.5 text-xs">
              {currentAlert.hospital && (
                <div className="flex items-center justify-between text-ink-700">
                  <span className="font-semibold text-ink-500">Hospital:</span>
                  <span className="font-bold text-ink-900 flex items-center gap-1">
                    <Building2 className="h-3.5 w-3.5 text-brand-600" />
                    {typeof currentAlert.hospital === 'object'
                      ? currentAlert.hospital.name
                      : currentAlert.hospital}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-ink-700">
                <span className="font-semibold text-ink-500">Triggered At:</span>
                <span className="font-medium text-ink-800 flex items-center gap-1">
                  <Clock className="h-3.5 w-3.5 text-ink-400" />
                  {fmtDateTime(currentAlert.createdAt)}
                </span>
              </div>
            </div>

            {/* Pagination between queued alerts if multiple */}
            {queue.length > 1 && (
              <div className="mb-4 flex items-center justify-between border-t border-ink-100 pt-3 text-xs text-ink-500">
                <button
                  type="button"
                  disabled={currentIndex === 0}
                  onClick={() => setCurrentIndex((i) => Math.max(0, i - 1))}
                  className="btn btn-ghost btn-sm gap-1 !py-1 text-xs disabled:opacity-30"
                >
                  <ChevronLeft className="h-3.5 w-3.5" /> Previous Alert
                </button>
                <span>
                  Alert {currentIndex + 1} of {queue.length}
                </span>
                <button
                  type="button"
                  disabled={currentIndex === queue.length - 1}
                  onClick={() =>
                    setCurrentIndex((i) => Math.min(queue.length - 1, i + 1))
                  }
                  className="btn btn-ghost btn-sm gap-1 !py-1 text-xs disabled:opacity-30"
                >
                  Next Alert <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-ink-100 pt-4">
              <button
                type="button"
                onClick={() => setDetailAlert(currentAlert)}
                className="btn btn-outline btn-sm gap-1.5"
              >
                <Eye className="h-4 w-4" />
                View Details
              </button>

              <button
                type="button"
                onClick={handleAcknowledge}
                disabled={busy}
                className="btn btn-outline btn-sm gap-1.5 border-emerald-600 text-emerald-700 hover:bg-emerald-50"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Acknowledge
              </button>

              {currentAlert.link && (
                <button
                  type="button"
                  onClick={handleAction}
                  className={`btn btn-sm gap-1.5 ${
                    isCritical ? 'btn-danger' : 'btn-primary'
                  }`}
                >
                  <ExternalLink className="h-4 w-4" />
                  {getActionTitle()}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Full Details Modal Overlay if requested */}
      {detailAlert && (
        <NotificationDetailModal
          notification={detailAlert}
          open={!!detailAlert}
          onClose={() => setDetailAlert(null)}
          onMarkRead={async (notif) => {
            try {
              await api.patch(`/notifications/${notif._id}/read`);
              markAcknowledgedInStorage(notif._id);
              setQueue((prev) => prev.filter((a) => a._id !== notif._id));
            } catch {
              // ignore
            }
            setDetailAlert(null);
          }}
        />
      )}
    </>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
