import { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  Cross,
  ShieldCheck,
  ArrowRight,
  KeyRound,
  Mail,
  ArrowLeft,
  RefreshCw,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../context/AuthContext";
import api, { errMsg } from "../api/client";
import { Input, Spinner } from "../components/ui";
import OrbitOtpVerification from "../components/OrbitOtpVerification";

// A static preview of the FEFO rule - the idea this whole product is built around
function BatchPreview() {
  const rows = [
    { batch: "PCM-A101", qty: 50, exp: "Exp 70 days", first: true },
    { batch: "PCM-B207", qty: 100, exp: "Exp 250 days", first: false },
  ];
  return (
    <div className="w-full max-w-sm space-y-3">
      <p className="text-sm font-semibold text-ink-300">
        Paracetamol 500 mg · 150 strips
      </p>
      {rows.map((r) => (
        <div
          key={r.batch}
          className={`flex items-center justify-between rounded-xl border px-4 py-3 ${
            r.first
              ? "border-teal-400/60 bg-teal-400/10"
              : "border-white/10 bg-white/5"
          }`}
        >
          <div>
            <p className="font-bold text-white">{r.batch}</p>
            <p className="text-xs text-ink-300">{r.exp}</p>
          </div>
          <div className="text-right">
            <p className="text-lg font-extrabold text-white">{r.qty}</p>
            {r.first ? (
              <span className="rounded bg-teal-400 px-1.5 py-0.5 text-[11px] font-bold text-ink-950">
                Sell first
              </span>
            ) : (
              <span className="text-xs text-ink-400">strips</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Login() {
  const { login, verifyOtp, resendOtp } = useAuth();

  // Mode: 'credentials' | 'otp' | 'forgot'
  const [mode, setMode] = useState("credentials");
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  // OTP State
  const [otpData, setOtpData] = useState({
    tempToken: "",
    maskedEmail: "",
    otp: "",
  });
  const [otpTimeLeft, setOtpTimeLeft] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(60);

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSent, setForgotSent] = useState(false);

  // Countdown timers for OTP expiry and resend cooldown
  useEffect(() => {
    if (mode !== "otp") return;
    const interval = setInterval(() => {
      setOtpTimeLeft((t) => (t > 0 ? t - 1 : 0));
      setResendCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => clearInterval(interval);
  }, [mode]);

  // Step 1: Submit Credentials
  const submitCredentials = async (e) => {
    e.preventDefault();
    const er = {};
    if (!/^\S+@\S+\.\S+$/.test(form.email))
      er.email = "Enter a valid email address";
    if (!form.password) er.password = "Enter your password";
    setErrors(er);
    if (Object.keys(er).length) return;

    setBusy(true);
    try {
      const res = await login(form.email, form.password);
      if (res?.otpRequired) {
        setOtpData({
          tempToken: res.tempToken,
          maskedEmail: res.email,
          otp: "",
        });
        setOtpTimeLeft(res.expiresIn || 300);
        setResendCooldown(res.resendCooldown || 60);
        setMode("otp");
        toast.success("Verification code sent to your email");
      } else if (res?._id) {
        toast.success(`Welcome back, ${res.name.split(" ")[0]}`);
      }
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  // Step 2: Verify OTP
  const submitOtp = async (codeOrEvent) => {
    let code = otpData.otp;
    if (typeof codeOrEvent === "string") {
      code = codeOrEvent;
    } else if (codeOrEvent?.preventDefault) {
      codeOrEvent.preventDefault();
    }
    const cleanCode = (code || "").trim();
    if (!cleanCode || (cleanCode.length !== 4 && cleanCode.length !== 6)) {
      toast.error("Enter the complete verification code");
      throw new Error("Enter the complete verification code");
    }

    setBusy(true);
    try {
      const res = await verifyOtp({
        tempToken: otpData.tempToken,
        otp: cleanCode,
        email: form.email,
        deferCommit: true,
      });
      return {
        ...res,
        commit: async () => {
          const user = await res.commit();
          toast.success(
            `Authentication verified. Welcome back, ${user.name.split(" ")[0]}`,
          );
          return user;
        },
      };
    } catch (err) {
      toast.error(errMsg(err));
      throw err;
    } finally {
      setBusy(false);
    }
  };

  // Resend OTP
  const handleResend = async () => {
    if (resendCooldown > 0) return;
    setBusy(true);
    try {
      await resendOtp({
        tempToken: otpData.tempToken,
        email: form.email,
      });
      setOtpTimeLeft(300);
      setResendCooldown(60);
      setOtpData((prev) => ({ ...prev, otp: "" }));
      toast.success("A fresh verification code has been sent to your email.");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  // Forgot password submit
  const submitForgotPassword = async (e) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(forgotEmail)) {
      return toast.error("Enter a valid email address");
    }
    setBusy(true);
    try {
      await api.post("/auth/forgot-password", { email: forgotEmail });
      setForgotSent(true);
      toast.success("Password reset instructions sent");
    } catch (err) {
      toast.error(errMsg(err));
    } finally {
      setBusy(false);
    }
  };

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? "0" : ""}${s}`;
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.05fr_1fr]">
      {/* Brand Hero Column */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-ink-950 p-12 lg:flex">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-brand-600 text-white">
            <Cross className="h-5 w-5" strokeWidth={3} />
          </div>
          <p className="text-xl font-extrabold text-white">
            MedStock <span className="text-teal-400">AI</span>
          </p>
        </div>
        <div className="space-y-8">
          <h1 className="max-w-md text-4xl font-extrabold leading-tight text-white">
            The right batch leaves the shelf first.
          </h1>
          <p className="max-w-md text-ink-300">
            Track every batch, catch expiries early, and let demand forecasts
            tell you what to reorder before the shelf runs empty.
          </p>
          <BatchPreview />
        </div>
        <p className="flex items-center gap-2 text-xs text-ink-400">
          <ShieldCheck className="h-4 w-4" /> Role-based access · Two-factor
          verification · Batch-wise audit trail
        </p>
        <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-brand-600/20 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-40 -left-20 h-96 w-96 rounded-full bg-teal-500/10 blur-3xl" />
      </div>

      {/* Interactive Authentication Column */}
      <div className="flex items-center justify-center p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 text-white">
              <Cross className="h-5 w-5" strokeWidth={3} />
            </div>
            <p className="text-lg font-extrabold">
              MedStock <span className="text-teal-600">AI</span>
            </p>
          </div>

          {/* ---------------- 1. CREDENTIALS FORM ---------------- */}
          {mode === "credentials" && (
            <form onSubmit={submitCredentials} noValidate>
              <h2 className="text-2xl font-extrabold text-ink-900">Sign in</h2>
              <p className="mb-7 mt-1 text-sm text-ink-500">
                Enter your credentials to receive a 2FA verification code.
              </p>
              <div className="space-y-4">
                <Input
                  label="Email"
                  type="email"
                  autoComplete="username"
                  placeholder="you@hospital.com"
                  value={form.email}
                  error={errors.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                />
                <div className="relative">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-semibold text-ink-800">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(form.email);
                        setForgotSent(false);
                        setMode("forgot");
                      }}
                      className="text-xs font-semibold text-teal-600 hover:text-teal-800"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative mt-1">
                    <input
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={form.password}
                      onChange={(e) =>
                        setForm({ ...form, password: e.target.value })
                      }
                      className="input w-full pr-10"
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      className="absolute right-3 top-2.5 text-ink-400 hover:text-ink-700"
                      aria-label={show ? "Hide password" : "Show password"}
                    >
                      {show ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 text-xs text-red-600">
                      {errors.password}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="btn btn-primary mt-6 w-full py-2.5"
              >
                {busy ? (
                  <Spinner className="h-4 w-4 text-white" />
                ) : (
                  <>
                    Continue <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>

              <div className="mt-8 rounded-xl border border-dashed border-ink-200 bg-ink-50 p-4">
                <p className="mb-2 text-xs font-semibold text-ink-500">
                  Demo accounts (from seed data)
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() =>
                      setForm({
                        email: "superadmin@medstock.com",
                        password: "Super@123",
                      })
                    }
                  >
                    Fill Super Admin (Direct)
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* ---------------- 2. OTP VERIFICATION FORM ---------------- */}
          {mode === "otp" && (
            <div className="space-y-4">
              <div>
                <button
                  type="button"
                  onClick={() => setMode("credentials")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-teal-600">
                  <KeyRound className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-ink-900">
                  Enter verification code
                </h2>
                <p className="mt-1 text-sm text-ink-600">
                  We sent an authentication code to{" "}
                  <strong className="text-ink-900">
                    {otpData.maskedEmail}
                  </strong>
                  .
                </p>
              </div>

              <OrbitOtpVerification
                onVerify={submitOtp}
                onResend={handleResend}
                timeLeft={otpTimeLeft}
                resendCooldown={resendCooldown}
                maskedEmail={otpData.maskedEmail}
                isBusy={busy}
              />
            </div>
          )}

          {/* ---------------- 3. FORGOT PASSWORD FORM ---------------- */}
          {mode === "forgot" && (
            <div className="space-y-5">
              <div>
                <button
                  type="button"
                  onClick={() => setMode("credentials")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-brand-50 text-brand-600">
                  <Mail className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-ink-900">
                  Reset password
                </h2>
                <p className="mt-1 text-sm text-ink-600">
                  Enter your account email to receive a secure, time-limited
                  reset link.
                </p>
              </div>

              {forgotSent ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-teal-200 bg-teal-50 p-4 text-sm text-teal-900">
                    <p className="font-bold">Check your inbox</p>
                    <p className="mt-1 text-xs text-teal-800">
                      If an account exists for <strong>{forgotEmail}</strong>, a
                      password reset link has been dispatched. The link expires
                      in 15 minutes.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMode("credentials")}
                    className="btn btn-primary w-full py-2.5"
                  >
                    Return to sign in
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={submitForgotPassword}
                  className="space-y-4"
                  noValidate
                >
                  <Input
                    label="Registered email address"
                    type="email"
                    placeholder="you@hospital.com"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    autoFocus
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="btn btn-primary w-full py-2.5"
                  >
                    {busy ? (
                      <Spinner className="h-4 w-4 text-white" />
                    ) : (
                      "Send reset link"
                    )}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
