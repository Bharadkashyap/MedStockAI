import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Mail,
  Pencil,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  UserCheck,
  X,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { Badge, Input, Note, PageHeader, SearchableSelect, Spinner, Textarea } from '../../components/ui';
import OrbitOtpVerification from '../../components/OrbitOtpVerification';
import TwoFactorSecurityCard from '../../components/TwoFactorSecurityCard';
import { fmtDate, fmtDateTime, ROLE_LABELS, ROLE_TONES, toInputDate } from '../../utils/format';
import {
  handleNumericKeyDown,
  sanitizeDigits,
  validateDate,
  validateMobile,
  validatePersonName,
} from '../../utils/validation';

const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];
const EMP_STATUS_TONE = { Active: 'green', 'On Leave': 'amber', Inactive: 'red' };

const DEFAULT_PREFS = {
  medicineAlerts: true,
  bloodAlerts: true,
  exchangeAlerts: true,
  procurementAlerts: true,
  securityAlerts: true,
  discrepancyAlerts: true,
  reports: true,
};

function ReadField({ label, value, mono = false, badge = null }) {
  return (
    <div className="rounded-lg border border-ink-100 bg-ink-50/55 px-3.5 py-2.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-ink-400">{label}</dt>
      <dd className={`mt-1 text-sm font-medium text-ink-900 break-words ${mono ? 'font-mono text-[13px]' : ''}`}>
        {badge || value || <span className="font-normal text-ink-400">Not provided</span>}
      </dd>
    </div>
  );
}

const buildPersonalForm = (u) => ({
  name: u?.name || '',
  gender: u?.gender || '',
  dateOfBirth: u?.dateOfBirth ? toInputDate(u.dateOfBirth) : '',
  phone: u?.phone || '',
  address: u?.address || '',
});

