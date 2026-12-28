import { useState } from 'react';
import { useNavigate, useSearchParams, Link } from 'react-router-dom';
import { Eye, EyeOff, KeyRound, ShieldCheck, CheckCircle2, ArrowRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api, { errMsg } from '../../api/client';
import { Input, Spinner } from '../../components/ui';

export default function ResetPassword() {
  const [params] = useSearchParams();
  const token = params.get('token') || '';
  const email = params.get('email') || '';
  const navigate = useNavigate();

  const [form, setForm] = useState({ newPassword: '', confirm: '' });
  const [errors, setErrors] = useState({});
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    const er = {};
    if (!token) er.token = 'Missing password reset token. Please request a new link.';
    if (!form.newPassword || form.newPassword.length < 6) er.newPassword = 'Password must be at least 6 characters';
    if (form.newPassword !== form.confirm) er.confirm = 'Passwords do not match';
    setErrors(er);
    if (Object.keys(er).length) return;

    setBusy(true);
    try {
      await api.post('/auth/reset-password', {
        token,
        newPassword: form.newPassword,
      });
      setSuccess(true);
      toast.success('Password successfully reset');
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pastel-canvas flex min-h-screen items-center justify-center p-6 sm:p-12">
      <div className="card w-full max-w-md border-lavender-200/80 p-6 sm:p-8 shadow-dropdown">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-grad-lavender-soft text-brand-600 ring-1 ring-inset ring-lavender-200">
            <KeyRound className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-extrabold text-ink-900">Set New Password</h1>
          <p className="mt-1 text-sm text-ink-500">
            {email ? `Account: ${email}` : 'Enter your new account password below.'}
          </p>
        </div>

        {success ? (
          <div className="space-y-5 text-center">
            <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
              <p className="font-bold">Password Reset Complete</p>
              <p className="mt-1 text-xs text-emerald-800">
                Your password was updated and your session was secured. You can now sign in with your new password.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="btn btn-primary w-full py-2.5"
            >
              Sign in to MedStock AI →
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {!token && (
              <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                Invalid or missing reset token. Please request a new link from the login page.
              </div>
            )}

            <div className="relative">
              <Input
                label="New password *"
                type={show ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="At least 6 characters"
                value={form.newPassword}
                error={errors.newPassword}
                onChange={(e) => setForm({ ...form, newPassword: e.target.value })}
              />
              <button
                type="button"
                onClick={() => setShow(!show)}
                className="absolute right-3 top-[34px] text-ink-400 hover:text-ink-700"
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <Input
              label="Confirm new password *"
              type={show ? 'text' : 'password'}
              autoComplete="new-password"
              placeholder="Re-enter your new password"
              value={form.confirm}
              error={errors.confirm}
              onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            />

            <button
              type="submit"
              disabled={busy || !token}
              className="btn btn-primary mt-4 w-full py-2.5"
            >
              {busy ? <Spinner className="h-4 w-4 text-white" /> : <>Update Password <ArrowRight className="h-4 w-4" /></>}
            </button>

            <div className="pt-2 text-center">
              <Link to="/login" className="text-xs font-semibold text-teal-600 hover:text-teal-800">
                Cancel and return to sign in
              </Link>
            </div>
          </form>
        )}

        <div className="mt-8 flex items-center justify-center gap-2 border-t border-ink-100 pt-4 text-xs text-ink-400">
          <ShieldCheck className="h-4 w-4" /> Secure, encrypted token verification
        </div>
      </div>
    </div>
  );
}
