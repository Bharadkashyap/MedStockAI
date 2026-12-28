import { useNavigate } from 'react-router-dom';
import { Building2, Droplets, Lock, MapPin, Phone, ShieldCheck, User } from 'lucide-react';
import { Badge } from './ui';
import { ROLE_LABELS } from '../utils/format';

export default function HospitalIdentityBanner({ hospital, user }) {
  const nav = useNavigate();
  const hosp = hospital || user?.hospital || {};
  if (!hosp.name) return null;

  const roleLabel = ROLE_LABELS[user?.role] || user?.role || 'Staff';
  const isAdmin = user?.role === 'hospital_admin';

  return (
    <div className="card relative mb-5 overflow-hidden bg-grad-fusion-soft border-lavender-200/80 p-4">
      <span className="pointer-events-none absolute inset-y-0 left-0 w-1 accent-strip-fusion" aria-hidden="true" />
      <div className="flex flex-wrap items-center justify-between gap-3 sm:gap-4 pl-1.5">
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-brand-600 ring-1 ring-inset ring-lavender-200 shadow-sm shrink-0">
            <Building2 className="h-5 w-5" />
          </div>
          <div className="space-y-1 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold tracking-tight text-ink-900">{hosp.name}</h2>
              {hosp.code && (
                <span className="rounded-md border border-lavender-200 bg-white/90 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-ink-700">
                  {hosp.code}
                </span>
              )}
              <Badge tone={hosp.status === 'approved' ? 'green' : 'amber'}>
                <ShieldCheck className="h-3 w-3" />
                {hosp.status === 'approved' ? 'Approved' : hosp.status}
              </Badge>
              <Badge tone="purple">
                <User className="h-3 w-3" />
                {roleLabel}
              </Badge>
              {hosp.hasBloodBank && (
                <Badge tone="pink">
                  <Droplets className="h-3 w-3" /> Blood Bank
                </Badge>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-ink-500">
              {(hosp.city || hosp.state) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-brand-400" />
                  {[hosp.city, hosp.state, hosp.pincode].filter(Boolean).join(', ')}
                </span>
              )}
              {hosp.type && <span className="font-medium text-ink-700">{hosp.type}</span>}
              {hosp.registrationNumber && (
                <span className="font-mono text-ink-500">Licence: {hosp.registrationNumber}</span>
              )}
              {hosp.phone && (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="h-3.5 w-3.5 text-brand-400" />
                  {hosp.phone}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-white/85 px-2.5 py-1 text-[11px] font-medium text-ink-600 ring-1 ring-inset ring-ice-200">
            <Lock className="h-3 w-3 text-info-500" /> Tenant isolated
          </span>
          {isAdmin ? (
            <button type="button" onClick={() => nav('/hospital')} className="btn btn-outline btn-sm bg-white">
              Hospital Profile
            </button>
          ) : (
            <button type="button" onClick={() => nav('/profile')} className="btn btn-outline btn-sm bg-white">
              My Profile
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
