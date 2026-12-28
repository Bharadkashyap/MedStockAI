import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Smartphone,
} from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../api/client';
import { Badge, Spinner } from './ui';
import { fmtDateTime } from '../utils/format';

export default function TwoFactorSecurityCard({ user, setUser }) {
  const [status, setStatus] = useState({
    enabled: Boolean(user?.twoFactor?.enabled),
    enabledAt: user?.twoFactor?.enabledAt || null,
    remainingBackupCodes: 0,
    totalBackupCodes: 0,
  });
  const [loadingStatus, setLoadingStatus] = useState(true);
  const [busy, setBusy] = useState('');

  // Setup state
  const [setupData, setSetupData] = useState(null); // { qrCodeDataUrl, manualEntryKey, accountName, issuer }
  const [showManualKey, setShowManualKey] = useState(false);
  const [verifyCode, setVerifyCode] = useState('');

  // One-time backup recovery codes revealed right after activation or regeneration
  const [revealedCodes, setRevealedCodes] = useState(null);

  // Manage panels when enabled: null | 'disable' | 'regenerate'
  const [panel, setPanel] = useState(null);
  const [actionForm, setActionForm] = useState({
    password: '',
    code: '',
    recoveryCode: '',
    useRecovery: false,
  });

  const loadStatus = async () => {
    setLoadingStatus(true);
    try {
      const { data } = await api.get('/auth/2fa/status');
      setStatus(data.data);
      setUser?.((prev) =>
        prev
          ? {
              ...prev,
              twoFactor: {
                enabled: Boolean(data.data.enabled),
                enabledAt: data.data.enabledAt || null,
              },
            }
          : prev
      );
    } catch {
      // keep fallback state from user object
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    loadStatus();
  }, []);

  const resetActionForm = () =>
    setActionForm({ password: '', code: '', recoveryCode: '', useRecovery: false });

  const startSetup = async () => {
    setBusy('setup');
    try {
      const { data } = await api.post('/auth/2fa/setup');
      setSetupData(data.data);
      setVerifyCode('');
      setShowManualKey(false);
      toast.success('QR code generated. Scan it with Google Authenticator.');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const confirmEnable = async (e) => {
    e.preventDefault();
    const clean = verifyCode.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) {
      return toast.error('Enter the 6-digit code from Google Authenticator');
    }
    setBusy('enable');
    try {
      const { data } = await api.post('/auth/2fa/enable', { code: clean });
      setSetupData(null);
      setVerifyCode('');
      setRevealedCodes(data.data.backupCodes || []);
      await loadStatus();
      toast.success('Google Authenticator 2FA enabled! Save your backup recovery codes.');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const handleRegenerateCodes = async (e) => {
    e.preventDefault();
    if (!actionForm.password) return toast.error('Enter your current password');
    const clean = actionForm.code.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(clean)) return toast.error('Enter your current 6-digit authenticator code');
    setBusy('regen');
    try {
      const { data } = await api.post('/auth/2fa/backup-codes', {
        password: actionForm.password,
        code: clean,
      });
      setRevealedCodes(data.data.backupCodes || []);
      setPanel(null);
      resetActionForm();
      await loadStatus();
      toast.success('New backup recovery codes generated.');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const handleDisable = async (e) => {
    e.preventDefault();
    if (!actionForm.password) return toast.error('Enter your current account password');
    const payload = { password: actionForm.password };
    if (actionForm.useRecovery) {
      if (!actionForm.recoveryCode.trim()) return toast.error('Enter an unused backup recovery code');
      payload.recoveryCode = actionForm.recoveryCode.trim();
    } else {
      const clean = actionForm.code.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(clean)) return toast.error('Enter your current 6-digit authenticator code');
      payload.code = clean;
    }

    setBusy('disable');
    try {
      await api.post('/auth/2fa/disable', payload);
      setPanel(null);
      setRevealedCodes(null);
      resetActionForm();
      await loadStatus();
      toast.success(
        user?.role === 'super_admin'
          ? 'Google Authenticator 2FA disabled.'
          : 'Google Authenticator 2FA disabled. Standard Email OTP verification has been restored.'
      );
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy('');
    }
  };

  const copyText = async (text, label = 'Copied') => {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(label);
    } catch {
      toast.error('Clipboard permission unavailable');
    }
  };

  const downloadRecoveryCodes = () => {
    if (!revealedCodes?.length) return;
    const body = [
      'MedStock AI - One-Time Backup Recovery Codes',
      `Account: ${user?.email || ''}`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Store these codes securely. Each code can only be used once if you lose access to Google Authenticator:',
      '',
      ...revealedCodes.map((c, idx) => `${idx + 1}. ${c}`),
    ].join('\n');
    const blob = new Blob([body], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medstock-2fa-recovery-codes.txt';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="security-two-factor" className="card space-y-5 p-6 xl:col-span-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <div
            className={`flex h-10 w-10 items-center justify-center rounded-xl ${
              status.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-ink-100 text-ink-700'
            }`}
          >
            <Smartphone className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-bold text-ink-900">Two-Factor Authentication (Google Authenticator)</h3>
              {loadingStatus ? (
                <Badge tone="gray">Checking…</Badge>
              ) : status.enabled ? (
                <Badge tone="green">Enabled</Badge>
              ) : (
                <Badge tone="gray">Disabled</Badge>
              )}
            </div>
            <p className="text-xs text-ink-500">
              Security setting · Optional TOTP authenticator verification alongside your account password
            </p>
          </div>
        </div>

        {!status.enabled && !setupData && (
          <button
            type="button"
            onClick={startSetup}
            disabled={busy === 'setup' || loadingStatus}
            className="btn btn-primary inline-flex items-center gap-2"
          >
            {busy === 'setup' ? <Spinner className="h-4 w-4 text-white" /> : <ShieldCheck className="h-4 w-4" />}
            Enable Google Authenticator
          </button>
        )}
      </div>

      {/* One-time revealed backup codes banner */}
      {revealedCodes && revealedCodes.length > 0 && (
        <div className="rounded-xl border border-amber-300 bg-amber-50/80 p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="flex items-center gap-2 text-sm font-bold text-amber-950">
                <KeyRound className="h-4 w-4 text-amber-700" />
                Save Your One-Time Backup Recovery Codes
              </p>
              <p className="mt-1 text-xs text-amber-900">
                These recovery codes are shown <strong>only once</strong>. Use one if you lose access to your Google Authenticator device. Each code works a single time.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => copyText(revealedCodes.join('\n'), 'Recovery codes copied')}
                className="btn btn-outline btn-sm bg-white inline-flex items-center gap-1.5"
              >
                <Copy className="h-3.5 w-3.5" /> Copy all
              </button>
              <button
                type="button"
                onClick={downloadRecoveryCodes}
                className="btn btn-outline btn-sm bg-white inline-flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" /> Download .txt
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {revealedCodes.map((code) => (
              <div
                key={code}
                className="rounded-lg border border-amber-200 bg-white px-3 py-2 text-center font-mono text-xs font-bold tracking-wider text-ink-900"
              >
                {code}
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setRevealedCodes(null)}
              className="btn btn-primary btn-sm"
            >
              I have saved these codes
            </button>
          </div>
        </div>
      )}

      {/* State 1: Disabled & idle */}
      {!status.enabled && !setupData && (
        <div className="rounded-xl border border-ink-200 bg-ink-50/60 p-4 text-xs text-ink-600 leading-relaxed">
          {user?.role === 'super_admin' ? (
            <p>
              Google Authenticator 2FA is currently <strong>disabled</strong>. Enabling it adds a mandatory 6-digit authenticator verification step during sign-in.
            </p>
          ) : (
            <p>
              Google Authenticator 2FA is currently <strong>disabled</strong>, so sign-in continues using the default <strong>Email OTP</strong> verification code. When enabled, login will ask for a 6-digit Google Authenticator code instead of Email OTP.
            </p>
          )}
        </div>
      )}

      {/* State 2: QR Setup & Activation Verification */}
      {!status.enabled && setupData && (
        <div className="rounded-xl border border-teal-200 bg-teal-50/30 p-5">
          <div className="grid gap-6 md:grid-cols-[220px_1fr] items-start">
            <div className="flex flex-col items-center rounded-xl border border-ink-200 bg-white p-3">
              <img
                src={setupData.qrCodeDataUrl}
                alt="Google Authenticator QR code"
                className="h-44 w-44 rounded-lg"
              />
              <span className="mt-2 text-[11px] font-medium text-ink-500">
                Scan with Google Authenticator
              </span>
            </div>

            <form onSubmit={confirmEnable} className="space-y-4">
              <div>
                <h4 className="text-sm font-bold text-ink-900">1. Scan QR Code in Authenticator App</h4>
                <p className="mt-1 text-xs text-ink-600">
                  Open <strong>Google Authenticator</strong> (or another RFC 6238 TOTP app), tap <strong>+</strong> → <strong>Scan a QR code</strong>, and point your camera at the QR code.
                </p>
                <div className="mt-2">
                  <button
                    type="button"
                    onClick={() => setShowManualKey((v) => !v)}
                    className="text-xs font-semibold text-teal-700 hover:underline"
                  >
                    {showManualKey ? 'Hide manual setup key' : "Can't scan? Show manual setup key"}
                  </button>
                  {showManualKey && (
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-ink-200 bg-white px-3 py-2">
                      <code className="font-mono text-xs font-bold tracking-wider text-ink-900 break-all">
                        {setupData.manualEntryKey}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText(setupData.manualEntryKey, 'Setup key copied')}
                        className="ml-auto inline-flex items-center gap-1 rounded border border-ink-200 px-2 py-1 text-[11px] font-semibold text-ink-700 hover:bg-ink-50"
                      >
                        <Copy className="h-3 w-3" /> Copy
                      </button>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label htmlFor="setup-totp-code" className="text-xs font-bold text-ink-800">
                  2. Enter the 6-digit confirmation code
                </label>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <input
                    id="setup-totp-code"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    placeholder="000000"
                    value={verifyCode}
                    onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    className="input w-44 text-center font-mono text-lg font-bold tracking-[0.35em]"
                  />
                  <button
                    type="submit"
                    disabled={busy === 'enable'}
                    className="btn btn-primary inline-flex items-center gap-2"
                  >
                    {busy === 'enable' ? <Spinner className="h-4 w-4 text-white" /> : <CheckCircle2 className="h-4 w-4" />}
                    Verify &amp; Activate
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSetupData(null);
                      setVerifyCode('');
                    }}
                    className="btn btn-outline"
                  >
                    Cancel
                  </button>
                </div>
                <p className="mt-1.5 text-[11px] text-ink-500">
                  Two-factor authentication stays inactive until you confirm with a valid 6-digit code.
                </p>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* State 3: Enabled */}
      {status.enabled && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-bold text-emerald-950">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Google Authenticator is protecting your account
              </p>
              <p className="text-xs text-emerald-900/80">
                {status.enabledAt ? `Activated on ${fmtDateTime(status.enabledAt)} · ` : ''}
                Email OTP sign-in bypass is blocked while Authenticator 2FA is active.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={status.remainingBackupCodes <= 2 ? 'amber' : 'blue'}>
                Backup codes left: {status.remainingBackupCodes} / {status.totalBackupCodes || 8}
              </Badge>
            </div>
          </div>

          {status.remainingBackupCodes <= 2 && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              <ShieldAlert className="h-4 w-4 shrink-0 text-amber-700" />
              <span>
                You are running low on unused backup recovery codes. Regenerate a fresh set so you do not get locked out if you change phones.
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                resetActionForm();
                setPanel(panel === 'regenerate' ? null : 'regenerate');
              }}
              className="btn btn-outline btn-sm inline-flex items-center gap-1.5"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate Backup Codes
            </button>
            <button
              type="button"
              onClick={() => {
                resetActionForm();
                setPanel(panel === 'disable' ? null : 'disable');
              }}
              className="btn btn-outline btn-sm border-red-200 text-red-700 hover:bg-red-50 inline-flex items-center gap-1.5"
            >
              <ShieldOff className="h-3.5 w-3.5" />
              Disable Google Authenticator
            </button>
          </div>

          {/* Regenerate Backup Codes Form */}
          {panel === 'regenerate' && (
            <form onSubmit={handleRegenerateCodes} className="rounded-xl border border-ink-200 bg-ink-50/70 p-4 space-y-3">
              <div>
                <h4 className="text-sm font-bold text-ink-900">Regenerate Backup Recovery Codes</h4>
                <p className="text-xs text-ink-500">
                  Enter your password and current Google Authenticator code. All previous unused backup codes will be invalidated.
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-ink-700">Current Password</label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={actionForm.password}
                    onChange={(e) => setActionForm((f) => ({ ...f, password: e.target.value }))}
                    className="input mt-1 w-full text-sm"
                    placeholder="Enter password"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-ink-700">Current 6-digit Authenticator Code</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={actionForm.code}
                    onChange={(e) => setActionForm((f) => ({ ...f, code: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                    className="input mt-1 w-full font-mono tracking-widest text-sm"
                    placeholder="000000"
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="submit" disabled={busy === 'regen'} className="btn btn-primary btn-sm inline-flex items-center gap-1.5">
                  {busy === 'regen' && <Spinner className="h-3.5 w-3.5 text-white" />}
                  Generate New Codes
                </button>
                <button type="button" onClick={() => setPanel(null)} className="btn btn-outline btn-sm">
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Disable 2FA Form */}
          {panel === 'disable' && (
            <form onSubmit={handleDisable} className="rounded-xl border border-red-200 bg-red-50/40 p-4 space-y-3">
              <div>
                <h4 className="text-sm font-bold text-red-950">Disable Google Authenticator 2FA</h4>
                <p className="text-xs text-red-900/80">
                  {user?.role === 'super_admin'
                    ? 'Confirm your password and authenticator verification to turn off 2FA.'
                    : 'Confirm your password and authenticator verification to disable 2FA and restore Email OTP login.'}
                </p>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold text-ink-700">Current Password</label>
                  <input
                    type="password"
                    autoComplete="current-password"
                    value={actionForm.password}
                    onChange={(e) => setActionForm((f) => ({ ...f, password: e.target.value }))}
                    className="input mt-1 w-full text-sm bg-white"
                    placeholder="Enter current password"
                  />
                </div>
                {!actionForm.useRecovery ? (
                  <div>
                    <label className="text-xs font-semibold text-ink-700">Current 6-digit Authenticator Code</label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={actionForm.code}
                      onChange={(e) => setActionForm((f) => ({ ...f, code: e.target.value.replace(/\D/g, '').slice(0, 6) }))}
                      className="input mt-1 w-full font-mono tracking-widest text-sm bg-white"
                      placeholder="000000"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="text-xs font-semibold text-ink-700">Unused Backup Recovery Code</label>
                    <input
                      type="text"
                      maxLength={14}
                      value={actionForm.recoveryCode}
                      onChange={(e) => setActionForm((f) => ({ ...f, recoveryCode: e.target.value.toUpperCase() }))}
                      className="input mt-1 w-full font-mono tracking-wider text-sm bg-white uppercase"
                      placeholder="XXXXX-XXXXX"
                    />
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setActionForm((f) => ({
                      ...f,
                      useRecovery: !f.useRecovery,
                      code: '',
                      recoveryCode: '',
                    }))
                  }
                  className="text-xs font-semibold text-teal-700 hover:underline"
                >
                  {actionForm.useRecovery
                    ? 'Verify with 6-digit authenticator code instead'
                    : 'Lost your device? Disable using a backup recovery code'}
                </button>
                <div className="flex gap-2">
                  <button
                    type="submit"
                    disabled={busy === 'disable'}
                    className="btn btn-sm bg-red-600 text-white hover:bg-red-700 inline-flex items-center gap-1.5"
                  >
                    {busy === 'disable' ? <Spinner className="h-3.5 w-3.5 text-white" /> : <Lock className="h-3.5 w-3.5" />}
                    Confirm Disable 2FA
                  </button>
                  <button type="button" onClick={() => setPanel(null)} className="btn btn-outline btn-sm bg-white">
                    Cancel
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
