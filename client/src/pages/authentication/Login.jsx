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
  Smartphone,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../../context/AuthContext";
import api, { errMsg } from "../../api/client";
import { Input, Spinner } from "../../components/ui";
import OrbitOtpVerification from "../../components/OrbitOtpVerification";

// A static preview of the FEFO rule - the idea this whole product is built around
function BatchPreview() {
  const rows = [
    { batch: "PCM-A101", qty: 50, exp: "Exp 70 days", first: true },
    { batch: "PCM-B207", qty: 100, exp: "Exp 250 days", first: false },
  ];
  return (
    <div className="w-full max-w-sm space-y-3">
      <p className="text-xs font-semibold uppercase tracking-wider text-ink-500">
        Paracetamol 500 mg · 150 strips
      </p>
      {rows.map((r) => (
        <div
          key={r.batch}
          className={`flex items-center justify-between rounded-xl border px-4 py-3 backdrop-blur-sm transition ${
            r.first
              ? "border-lavender-200 bg-white/90 shadow-card"
              : "border-white/80 bg-white/60"
          }`}
        >
          <div>
            <p className="font-bold text-ink-900">{r.batch}</p>
            <p className="text-xs text-ink-500">{r.exp}</p>
          </div>
          <div className="text-right tabular-nums">
            <p className="text-lg font-bold text-ink-900">{r.qty}</p>
            {r.first ? (
              <span className="rounded-full bg-blossom-100 px-2 py-0.5 text-[10.5px] font-bold text-blossom-700 ring-1 ring-inset ring-blossom-200">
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
  const { login, verifyOtp, verifyTotp, resendOtp } = useAuth();

  // Mode: 'credentials' | 'otp' | 'totp' | 'forgot'
  const [mode, setMode] = useState("credentials");
  const [form, setForm] = useState({ email: "", password: "" });
  const [errors, setErrors] = useState({});
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);

  // OTP State (Email OTP default flow)
  const [otpData, setOtpData] = useState({
    tempToken: "",
    maskedEmail: "",
    otp: "",
  });
  const [otpTimeLeft, setOtpTimeLeft] = useState(300);
  const [resendCooldown, setResendCooldown] = useState(60);

  // TOTP State (Optional Google Authenticator flow)
  const [totpData, setTotpData] = useState({
    tempToken: "",
    maskedEmail: "",
    code: "",
    recoveryCode: "",
    useRecovery: false,
  });
  const [totpTimeLeft, setTotpTimeLeft] = useState(600);

  // Forgot password state
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotSent, setForgotSent] = useState(false);

  // Countdown timers for OTP expiry and resend cooldown
  useEffect(() => {
    if (mode !== "otp" && mode !== "totp") return;
    const interval = setInterval(() => {
      if (mode === "otp") {
        setOtpTimeLeft((t) => (t > 0 ? t - 1 : 0));
        setResendCooldown((c) => (c > 0 ? c - 1 : 0));
      } else if (mode === "totp") {
        setTotpTimeLeft((t) => (t > 0 ? t - 1 : 0));
      }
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
      if (res?.twoFactorRequired && res?.twoFactorMethod === "totp") {
        setTotpData({
          tempToken: res.tempToken,
          maskedEmail: res.email,
          code: "",
          recoveryCode: "",
          useRecovery: false,
        });
        setTotpTimeLeft(res.expiresIn || 600);
        setMode("totp");
        toast.success("Enter the 6-digit code from Google Authenticator");
      } else if (res?.otpRequired) {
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

  // Step 2B: Verify Google Authenticator TOTP or Backup Recovery Code
  const submitTotp = async (e) => {
    e.preventDefault();
    if (totpData.useRecovery) {
      const cleanRec = (totpData.recoveryCode || "").trim();
      if (!cleanRec) {
        return toast.error("Enter a valid backup recovery code");
      }
      setBusy(true);
      try {
        const res = await verifyTotp({
          tempToken: totpData.tempToken,
          recoveryCode: cleanRec,
        });
        const first = res.user?.name?.split(" ")[0] || "back";
        if (typeof res.remainingBackupCodes === "number" && res.remainingBackupCodes <= 2) {
          toast.success(
            `Signed in with backup code, ${first}. Only ${res.remainingBackupCodes} recovery code(s) left — regenerate codes in Profile.`,
          );
        } else {
          toast.success(`Recovery verified. Welcome back, ${first}`);
        }
      } catch (err) {
        toast.error(errMsg(err));
      } finally {
        setBusy(false);
      }
      return;
    }

    const cleanCode = (totpData.code || "").replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      return toast.error("Enter the 6-digit Google Authenticator code");
    }
    setBusy(true);
    try {
      const res = await verifyTotp({
        tempToken: totpData.tempToken,
        code: cleanCode,
      });
      toast.success(
        `Authenticator verified. Welcome back, ${res.user?.name?.split(" ")[0] || ""}`,
      );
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
      {/* Brand Hero Column — Luminous Soft Pastel Fusion */}
      <div
        className="relative hidden flex-col justify-between overflow-hidden border-r border-lavender-200/70 p-12 lg:flex"
        style={{
          background:
            "linear-gradient(145deg, #F4F0FF 0%, #FFF2F7 48%, #EEF7FF 100%)",
        }}
      >
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-grad-fusion text-white shadow-sm ring-1 ring-inset ring-white/60">
            <Cross className="h-5 w-5 drop-shadow-sm" strokeWidth={3} />
          </div>
          <p className="text-xl font-bold tracking-tight text-ink-900">
            MedStock <span className="text-brand-600">AI</span>
          </p>
        </div>
        <div className="relative z-10 space-y-7">
          <h1 className="max-w-md text-4xl font-bold leading-[1.15] tracking-tight text-ink-900">
            The right batch leaves the shelf first.
          </h1>
          <p className="max-w-md text-[15px] leading-relaxed text-ink-600">
            Track every batch, catch expiries early, and let demand forecasts
            tell you what to reorder before the shelf runs empty.
          </p>
          <BatchPreview />
        </div>
        <p className="relative z-10 flex items-center gap-2 text-xs font-medium text-ink-500">
          <ShieldCheck className="h-4 w-4 text-brand-500" /> Role-based access · Two-factor
          verification · Batch-wise audit trail
        </p>
        <div className="pointer-events-none absolute -right-24 -top-24 h-80 w-80 rounded-full bg-lavender-300/35 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 h-80 w-80 rounded-full bg-blossom-200/45 blur-3xl" />
        <div className="pointer-events-none absolute bottom-1/3 right-0 h-64 w-64 rounded-full bg-ice-300/35 blur-3xl" />
      </div>

      {/* Interactive Authentication Column */}
      <div className="flex items-center justify-center bg-white p-4 sm:p-8 lg:p-12">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-grad-fusion text-white shadow-sm">
              <Cross className="h-5 w-5" strokeWidth={3} />
            </div>
            <p className="text-lg font-bold text-ink-900">
              MedStock <span className="text-brand-600">AI</span>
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
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-[13px] font-semibold text-ink-700">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(form.email);
                        setForgotSent(false);
                        setMode("forgot");
                      }}
                      className="text-xs font-semibold text-teal-700 hover:text-teal-900"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={form.password}
                      onChange={(e) =>
                        setForm({ ...form, password: e.target.value })
                      }
                      className={`input w-full pr-10 ${errors.password ? "input-error" : ""}`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-400 hover:text-ink-700"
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
                    <p className="mt-1 text-xs font-medium text-red-600">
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

              <div className="mt-8 rounded-xl border border-dashed border-lavender-200 bg-lavender-50/50 p-4">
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

          {/* ---------------- 2B. GOOGLE AUTHENTICATOR (TOTP) FORM ---------------- */}
          {mode === "totp" && (
            <form onSubmit={submitTotp} className="space-y-5" noValidate>
              <div>
                <button
                  type="button"
                  onClick={() => setMode("credentials")}
                  className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-500 hover:text-ink-800"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-teal-50 text-teal-700">
                  <Smartphone className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-ink-900">
                  {totpData.useRecovery ? "Use backup recovery code" : "Google Authenticator"}
                </h2>
                <p className="mt-1 text-sm text-ink-600">
                  {totpData.useRecovery ? (
                    <>
                      Enter a one-time backup recovery code for{" "}
                      <strong className="text-ink-900">{totpData.maskedEmail}</strong>.
                    </>
                  ) : (
                    <>
                      Open Google Authenticator and enter the 6-digit code for{" "}
                      <strong className="text-ink-900">{totpData.maskedEmail}</strong>.
                    </>
                  )}
                </p>
              </div>

              {!totpData.useRecovery ? (
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="totp-code-input" className="text-xs font-semibold text-ink-700">
                      6-digit Authenticator Code
                    </label>
                    <span className="text-xs font-medium text-ink-500">
                      Session expires in {formatTimer(totpTimeLeft)}
                    </span>
                  </div>
                  <input
                    id="totp-code-input"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={6}
                    autoFocus
                    placeholder="000000"
                    value={totpData.code}
                    onChange={(e) =>
                      setTotpData((prev) => ({
                        ...prev,
                        code: e.target.value.replace(/\D/g, "").slice(0, 6),
                      }))
                    }
                    className="input mt-1.5 w-full text-center font-mono text-2xl font-bold tracking-[0.45em]"
                  />
                </div>
              ) : (
                <div className="space-y-3">
                  <div>
                    <div className="flex items-center justify-between">
                      <label htmlFor="totp-recovery-input" className="text-xs font-semibold text-ink-700">
                        One-Time Backup Recovery Code
                      </label>
                      <span className="text-xs font-medium text-ink-500">
                        {formatTimer(totpTimeLeft)}
                      </span>
                    </div>
                    <input
                      id="totp-recovery-input"
                      type="text"
                      autoFocus
                      placeholder="XXXXX-XXXXX"
                      maxLength={14}
                      value={totpData.recoveryCode}
                      onChange={(e) =>
                        setTotpData((prev) => ({
                          ...prev,
                          recoveryCode: e.target.value.toUpperCase(),
                        }))
                      }
                      className="input mt-1.5 w-full text-center font-mono text-lg font-bold tracking-widest uppercase"
                    />
                  </div>
                  <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    Each recovery code works once. If you lost both your device and backup codes, contact your Hospital Administrator to reset 2FA for your account.
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || totpTimeLeft <= 0}
                className="btn btn-primary w-full py-2.5"
              >
                {busy ? (
                  <Spinner className="h-4 w-4 text-white" />
                ) : totpData.useRecovery ? (
                  "Verify recovery code"
                ) : (
                  "Verify & Sign in"
                )}
              </button>

              <div className="border-t border-ink-100 pt-3 text-center">
                <button
                  type="button"
                  onClick={() =>
                    setTotpData((prev) => ({
                      ...prev,
                      useRecovery: !prev.useRecovery,
                      code: "",
                      recoveryCode: "",
                    }))
                  }
                  className="text-xs font-semibold text-teal-700 hover:text-teal-900 hover:underline"
                >
                  {totpData.useRecovery
                    ? "Use 6-digit Google Authenticator code instead"
                    : "Lost your device? Use a backup recovery code"}
                </button>
              </div>
            </form>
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
