import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  CalendarClock,
  CheckCheck,
  PackageCheck,
  PackageX,
  HeartPulse,
  Droplets,
  Building2,
  ExternalLink,
  ShieldAlert,
  Info,
  Clock,
  Layers,
} from 'lucide-react';
import Modal from './Modal';
import { Badge } from './ui';
import { fmtDateTime } from '../utils/format';

const TYPE_CONFIG = {
  low_stock: { label: 'Low Stock Alert', icon: AlertTriangle, tone: 'amber' },
  out_of_stock: { label: 'Out of Stock Critical', icon: PackageX, tone: 'red' },
  near_expiry: { label: 'Near Expiry Alert', icon: CalendarClock, tone: 'amber' },
  expired: { label: 'Expired Stock Alert', icon: CalendarClock, tone: 'red' },
  po_received: { label: 'Purchase Order Received', icon: PackageCheck, tone: 'green' },
  system: { label: 'System Notice', icon: Bell, tone: 'blue' },
  blood_low: { label: 'Blood Shortage Warning', icon: Droplets, tone: 'red' },
  blood_near_expiry: { label: 'Blood Expiry Alert', icon: CalendarClock, tone: 'amber' },
  blood_expired: { label: 'Blood Expired', icon: CalendarClock, tone: 'red' },
  request: { label: 'Inter-Hospital Request', icon: Building2, tone: 'purple' },
  disposal: { label: 'Disposal Approval Required', icon: AlertTriangle, tone: 'amber' },
  task: { label: 'Task Assignment', icon: Layers, tone: 'teal' },
  approval: { label: 'Authorization Approval', icon: ShieldAlert, tone: 'blue' },
  exchange: { label: 'Emergency Resource Exchange', icon: HeartPulse, tone: 'red' },
};

const SEVERITY_TONES = {
  critical: 'red',
  warning: 'amber',
  info: 'blue',
};

export default function NotificationDetailModal({
  notification,
  open,
  onClose,
  onMarkRead,
}) {
  const navigate = useNavigate();
  if (!notification) return null;

  const cfg = TYPE_CONFIG[notification.type] || {
    label: notification.type ? notification.type.replace(/_/g, ' ') : 'Notification',
    icon: Bell,
    tone: 'blue',
  };
  const Icon = cfg.icon;
  const severity = notification.severity || 'info';

  const handleAction = () => {
    if (notification.link) {
      if (onClose) onClose();
      navigate(notification.link);
    }
  };

  const getActionLabel = () => {
    const link = notification.link || '';
    if (link.startsWith('/requests')) return 'View Transfer Request';
    if (link.startsWith('/exchange')) return 'View Resource Exchange';
    if (link.startsWith('/medicines')) return 'View Medicine Inventory';
    if (link.startsWith('/blood')) return 'View Blood Bank';
    if (link.startsWith('/approvals')) return 'View Pending Approvals';
    return 'Go to Linked Page';
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="md"
      title="Notification Details"
      subtitle={`Reference ID: ${notification._id}`}
      footer={
        <div className="flex w-full flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
          <div>
            {!notification.isRead && onMarkRead && (
              <button
                type="button"
                className="btn btn-outline btn-sm gap-1.5 border-emerald-600 text-emerald-700 hover:bg-emerald-50 w-full sm:w-auto"
                onClick={() => onMarkRead(notification)}
              >
                <CheckCheck className="h-4 w-4 text-emerald-600" />
                Mark as Read
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button type="button" className="btn btn-outline btn-sm flex-1 sm:flex-none" onClick={onClose}>
              Close
            </button>
            {notification.link && (
              <button
                type="button"
                className="btn btn-primary btn-sm gap-1.5 flex-1 sm:flex-none"
                onClick={handleAction}
              >
                <ExternalLink className="h-4 w-4" />
                {getActionLabel()}
              </button>
            )}
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* Severity Banner */}
        <div
          className={`flex items-center justify-between rounded-xl border p-4 ${
            severity === 'critical'
              ? 'border-red-200 bg-red-50 text-red-900'
              : severity === 'warning'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-blue-200 bg-blue-50 text-blue-900'
          }`}
        >
          <div className="flex items-center gap-3">
            <div
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                severity === 'critical'
                  ? 'bg-red-600 text-white'
                  : severity === 'warning'
                  ? 'bg-amber-600 text-white'
                  : 'bg-brand-600 text-white'
              }`}
            >
              <Icon className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-extrabold capitalize">{cfg.label}</p>
              <p className="text-xs opacity-90">Priority: {severity.toUpperCase()}</p>
            </div>
          </div>
          <Badge tone={SEVERITY_TONES[severity] || 'gray'}>
            {severity.toUpperCase()}
          </Badge>
        </div>

        {/* Title and Message */}
        <div className="rounded-xl border border-ink-100 bg-white p-4 shadow-sm">
          <h4 className="text-base font-bold text-ink-950">{notification.title}</h4>
          <p className="mt-2 text-sm leading-relaxed text-ink-700 whitespace-pre-wrap">
            {notification.message}
          </p>
        </div>

        {/* Metadata Details Grid */}
        <div className="grid grid-cols-1 gap-3 rounded-xl border border-ink-100 bg-ink-50/60 p-4 text-xs sm:grid-cols-2">
          <div>
            <span className="font-semibold text-ink-500">Date & Time:</span>
            <p className="mt-0.5 font-medium text-ink-800 flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-ink-400" />
              {fmtDateTime(notification.createdAt)}
            </p>
          </div>

          <div>
            <span className="font-semibold text-ink-500">Status:</span>
            <p className="mt-0.5">
              <Badge tone={notification.isRead ? 'gray' : 'green'}>
                {notification.isRead ? 'Read' : 'Unread'}
              </Badge>
            </p>
          </div>

          {notification.hospital && (
            <div className="sm:col-span-2">
              <span className="font-semibold text-ink-500">Hospital:</span>
              <p className="mt-0.5 font-medium text-ink-800 flex items-center gap-1.5">
                <Building2 className="h-3.5 w-3.5 text-brand-600" />
                {typeof notification.hospital === 'object'
                  ? `${notification.hospital.name} (${notification.hospital.code || 'CODE'})${
                      notification.hospital.city ? ` · ${notification.hospital.city}` : ''
                    }`
                  : notification.hospital}
              </p>
            </div>
          )}

          {notification.medicine && (
            <div className="sm:col-span-2 rounded-lg border border-teal-200 bg-teal-50/50 p-2.5">
              <span className="font-semibold text-teal-800">Linked Medicine:</span>
              <p className="mt-0.5 font-bold text-ink-900">
                {notification.medicine.name}{' '}
                {notification.medicine.strength && (
                  <span className="font-normal text-ink-600">
                    ({notification.medicine.strength})
                  </span>
                )}
              </p>
              {notification.medicine.genericName && (
                <p className="text-[11px] text-ink-500">
                  Generic: {notification.medicine.genericName}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
