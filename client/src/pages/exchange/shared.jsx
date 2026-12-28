import { Droplets, Pill } from 'lucide-react';
import { Badge } from '../../components/ui';
import { URGENCY, fmtDate } from '../../utils/format';

export const TYPE_LABELS = { RARE_MEDICINE: 'Rare Medicine', EMERGENCY_MEDICINE: 'Emergency Medicine', CRITICAL_SHORTAGE: 'Critical Shortage', NEAR_EXPIRY_SHARING: 'Near-Expiry Sharing', BLOOD_AVAILABILITY: 'Blood Availability' };
export const TYPE_TONES = { RARE_MEDICINE: 'purple', EMERGENCY_MEDICINE: 'red', CRITICAL_SHORTAGE: 'amber', NEAR_EXPIRY_SHARING: 'teal', BLOOD_AVAILABILITY: 'red' };
export const MEDICINE_TYPES = ['RARE_MEDICINE', 'EMERGENCY_MEDICINE', 'CRITICAL_SHORTAGE', 'NEAR_EXPIRY_SHARING'];

export const STATUS = {
  PENDING: ['amber', 'Pending'], UNDER_REVIEW: ['blue', 'Under review'], APPROVED: ['green', 'Approved'], PARTIALLY_APPROVED: ['teal', 'Partially approved'],
  REJECTED: ['red', 'Rejected'], READY_FOR_TRANSFER: ['purple', 'Ready for transfer'], IN_TRANSIT: ['purple', 'In transit'], COMPLETED: ['green', 'Completed'], CANCELLED: ['gray', 'Cancelled'],
};
export const LISTING_STATUS = { ACTIVE: ['green', 'Active'], PAUSED: ['gray', 'Paused'], WITHDRAWN: ['gray', 'Withdrawn'], EXHAUSTED: ['amber', 'Fully committed'], UNAVAILABLE: ['red', 'Unavailable'] };

export const StatusBadge = ({ status }) => { const m = STATUS[status] || ['gray', status]; return <Badge tone={m[0]}>{m[1]}</Badge>; };
export const ListingStatusBadge = ({ status }) => { const m = LISTING_STATUS[status] || ['gray', status]; return <Badge tone={m[0]}>{m[1]}</Badge>; };
export const UrgencyBadge = ({ urgency }) => { const m = URGENCY[urgency] || URGENCY.routine; return <Badge tone={m[0]}>{m[1]}</Badge>; };
export const TypeBadge = ({ type }) => <Badge tone={TYPE_TONES[type] || 'gray'}>{TYPE_LABELS[type] || type}</Badge>;

export const resourceName = (x) => (x.kind === 'blood' ? `${x.blood?.bloodGroup} · ${x.blood?.component}` : `${x.medicine?.name}${x.medicine?.strength ? ' ' + x.medicine.strength : ''}`);
export const resourceSub = (x) => (x.kind === 'blood' ? 'Blood component' : [x.medicine?.dosageForm, x.medicine?.categoryName].filter(Boolean).join(' · '));
export const KindIcon = ({ kind, className = 'h-5 w-5' }) => (kind === 'blood' ? <Droplets className={className} /> : <Pill className={className} />);
export const unitLabel = (x, n) => (x.kind === 'blood' ? `unit${n === 1 ? '' : 's'}` : x.medicine?.unit ? `${x.medicine.unit}${n === 1 ? '' : 's'}` : 'unit(s)');
export const expiryClass = (d) => { if (!d) return 'text-ink-500'; const days = (new Date(d) - Date.now()) / 86400000; return days < 14 ? 'text-amber-700 font-semibold' : 'text-ink-700'; };
export const ExpiryText = ({ date, label = 'Expires' }) => (date ? <span className={expiryClass(date)}>{label} {fmtDate(date)}</span> : <span className="text-ink-400">-</span>);

export const BLOOD_NOTE = 'Blood group alone does not establish compatibility. Screening, cross-matching and issue are always done by the receiving hospital\'s blood bank under its own protocol. Do not enter patient names or identifiers anywhere in this feature.';
