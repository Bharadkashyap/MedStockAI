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
    <div className="mb-6 rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50/80 via-white to-brand-50/50 p-3.5 sm:p-5 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 sm:gap-4">
        <div className="flex items-start gap-3 sm:gap-3.5">
          <div className="flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-xl bg-teal-600 text-white shadow-md shadow-teal-600/20 shrink-0">
            <Building2 className="h-5 w-5 sm:h-6 sm:w-6" />
          </div>
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h2 className="text-lg sm:text-xl font-extrabold text-ink-900">{hosp.name}</h2>
              {hosp.code && (
                <span className="rounded-md border border-ink-200 bg-white px-2 py-0.5 font-mono text-xs font-bold text-ink-700 shadow-xs">
                  ID: {hosp.code}
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded-md bg-teal-100/70 border border-teal-200 px-2 py-0.5 text-xs font-bold text-teal-900">
                <User className="h-3 w-3 text-teal-700" />
                {roleLabel}
              </span>
              <Badge tone={hosp.status === 'approved' ? 'green' : 'amber'}>
                <ShieldCheck className="mr-1 h-3 w-3 inline" />
                {hosp.status === 'approved' ? 'Approved Hospital' : hosp.status}
              </Badge>
              {hosp.hasBloodBank && (
                <span className="inline-flex items-center gap-1 rounded-md bg-red-50 border border-red-200 px-2 py-0.5 text-xs font-semibold text-red-700">
                  <Droplets className="h-3 w-3" /> Blood Bank Active
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-y-1 gap-x-4 text-xs text-ink-600">
              {(hosp.city || hosp.state) && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-ink-400" />
                  {[hosp.city, hosp.state, hosp.pincode].filter(Boolean).join(', ')}
                </span>
              )}
              {hosp.type && (
                <span className="inline-flex items-center gap-1 font-medium text-ink-700">
                  {hosp.type}
                </span>
              )}
              {hosp.registrationNumber && (
                <span className="inline-flex items-center gap-1 font-mono text-ink-500">
                  Licence: {hosp.registrationNumber}
                </span>
              )}
              {hosp.phone && (
                <span className="inline-flex items-center gap-1">
                  <Phone className="h-3.5 w-3.5 text-ink-400" />
                  {hosp.phone}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1 text-[11px] font-semibold text-teal-800">
            <Lock className="h-3 w-3 text-teal-600" /> Hospital Partition Enforced
          </span>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => nav('/hospital')}
              className="btn btn-outline btn-sm text-xs"
            >
              Hospital Profile
            </button>
          ) : (
            <button
              type="button"
              onClick={() => nav('/profile')}
              className="btn btn-outline btn-sm text-xs"
            >
              My Profile &amp; Settings
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