export default function Profile() {
  const { user, setUser, settings, loadSettings, isAdmin, isSuper } = useAuth();

  const [editingPersonal, setEditingPersonal] = useState(false);
  const [p, setP] = useState(() => buildPersonalForm(user));
  const [pErrors, setPErrors] = useState({});
  const [prefs, setPrefs] = useState(() => ({ ...DEFAULT_PREFS, ...(user.emailPreferences || {}) }));

  const [pw, setPw] = useState({ newPassword: '', confirm: '' });
  const [pwErr, setPwErr] = useState({});
  const [pwStage, setPwStage] = useState('idle'); // 'idle' | 'otp_sent' | 'verified'
  const [pwOtp, setPwOtp] = useState('');
  const [pwMaskedEmail, setPwMaskedEmail] = useState('');
  const [pwTimeLeft, setPwTimeLeft] = useState(300);
  const [pwCooldown, setPwCooldown] = useState(60);
  const [changeTicket, setChangeTicket] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);

  const [s, setS] = useState(
    settings
      ? {
          ...settings,
          addressLine1: settings.addressLine1 || settings.address || '',
          addressLine2: settings.addressLine2 || '',
        }
      : settings
  );
  const [busy, setBusy] = useState('');

  // Keep form synced when AuthContext user refreshes
  useEffect(() => {
    if (!editingPersonal) {
      setP(buildPersonalForm(user));
    }
    setPrefs({ ...DEFAULT_PREFS, ...(user.emailPreferences || {}) });
  }, [user, editingPersonal]);

  useEffect(() => {
    if (settings) {
      setS({
        ...settings,
        addressLine1: settings.addressLine1 || settings.address || '',
        addressLine2: settings.addressLine2 || '',
      });
    }
  }, [settings]);

  // Password OTP countdown timers
  useEffect(() => {
    if (pwStage !== 'otp_sent') return;
    const interval = setInterval(() => {
      setPwTimeLeft((t) => (t > 0 ? t - 1 : 0));
      setPwCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [pwStage]);

  // Email logs state (Hospital Admin only)
  const [emailLogs, setEmailLogs] = useState([]);
  const [loadingLogs, setLoadingLogs] = useState(false);
  const [testEmailAddress, setTestEmailAddress] = useState(user.email || '');

  const fetchEmailLogs = async () => {
    if (!isAdmin) return;
    setLoadingLogs(true);
    try {
      const { data } = await api.get('/settings/email-logs?limit=25');
      setEmailLogs(data.data.logs || []);
    } catch {
      // ignore
    } finally {
      setLoadingLogs(false);
    }
  };

  useEffect(() => {
    if (isAdmin) fetchEmailLogs();
  }, [isAdmin]);

  const validatePersonal = (form = p) => {
    const er = {};
    const nameErr = validatePersonName(form.name, 'Full name', { required: true, max: 50 });
    if (nameErr) er.name = nameErr;

    const phoneErr = validateMobile(form.phone, 'Mobile number', { required: !isSuper });
    if (phoneErr) er.phone = phoneErr;

    if (form.gender && !GENDERS.includes(form.gender)) {
      er.gender = 'Please choose a valid option';
    }

    if (form.dateOfBirth) {
      const dobErr = validateDate(form.dateOfBirth, 'Date of birth', {
        required: false,
        notInFuture: true,
      });
      if (dobErr) er.dateOfBirth = dobErr;
    }

    if (form.address && form.address.trim().length > 300) {
      er.address = 'Address cannot exceed 300 characters';
    }
    return er;
  };

  const setPField = (key, val) => {
    const next = { ...p, [key]: val };
    setP(next);
    if (pErrors[key]) {
      setPErrors((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
    }
  };

  const savePersonal = async (e) => {
    e.preventDefault();
    const er = validatePersonal(p);
    setPErrors(er);
    if (Object.keys(er).length) {
      toast.error('Please fix the highlighted fields');
      return;
    }
    setBusy('profile');
    try {
      // Send ONLY permitted personal fields (professional & account fields are strictly immutable here)
      const r = await api.put('/auth/profile', {
        name: p.name.trim(),
        gender: p.gender || '',
        dateOfBirth: p.dateOfBirth || '',
        phone: p.phone.trim(),
        address: p.address.trim(),
      });
      setUser(r.data.data);
      setEditingPersonal(false);
      setPErrors({});
      toast.success('Personal information updated');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const cancelPersonalEdit = () => {
    setP(buildPersonalForm(user));
    setPErrors({});
    setEditingPersonal(false);
  };

  const savePrefs = async (e) => {
    e.preventDefault();
    setBusy('prefs');
    try {
      const r = await api.put('/auth/profile', {
        name: user.name,
        emailPreferences: prefs,
      });
      setUser(r.data.data);
      toast.success('Email notification preferences saved');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  // Password Change Workflow (OTP Verified)
  const requestPwOtp = async () => {
    setBusy('pw_otp');
    try {
      const { data } = await api.post('/auth/password-change/request-otp');
      setPwMaskedEmail(data.data.maskedEmail || user.email);
      setPwTimeLeft(data.data.expiresIn || 300);
      setPwCooldown(data.data.resendCooldown || 60);
      setPwStage('otp_sent');
      setPwOtp('');
      toast.success(data.message || 'Verification code sent to your registered email');
      if (isAdmin) fetchEmailLogs();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const verifyPwOtp = async (codeOrEvent) => {
    let code = pwOtp;
    if (typeof codeOrEvent === 'string') code = codeOrEvent;
    else if (codeOrEvent?.preventDefault) codeOrEvent.preventDefault();
    const cleanCode = (code || '').trim();
    if (!cleanCode || (cleanCode.length !== 4 && cleanCode.length !== 6)) {
      toast.error('Enter the complete verification code');
      throw new Error('Enter the complete verification code');
    }
    setBusy('pw_verify');
    try {
      const { data } = await api.post('/auth/password-change/verify-otp', { otp: cleanCode });
      return {
        ticket: data.data.changeTicket,
        commit: () => {
          setChangeTicket(data.data.changeTicket);
          setPwStage('verified');
          toast.success('Identity verified! Please set your new password.');
        },
      };
    } catch (err) {
      toast.error(errMsg(err));
      throw err;
    } finally {
      setBusy('');
    }
  };

  const confirmNewPw = async (e) => {
    e.preventDefault();
    const er = {};
    if (!pw.newPassword || pw.newPassword.length < 6) er.newPassword = 'Password must be at least 6 characters';
    if (pw.newPassword !== pw.confirm) er.confirm = 'Passwords do not match';
    setPwErr(er);
    if (Object.keys(er).length) return;

    setBusy('pw_save');
    try {
      const { data } = await api.put('/auth/password-change', {
        changeTicket,
        newPassword: pw.newPassword,
      });
      toast.success(data.message || 'Password updated successfully');
      setPw({ newPassword: '', confirm: '' });
      setPwStage('idle');
      setChangeTicket('');
      setPwOtp('');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const saveSettings = async (e) => {
    e.preventDefault();
    if (!s.pharmacyName?.trim()) return toast.error('Pharmacy name is required');
    if (!s.addressLine1?.trim()) return toast.error('Address Line 1 is required');
    if (Number(s.criticalExpiryDays) > Number(s.nearExpiryDays)) {
      return toast.error('Critical window cannot be longer than the near-expiry window');
    }
    setBusy('settings');
    try {
      const fullAddress = [s.addressLine1?.trim(), s.addressLine2?.trim()].filter(Boolean).join(', ');
      await api.put('/settings', {
        ...s,
        pharmacyName: s.pharmacyName.trim(),
        addressLine1: s.addressLine1.trim(),
        addressLine2: s.addressLine2 ? s.addressLine2.trim() : '',
        address: fullAddress,
        nearExpiryDays: Number(s.nearExpiryDays),
        criticalExpiryDays: Number(s.criticalExpiryDays),
        defaultLeadTimeDays: Number(s.defaultLeadTimeDays),
        safetyStockDays: Number(s.safetyStockDays),
        forecastHorizonDays: Number(s.forecastHorizonDays),
      });
      await loadSettings();
      toast.success('Settings and email notification rules saved');
    } catch (er) {
      toast.error(errMsg(er));
    } finally {
      setBusy('');
    }
  };

  const handleTestEmail = async () => {
    setBusy('test_email');
    try {
      const { data } = await api.post('/settings/test-email', { email: testEmailAddress });
      toast.success(data.message || 'Test email dispatched');
      fetchEmailLogs();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const handleTriggerReport = async (frequency) => {
    setBusy(`report_${frequency}`);
    try {
      const { data } = await api.post('/reports/send-summary', { frequency });
      toast.success(data.message || 'Report generated and emailed with PDF attachment');
      fetchEmailLogs();
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const num = (k) => (e) => setS({ ...s, [k]: e.target.value });

  const emailConf = s?.emailNotifications || {
    enabled: true,
    medicineAlerts: true,
    bloodAlerts: true,
    exchangeAlerts: true,
    procurementAlerts: true,
    securityAlerts: true,
    discrepancyAlerts: true,
    automatedReports: { enabled: true, frequency: 'daily' },
  };

  const updateEmailConf = (key, val) => {
    setS({
      ...s,
      emailNotifications: {
        ...emailConf,
        [key]: val,
      },
    });
  };

  const optionalIncomplete = !isSuper && !user.gender && !user.dateOfBirth && !user.address;
  const employmentStatus = user.employmentStatus || 'Active';

  return (
    <>
      <PageHeader
        title="Profile & Settings"
        subtitle="Manage your personal information, review professional and account details, and configure security preferences."
      />

      {/* Clean Text-Only Profile Summary Header (no profile photo / avatar upload) */}
      <div className="card relative mb-5 overflow-hidden bg-grad-fusion-soft border-lavender-200/80 p-5">
        <span className="pointer-events-none absolute inset-y-0 left-0 w-1 accent-strip-fusion" aria-hidden="true" />
        <div className="flex flex-wrap items-center justify-between gap-3 pl-1.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-xl font-bold tracking-tight text-ink-900">{user.name}</h2>
              {user.employeeId && (
                <span className="rounded-md border border-lavender-200 bg-white/90 px-2 py-0.5 font-mono text-xs font-semibold text-brand-800">
                  {user.employeeId}
                </span>
              )}
              <Badge tone={ROLE_TONES[user.role] || 'purple'}>{ROLE_LABELS[user.role] || user.role}</Badge>
              {!isSuper && (
                <Badge tone={EMP_STATUS_TONE[employmentStatus] || 'gray'}>{employmentStatus}</Badge>
              )}
            </div>
            <p className="mt-1 text-[13px] text-ink-600">
              {[user.designation, user.department, user.hospital?.name].filter(Boolean).join(' · ') || user.email}
            </p>
          </div>
          {!editingPersonal && (
            <button
              type="button"
              className="btn btn-outline bg-white"
              onClick={() => {
                setP(buildPersonalForm(user));
                setPErrors({});
                setEditingPersonal(true);
              }}
            >
              <Pencil className="h-4 w-4 text-brand-600" /> Edit Personal Info
            </button>
          )}
        </div>
      </div>

      {optionalIncomplete && !editingPersonal && (
        <div className="mb-5">
          <Note tone="blue">
            Optional personal details (gender, date of birth, and address) have not been added yet. You can complete them anytime — none are required to continue using MedStock AI.
          </Note>
        </div>
      )}

      <div className="grid gap-5 xl:grid-cols-2">
        {/* 1. PERSONAL INFORMATION */}
        <form onSubmit={savePersonal} noValidate className="card overflow-hidden xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-100 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-lavender-50 text-brand-600 ring-1 ring-inset ring-lavender-200">
                <UserCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-[15px] font-bold text-ink-900">Personal Information</h3>
                <p className="text-xs text-ink-500">Contact and optional personal details you may update directly</p>
              </div>
            </div>
            {!editingPersonal ? (
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setP(buildPersonalForm(user));
                  setPErrors({});
                  setEditingPersonal(true);
                }}
              >
                <Pencil className="h-3.5 w-3.5" /> Edit
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={cancelPersonalEdit}
                  disabled={busy === 'profile'}
                >
                  <X className="h-3.5 w-3.5" /> Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy === 'profile'}>
                  {busy === 'profile' ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Save className="h-3.5 w-3.5" />}
                  Save Changes
                </button>
              </div>
            )}
          </div>

          <div className="p-5">
            {!editingPersonal ? (
              <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <ReadField label="Full Name" value={user.name} />
                <ReadField label="Gender" value={user.gender} />
                <ReadField
                  label="Date of Birth"
                  value={user.dateOfBirth ? fmtDate(user.dateOfBirth) : ''}
                />
                <ReadField label="Mobile Number" value={user.phone} />
                <ReadField label="Email Address" value={user.email} />
                <ReadField label="Address" value={user.address} />
              </dl>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Input
                  label="Full Name *"
                  value={p.name}
                  error={pErrors.name}
                  onChange={(e) => setPField('name', e.target.value)}
                  maxLength={50}
                  placeholder="Letters, spaces, hyphens, and dots"
                />
                <SearchableSelect
                  label="Gender (Optional)"
                  value={p.gender}
                  allowClear
                  error={pErrors.gender}
                  options={GENDERS}
                  placeholder="Select gender"
                  onChange={(val) => setPField('gender', val)}
                />
                <Input
                  label="Date of Birth (Optional)"
                  type="date"
                  max={toInputDate(new Date())}
                  value={p.dateOfBirth}
                  error={pErrors.dateOfBirth}
                  onChange={(e) => setPField('dateOfBirth', e.target.value)}
                />
                <Input
                  label={isSuper ? 'Mobile Number (Optional)' : 'Mobile Number (10 digits) *'}
                  value={p.phone}
                  error={pErrors.phone}
                  onKeyDown={handleNumericKeyDown}
                  onChange={(e) => setPField('phone', sanitizeDigits(e.target.value).slice(0, 10))}
                  maxLength={10}
                  placeholder="e.g. 9876543210"
                />
                <Input
                  label="Email Address *"
                  value={user.email}
                  disabled
                  hint="Your login identifier cannot be changed here."
                />
                <div className="sm:col-span-2 lg:col-span-3">
                  <Textarea
                    label="Address (Optional)"
                    value={p.address}
                    error={pErrors.address}
                    onChange={(e) => setPField('address', e.target.value)}
                    maxLength={300}
                    placeholder="Residential address (max 300 characters)"
                  />
                  <p className="mt-1 text-right text-[11px] text-ink-400 tabular-nums">
                    {p.address.length} / 300
                  </p>
                </div>
              </div>
            )}
          </div>
        </form>

        {/* 2. PROFESSIONAL INFORMATION (Read-only for staff; Hospital Admin manages staff in Staff Management) */}
        {!isSuper && (
          <div className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-ice-50 text-info-600 ring-1 ring-inset ring-ice-200">
                  <Briefcase className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-[15px] font-bold text-ink-900">Professional Information</h3>
                  <p className="text-xs text-ink-500">Managed by your Hospital Administrator</p>
                </div>
              </div>
              <Badge tone="teal">
                <Lock className="h-3 w-3" /> Read-only
              </Badge>
            </div>
            <div className="space-y-4 p-5">
              <dl className="grid gap-3 sm:grid-cols-2">
                <ReadField label="Employee ID" value={user.employeeId} mono />
                <ReadField label="Department" value={user.department} />
                <ReadField label="Designation / Job Title" value={user.designation} />
                <ReadField
                  label="Joining Date"
                  value={user.joiningDate ? fmtDate(user.joiningDate) : ''}
                />
                <div className="sm:col-span-2">
                  <ReadField
                    label="Employment Status"
                    badge={
                      <Badge tone={EMP_STATUS_TONE[employmentStatus] || 'gray'}>
                        {employmentStatus}
                      </Badge>
                    }
                  />
                </div>
              </dl>
              {isAdmin ? (
                <p className="text-xs text-ink-500">
                  To manage staff roles, Employee IDs, departments, or employment status, go to{' '}
                  <Link to="/staff" className="font-semibold text-brand-600 hover:underline">
                    Staff Management
                  </Link>
                  .
                </p>
              ) : (
                <p className="text-xs text-ink-500">
                  Contact your Hospital Administrator if your Employee ID, department, designation, or employment status needs to be updated.
                </p>
              )}
            </div>
          </div>
        )}

        {/* 3. ACCOUNT INFORMATION (System-managed, read-only) */}
        <div className={`card overflow-hidden ${isSuper ? 'xl:col-span-2' : ''}`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ink-100 px-5 py-3.5">
            <div className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blossom-50 text-blossom-600 ring-1 ring-inset ring-blossom-200">
                <ShieldCheck className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-[15px] font-bold text-ink-900">Account Information</h3>
                <p className="text-xs text-ink-500">System-managed credentials and audit timestamps</p>
              </div>
            </div>
            <Badge tone="purple">System managed</Badge>
          </div>
          <div className="p-5">
            <dl className="grid gap-3 sm:grid-cols-2">
              <ReadField label="Username" value={user.username || user.email} />
              <ReadField
                label="Assigned Role"
                badge={<Badge tone={ROLE_TONES[user.role] || 'purple'}>{ROLE_LABELS[user.role] || user.role}</Badge>}
              />
              <ReadField
                label="Account Status"
                badge={
                  <Badge tone={user.isActive !== false ? 'green' : 'red'}>
                    {user.isActive !== false ? 'Active' : 'Disabled'}
                  </Badge>
                }
              />
              <ReadField
                label="Account Created Date"
                value={user.createdAt ? fmtDateTime(user.createdAt) : ''}
              />
              <div className="sm:col-span-2">
                <ReadField
                  label="Last Login"
                  value={user.lastLoginAt ? fmtDateTime(user.lastLoginAt) : 'Current session'}
                />
              </div>
            </dl>
          </div>
        </div>

        {/* Email Notification Preferences */}
        <form onSubmit={savePrefs} className="card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[15px] font-bold text-ink-900">Email Notification Preferences</h3>
            <Badge tone={isAdmin ? 'purple' : 'teal'}>{isAdmin ? 'Admin' : 'Staff'}</Badge>
          </div>
          <p className="text-xs text-ink-500">Choose which operational email notifications you receive:</p>
          <div className="grid gap-2.5 rounded-xl border border-ink-100 bg-ink-50/55 p-4 text-xs text-ink-700">
            {[
              ['medicineAlerts', 'Medicine Expiry & Low Stock Alerts'],
              ['bloodAlerts', 'Blood Bank Shortage & Expiry Alerts'],
              ['exchangeAlerts', 'Emergency Resource Exchange Updates'],
              ['procurementAlerts', 'Procurement & Purchase Order Updates'],
              ['reports', 'Daily/Weekly Inventory Summaries (PDF)'],
            ].map(([key, label]) => (
              <label key={key} className="flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  checked={!!prefs[key]}
                  onChange={(e) => setPrefs({ ...prefs, [key]: e.target.checked })}
                  className="h-4 w-4 rounded border-ink-300 accent-brand-600"
                />
                {label}
              </label>
            ))}
            <label className="flex items-center gap-2 text-ink-400">
              <input type="checkbox" checked={true} disabled className="h-4 w-4 rounded border-ink-300" />
              Account Security Alerts (Mandatory)
            </label>
          </div>
          <button className="btn btn-primary btn-sm" disabled={busy === 'prefs'}>
            {busy === 'prefs' && <Spinner className="h-3.5 w-3.5 text-white" />}
            Save preferences
          </button>
        </form>

        {/* Secure OTP-Verified Password Change Card */}
        <div className="card space-y-5 p-5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-ice-50 text-info-600 ring-1 ring-inset ring-ice-200">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-[15px] font-bold text-ink-900">Secure Password Change</h3>
              <p className="text-xs text-ink-500">Two-factor email authorization required</p>
            </div>
          </div>

          {pwStage === 'idle' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-ink-100 bg-ink-50/60 p-4 text-xs text-ink-600 leading-relaxed">
                <p className="font-semibold text-ink-800 mb-1">Mandatory 2FA Identity Verification</p>
                To protect hospital patient data and system access, you must verify a single-use authorization code sent to your registered email address before setting a new password.
              </div>
              <button
                type="button"
                onClick={requestPwOtp}
                disabled={busy === 'pw_otp'}
                className="btn btn-primary w-full inline-flex items-center justify-center gap-2"
              >
                {busy === 'pw_otp' ? <Spinner className="h-4 w-4 text-white" /> : <Send className="h-4 w-4" />}
                Send Verification OTP to Email
              </button>
            </div>
          )}

          {pwStage === 'otp_sent' && (
            <div className="space-y-4">
              <Note tone="teal">
                <p className="font-bold mb-0.5">Authorization Code Dispatched</p>
                A verification code was emailed to <strong>{pwMaskedEmail}</strong>.
              </Note>
              <OrbitOtpVerification
                onVerify={verifyPwOtp}
                onResend={requestPwOtp}
                timeLeft={pwTimeLeft}
                resendCooldown={pwCooldown}
                maskedEmail={pwMaskedEmail}
                isBusy={busy === 'pw_verify' || busy === 'pw_otp'}
                successTitle="OTP Verified Successfully!"
                successSubtitle="Identity Confirmed • Password Form Unlocked"
                onCancel={() => {
                  setPwStage('idle');
                  setPwOtp('');
                }}
              />
            </div>
          )}

          {pwStage === 'verified' && (
            <form onSubmit={confirmNewPw} className="space-y-4" noValidate>
              <Note tone="teal">
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  Identity verified. Enter and confirm your new account password below.
                </span>
              </Note>

              <div>
                <label className="label">New Password</label>
                <div className="relative">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    placeholder="At least 6 characters"
                    value={pw.newPassword}
                    onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
                    className={`input pr-10 ${pwErr.newPassword ? 'input-error' : ''}`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw(!showNewPw)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700"
                    aria-label={showNewPw ? 'Hide password' : 'Show password'}
                  >
                    {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {pwErr.newPassword && <p className="mt-1 text-xs font-medium text-danger-600">{pwErr.newPassword}</p>}
              </div>

              <Input
                label="Confirm New Password"
                type={showNewPw ? 'text' : 'password'}
                placeholder="Repeat new password"
                value={pw.confirm}
                error={pwErr.confirm}
                onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
              />

              <button
                type="submit"
                disabled={busy === 'pw_save'}
                className="btn btn-primary w-full"
              >
                {busy === 'pw_save' ? <Spinner className="h-4 w-4 text-white" /> : <Lock className="h-4 w-4" />}
                Save New Password &amp; Secure Account
              </button>
            </form>
          )}
        </div>

        {/* Security: Optional Google Authenticator Two-Factor Authentication */}
        <TwoFactorSecurityCard user={user} setUser={setUser} />

        {/* Hospital Admin: Pharmacy & Email Notification Settings */}
        {isAdmin && s && (
          <form onSubmit={saveSettings} className="card space-y-6 p-6 xl:col-span-2">
            <div>
              <h3 className="font-bold text-ink-900">Pharmacy &amp; Alert Configuration</h3>
              <p className="text-sm text-ink-500">
                Hospital operational thresholds and automated email notification rules.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Pharmacy name *" value={s.pharmacyName || ''} onChange={(e) => setS({ ...s, pharmacyName: e.target.value })} maxLength={100} />
              <Input label="GSTIN" value={s.gstin || ''} onChange={(e) => setS({ ...s, gstin: e.target.value })} maxLength={20} />
              <Input label="Phone" value={s.phone || ''} onKeyDown={handleNumericKeyDown} onChange={(e) => setS({ ...s, phone: sanitizeDigits(e.target.value).slice(0, 10) })} maxLength={10} />
              <Input label="Address Line 1 *" placeholder="House/Building No., Street Name" value={s.addressLine1 || ''} onChange={(e) => setS({ ...s, addressLine1: e.target.value })} maxLength={150} />
              <Input className="sm:col-span-2" label="Address Line 2 (Optional)" placeholder="Area, Landmark, Suite" value={s.addressLine2 || ''} onChange={(e) => setS({ ...s, addressLine2: e.target.value })} maxLength={150} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Input label="Near-expiry alert (days)" type="number" min="1" value={s.nearExpiryDays} onChange={num('nearExpiryDays')} />
              <Input label="Critical expiry (days)" type="number" min="1" value={s.criticalExpiryDays} onChange={num('criticalExpiryDays')} />
              <Input label="Default lead time (days)" type="number" min="0" value={s.defaultLeadTimeDays} onChange={num('defaultLeadTimeDays')} />
              <Input label="Reorder buffer (days)" type="number" min="0" value={s.safetyStockDays} onChange={num('safetyStockDays')} />
              <Input label="Forecast horizon (days)" type="number" min="7" max="90" value={s.forecastHorizonDays} onChange={num('forecastHorizonDays')} />
            </div>

            <div className="rounded-xl border border-ice-200 bg-ice-50/55 p-5">
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-info-600" />
                <h4 className="font-bold text-ink-900">Hospital Email System &amp; Automated Reports</h4>
              </div>
              <p className="mt-1 text-xs text-ink-600">
                Configure automated operational email triggers and scheduled inventory summaries with PDF attachments.
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs text-ink-700">
                {[
                  ['medicineAlerts', 'Medicine Alerts:', 'Expiry & Low Stock'],
                  ['bloodAlerts', 'Blood Alerts:', 'Inventory & Expiry'],
                  ['exchangeAlerts', 'Resource Exchange:', 'Transfer Requests'],
                  ['procurementAlerts', 'Procurement:', 'Supplier POs & Receipt'],
                  ['discrepancyAlerts', 'Stock Audits:', 'Count Discrepancies'],
                ].map(([key, strong, desc]) => (
                  <label key={key} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={emailConf[key] !== false}
                      onChange={(e) => updateEmailConf(key, e.target.checked)}
                      className="h-4 w-4 rounded border-ink-300 accent-brand-600"
                    />
                    <span><strong>{strong}</strong> {desc}</span>
                  </label>
                ))}
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.automatedReports?.enabled !== false}
                    onChange={(e) =>
                      updateEmailConf('automatedReports', {
                        ...emailConf.automatedReports,
                        enabled: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-ink-300 accent-brand-600"
                  />
                  <span><strong>Automated Reports:</strong> PDF Summaries</span>
                </label>
              </div>

              {emailConf.automatedReports?.enabled !== false && (
                <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-ice-200/80 pt-4">
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-semibold text-ink-700">Report Frequency:</span>
                    <select
                      value={emailConf.automatedReports?.frequency || 'daily'}
                      onChange={(e) =>
                        updateEmailConf('automatedReports', {
                          ...emailConf.automatedReports,
                          frequency: e.target.value,
                        })
                      }
                      className="rounded-lg border border-ink-200 bg-white px-2.5 py-1 text-xs"
                    >
                      <option value="daily">Daily Summary</option>
                      <option value="weekly">Weekly Summary</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerReport(emailConf.automatedReports?.frequency || 'daily')}
                    disabled={busy.startsWith('report_')}
                    className="btn btn-outline btn-sm"
                  >
                    <FileText className="h-3.5 w-3.5 text-info-600" />
                    {busy.startsWith('report_') ? 'Generating PDF…' : 'Send Summary Report Now (PDF)'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-ink-200 bg-ink-50 p-4">
              <div className="space-y-0.5">
                <p className="text-xs font-bold text-ink-800">Test SMTP Delivery</p>
                <p className="text-xs text-ink-500">Send an immediate test message through your configured transport.</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="email"
                  value={testEmailAddress}
                  onChange={(e) => setTestEmailAddress(e.target.value)}
                  placeholder="recipient@example.com"
                  className="input py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={handleTestEmail}
                  disabled={busy === 'test_email'}
                  className="btn btn-outline btn-sm"
                >
                  <Send className="h-3 w-3" />
                  {busy === 'test_email' ? 'Sending…' : 'Send Test'}
                </button>
              </div>
            </div>

            <button className="btn btn-primary" disabled={busy === 'settings'}>
              {busy === 'settings' && <Spinner className="h-4 w-4 text-white" />}Save hospital settings
            </button>
          </form>
        )}

        {/* Email Delivery Audit Logs */}
        {isAdmin && (
          <div className="card space-y-4 p-6 xl:col-span-2">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-ink-900">Email Delivery Activity Logs</h3>
                <p className="text-sm text-ink-500">Audit trail of automated emails dispatched from MedStock AI.</p>
              </div>
              <button
                type="button"
                onClick={fetchEmailLogs}
                disabled={loadingLogs}
                className="btn btn-outline btn-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>

            {emailLogs.length === 0 ? (
              <p className="text-xs text-ink-400 py-4 text-center">No email delivery logs recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr>
                      <th className="th">Date &amp; Time</th>
                      <th className="th">Recipient</th>
                      <th className="th">Subject</th>
                      <th className="th">Template</th>
                      <th className="th">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {emailLogs.map((log) => (
                      <tr key={log._id} className="hover:bg-lavender-50/45">
                        <td className="td text-xs text-ink-500 whitespace-nowrap tabular-nums">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="td text-xs font-medium text-ink-900">{log.recipient}</td>
                        <td className="td text-xs text-ink-700 max-w-xs truncate">{log.subject}</td>
                        <td className="td text-xs text-ink-500 capitalize">{log.template.replace(/_/g, ' ')}</td>
                        <td className="td">
                          <Badge
                            tone={
                              log.status === 'sent'
                                ? 'green'
                                : log.status === 'simulated'
                                ? 'blue'
                                : 'red'
                            }
                          >
                            {log.status === 'sent' && <CheckCircle2 className="h-3 w-3" />}
                            {log.status === 'failed' && <AlertTriangle className="h-3 w-3" />}
                            {log.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {!isAdmin && !isSuper && (
          <div className="xl:col-span-2">
            <Note tone="blue">Hospital-wide pharmacy and email notification rules are managed by the Hospital Administrator.</Note>
          </div>
        )}
      </div>
    </>
  );
}
