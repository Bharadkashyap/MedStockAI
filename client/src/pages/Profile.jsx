import { useEffect, useState } from 'react';
import { Mail, Send, FileText, CheckCircle2, AlertTriangle, RefreshCw, KeyRound, Lock, ShieldCheck, Eye, EyeOff, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Badge, Input, Note, PageHeader, Spinner, Textarea } from '../components/ui';
import OrbitOtpVerification from '../components/OrbitOtpVerification';

export default function Profile() {
  const { user, setUser, settings, loadSettings, isAdmin } = useAuth();
  const [p, setP] = useState({
    name: user.name,
    phone: user.phone || '',
    emailPreferences: user.emailPreferences || {
      medicineAlerts: true,
      bloodAlerts: true,
      exchangeAlerts: true,
      procurementAlerts: true,
      securityAlerts: true,
      discrepancyAlerts: true,
      reports: true,
    },
  });
  const [pw, setPw] = useState({ newPassword: '', confirm: '' });
  const [pwErr, setPwErr] = useState({});
  const [pwStage, setPwStage] = useState('idle'); // 'idle' | 'otp_sent' | 'verified'
  const [pwOtp, setPwOtp] = useState('');
  const [pwMaskedEmail, setPwMaskedEmail] = useState('');
  const [pwTimeLeft, setPwTimeLeft] = useState(300);
  const [pwCooldown, setPwCooldown] = useState(60);
  const [changeTicket, setChangeTicket] = useState('');
  const [showNewPw, setShowNewPw] = useState(false);
  const [s, setS] = useState(settings);
  const [busy, setBusy] = useState('');

  // Password OTP countdown timers
  useEffect(() => {
    if (pwStage !== 'otp_sent') return;
    const interval = setInterval(() => {
      setPwTimeLeft((t) => (t > 0 ? t - 1 : 0));
      setPwCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [pwStage]);

  // Email logs state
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

  const saveProfile = async (e) => {
    e.preventDefault();
    if (!p.name.trim()) return toast.error('Name is required');
    setBusy('profile');
    try {
      const r = await api.put('/auth/profile', p);
      setUser(r.data.data);
      toast.success('Profile and preferences updated');
    } catch (er) {
      toast.error(errMsg(er));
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
    if (typeof codeOrEvent === 'string') {
      code = codeOrEvent;
    } else if (codeOrEvent?.preventDefault) {
      codeOrEvent.preventDefault();
    }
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
    if (!s.pharmacyName.trim()) return toast.error('Pharmacy name is required');
    if (Number(s.criticalExpiryDays) > Number(s.nearExpiryDays)) {
      return toast.error('Critical window cannot be longer than the near-expiry window');
    }
    setBusy('settings');
    try {
      await api.put('/settings', {
        ...s,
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

  return (
    <>
      <PageHeader title="Profile & settings" />
      <div className="grid gap-6 xl:grid-cols-2">
        {/* Personal Profile & Email Subscriptions */}
        <form onSubmit={saveProfile} className="card space-y-4 p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Your profile</h3>
            <Badge tone={isAdmin ? 'purple' : 'teal'}>{isAdmin ? 'Owner / admin' : 'Staff'}</Badge>
          </div>
          <Input label="Full name" value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
          <Input label="Email" value={user.email} disabled hint="Email is your login identifier and verification destination." />
          <Input label="Phone" value={p.phone} onChange={(e) => setP({ ...p, phone: e.target.value })} />

          <div className="rounded-xl border border-ink-200 bg-ink-50/50 p-4">
            <h4 className="text-xs font-bold uppercase tracking-wider text-ink-700">Email Notification Preferences</h4>
            <p className="mb-3 text-xs text-ink-500">Choose which operational email notifications you receive:</p>
            <div className="grid gap-2 text-xs">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={p.emailPreferences.medicineAlerts}
                  onChange={(e) => setP({ ...p, emailPreferences: { ...p.emailPreferences, medicineAlerts: e.target.checked } })}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                Medicine Expiry &amp; Low Stock Alerts
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={p.emailPreferences.bloodAlerts}
                  onChange={(e) => setP({ ...p, emailPreferences: { ...p.emailPreferences, bloodAlerts: e.target.checked } })}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                Blood Bank Shortage &amp; Expiry Alerts
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={p.emailPreferences.exchangeAlerts}
                  onChange={(e) => setP({ ...p, emailPreferences: { ...p.emailPreferences, exchangeAlerts: e.target.checked } })}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                Emergency Resource Exchange Updates
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={p.emailPreferences.procurementAlerts}
                  onChange={(e) => setP({ ...p, emailPreferences: { ...p.emailPreferences, procurementAlerts: e.target.checked } })}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                Procurement &amp; Purchase Order Updates
              </label>
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={p.emailPreferences.reports}
                  onChange={(e) => setP({ ...p, emailPreferences: { ...p.emailPreferences, reports: e.target.checked } })}
                  className="rounded text-teal-600 focus:ring-teal-500"
                />
                Daily/Weekly Inventory Summaries (PDF)
              </label>
              <label className="flex items-center gap-2 text-ink-400">
                <input type="checkbox" checked={true} disabled className="rounded text-ink-400" />
                Account Security Alerts (Mandatory)
              </label>
            </div>
          </div>

          <button className="btn btn-primary" disabled={busy === 'profile'}>
            {busy === 'profile' && <Spinner className="h-4 w-4 text-white" />}Save profile &amp; preferences
          </button>
        </form>

        {/* Secure OTP-Verified Password Change Card */}
        <div className="card space-y-5 p-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-bold text-ink-900">Secure Password Change</h3>
              <p className="text-xs text-ink-500">Two-factor email authorization required</p>
            </div>
          </div>

          {/* Stage 1: Idle - Request OTP */}
          {pwStage === 'idle' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-4 text-xs text-ink-600 leading-relaxed">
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

          {/* Stage 2: OTP Sent - Enter Code */}
          {pwStage === 'otp_sent' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-3.5 text-xs text-teal-900 leading-relaxed">
                <p className="font-bold mb-0.5">Authorization Code Dispatched</p>
                A verification code was emailed to <strong>{pwMaskedEmail}</strong>.
              </div>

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

          {/* Stage 3: Verified - Set New Password */}
          {pwStage === 'verified' && (
            <form onSubmit={confirmNewPw} className="space-y-4" noValidate>
              <div className="flex items-center gap-2 rounded-xl border border-teal-200 bg-teal-50/80 p-3 text-xs text-teal-900">
                <ShieldCheck className="h-4 w-4 text-teal-700 shrink-0" />
                <span>Identity verified. Enter and confirm your new account password below.</span>
              </div>

              <div>
                <label className="text-xs font-semibold text-ink-700">New Password</label>
                <div className="relative mt-1">
                  <input
                    type={showNewPw ? 'text' : 'password'}
                    placeholder="At least 6 characters"
                    value={pw.newPassword}
                    onChange={(e) => setPw({ ...pw, newPassword: e.target.value })}
                    className="input w-full pr-10 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPw(!showNewPw)}
                    className="absolute right-3 top-2.5 text-ink-400 hover:text-ink-700"
                  >
                    {showNewPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {pwErr.newPassword && <p className="mt-1 text-xs text-red-600">{pwErr.newPassword}</p>}
              </div>

              <div>
                <label className="text-xs font-semibold text-ink-700">Confirm New Password</label>
                <input
                  type={showNewPw ? 'text' : 'password'}
                  placeholder="Repeat new password"
                  value={pw.confirm}
                  onChange={(e) => setPw({ ...pw, confirm: e.target.value })}
                  className="input mt-1 w-full text-sm"
                />
                {pwErr.confirm && <p className="mt-1 text-xs text-red-600">{pwErr.confirm}</p>}
              </div>

              <button
                type="submit"
                disabled={busy === 'pw_save'}
                className="btn btn-primary w-full inline-flex items-center justify-center gap-2"
              >
                {busy === 'pw_save' ? <Spinner className="h-4 w-4 text-white" /> : <Lock className="h-4 w-4" />}
                Save New Password &amp; Secure Account
              </button>
            </form>
          )}
        </div>

        {/* Hospital Admin: Pharmacy & Email Notification Settings */}
        {isAdmin && s && (
          <form onSubmit={saveSettings} className="card space-y-6 p-6 xl:col-span-2">
            <div>
              <h3 className="font-bold">Pharmacy &amp; Alert Configuration</h3>
              <p className="text-sm text-ink-500">
                Hospital operational thresholds and automated email notification rules.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Pharmacy name *" value={s.pharmacyName} onChange={(e) => setS({ ...s, pharmacyName: e.target.value })} />
              <Input label="GSTIN" value={s.gstin} onChange={(e) => setS({ ...s, gstin: e.target.value })} />
              <Input label="Phone" value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} />
              <Textarea label="Address" value={s.address} onChange={(e) => setS({ ...s, address: e.target.value })} />
            </div>

            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
              <Input label="Near-expiry alert (days)" type="number" min="1" value={s.nearExpiryDays} onChange={num('nearExpiryDays')} />
              <Input label="Critical expiry (days)" type="number" min="1" value={s.criticalExpiryDays} onChange={num('criticalExpiryDays')} />
              <Input label="Default lead time (days)" type="number" min="0" value={s.defaultLeadTimeDays} onChange={num('defaultLeadTimeDays')} />
              <Input label="Reorder buffer (days)" type="number" min="0" value={s.safetyStockDays} onChange={num('safetyStockDays')} />
              <Input label="Forecast horizon (days)" type="number" min="7" max="90" value={s.forecastHorizonDays} onChange={num('forecastHorizonDays')} />
            </div>

            {/* Hospital-Wide Email Notification System Rules */}
            <div className="rounded-xl border border-teal-200 bg-teal-50/40 p-5">
              <div className="flex items-center gap-2">
                <Mail className="h-5 w-5 text-teal-700" />
                <h4 className="font-bold text-ink-900">Hospital Email System &amp; Automated Reports</h4>
              </div>
              <p className="mt-1 text-xs text-ink-600">
                Configure automated operational email triggers and scheduled inventory summaries with PDF attachments.
              </p>

              <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.medicineAlerts !== false}
                    onChange={(e) => updateEmailConf('medicineAlerts', e.target.checked)}
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Medicine Alerts:</strong> Expiry &amp; Low Stock
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.bloodAlerts !== false}
                    onChange={(e) => updateEmailConf('bloodAlerts', e.target.checked)}
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Blood Alerts:</strong> Inventory &amp; Expiry
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.exchangeAlerts !== false}
                    onChange={(e) => updateEmailConf('exchangeAlerts', e.target.checked)}
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Resource Exchange:</strong> Transfer Requests
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.procurementAlerts !== false}
                    onChange={(e) => updateEmailConf('procurementAlerts', e.target.checked)}
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Procurement:</strong> Supplier POs &amp; Receipt
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.discrepancyAlerts !== false}
                    onChange={(e) => updateEmailConf('discrepancyAlerts', e.target.checked)}
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Stock Audits:</strong> Count Discrepancies
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={emailConf.automatedReports?.enabled !== false}
                    onChange={(e) =>
                      updateEmailConf('automatedReports', {
                        ...emailConf.automatedReports,
                        enabled: e.target.checked,
                      })
                    }
                    className="rounded text-teal-600 focus:ring-teal-500"
                  />
                  <strong>Automated Reports:</strong> PDF Summaries
                </label>
              </div>

              {emailConf.automatedReports?.enabled !== false && (
                <div className="mt-4 flex flex-wrap items-center gap-4 border-t border-teal-200/60 pt-4">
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
                      className="rounded-lg border border-ink-300 bg-white px-2.5 py-1 text-xs"
                    >
                      <option value="daily">Daily Summary</option>
                      <option value="weekly">Weekly Summary</option>
                    </select>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleTriggerReport(emailConf.automatedReports?.frequency || 'daily')}
                    disabled={busy.startsWith('report_')}
                    className="btn btn-outline btn-sm inline-flex items-center gap-1.5"
                  >
                    <FileText className="h-3.5 w-3.5 text-teal-600" />
                    {busy.startsWith('report_') ? 'Generating PDF…' : 'Send Summary Report Now (PDF)'}
                  </button>
                </div>
              )}
            </div>

            {/* SMTP Test Tool */}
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
                  className="btn btn-outline btn-sm inline-flex items-center gap-1"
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
                <h3 className="font-bold">Email Delivery Activity Logs</h3>
                <p className="text-sm text-ink-500">Audit trail of automated emails dispatched from MedStock AI.</p>
              </div>
              <button
                type="button"
                onClick={fetchEmailLogs}
                disabled={loadingLogs}
                className="btn btn-outline btn-sm inline-flex items-center gap-1"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingLogs ? 'animate-spin' : ''}`} /> Refresh
              </button>
            </div>

            {emailLogs.length === 0 ? (
              <p className="text-xs text-ink-400 py-4 text-center">No email delivery logs recorded yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-ink-200 bg-ink-50 text-ink-700">
                    <tr>
                      <th className="p-2.5">Date &amp; Time</th>
                      <th className="p-2.5">Recipient</th>
                      <th className="p-2.5">Subject</th>
                      <th className="p-2.5">Template</th>
                      <th className="p-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-ink-100">
                    {emailLogs.map((log) => (
                      <tr key={log._id} className="hover:bg-ink-50/50">
                        <td className="p-2.5 text-ink-500 whitespace-nowrap">
                          {new Date(log.createdAt).toLocaleString()}
                        </td>
                        <td className="p-2.5 font-medium text-ink-900">{log.recipient}</td>
                        <td className="p-2.5 text-ink-700 max-w-xs truncate">{log.subject}</td>
                        <td className="p-2.5 text-ink-500 capitalize">{log.template.replace(/_/g, ' ')}</td>
                        <td className="p-2.5">
                          <span
                            className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-bold ${
                              log.status === 'sent'
                                ? 'bg-emerald-50 text-emerald-700'
                                : log.status === 'simulated'
                                ? 'bg-sky-50 text-sky-700'
                                : 'bg-red-50 text-red-700'
                            }`}
                          >
                            {log.status === 'sent' && <CheckCircle2 className="h-3 w-3" />}
                            {log.status === 'failed' && <AlertTriangle className="h-3 w-3" />}
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {!isAdmin && (
          <div className="xl:col-span-2">
            <Note tone="blue">Hospital-wide pharmacy and email notification rules are managed by the hospital owner.</Note>
          </div>
        )}
      </div>
    </>
  );
}
