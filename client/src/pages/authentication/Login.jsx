import { useEffect, useState } from "react";
import {
  Eye,
  EyeOff,
  ArrowRight,
  KeyRound,
  Mail,
  Lock,
  ArrowLeft,
  Smartphone,
  User,
} from "lucide-react";
import toast from "react-hot-toast";
import { useAuth } from "../../context/AuthContext";
import api, { errMsg } from "../../api/client";
import { Input, Spinner } from "../../components/ui";
import OrbitOtpVerification from "../../components/OrbitOtpVerification";
import loginHeroBg from "../../assets/login-hero-bg.jpg";

// Exact brand mark matching the reference image (cyan-blue to lavender rounded square + crisp white cross)
function BrandLogo({ compact = false }) {
  return (
    <div className="flex items-center gap-3">
      <div
        className={`flex shrink-0 items-center justify-center text-white ${
          compact ? "h-10 w-10 rounded-[12px]" : "h-[46px] w-[46px] rounded-[13px]"
        }`}
        style={{
          background:
            "linear-gradient(135deg, #2AD3D6 0%, #5A8BF4 50%, #9D69F5 100%)",
          boxShadow: "0 10px 22px -8px rgba(108, 92, 231, 0.48)",
        }}
      >
        <svg
          viewBox="0 0 24 24"
          className={compact ? "h-5 w-5" : "h-6 w-6"}
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M12 4.5V19.5M4.5 12H19.5"
            stroke="#FFFFFF"
            strokeWidth="4.2"
            strokeLinecap="round"
          />
        </svg>
      </div>
      <p
        className={`font-extrabold tracking-[-0.025em] text-[#1C1D3F] ${
          compact ? "text-[21px]" : "text-[25px]"
        }`}
      >
        MedStock <span className="text-[#8B75E8]">AI</span>
      </p>
    </div>
  );
}

// Six custom feature icons matching the reference image shapes & colors
const FeatureIcons = {
  medicine: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" aria-hidden="true">
      <g transform="rotate(-45 12 12)">
        <rect x="3.5" y="7.5" width="17" height="9" rx="4.5" fill="#1C9BF0" />
        <path d="M12 7.5H16a4.5 4.5 0 0 1 0 9H12V7.5Z" fill="#6ECBFB" />
        <rect x="6" y="9.2" width="4.5" height="1.5" rx="0.75" fill="#FFFFFF" opacity="0.55" />
      </g>
    </svg>
  ),
  expiry: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="8.5" stroke="#7E64E2" strokeWidth="2.1" />
      <path d="M12 7.5V12L15 13.8" stroke="#7E64E2" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  ),
  blood: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" aria-hidden="true">
      <path
        d="M12 3.2C12 3.2 5.8 10.1 5.8 14.3a6.2 6.2 0 1 0 12.4 0C18.2 10.1 12 3.2 12 3.2Z"
        fill="#E52E5B"
      />
      <path
        d="M9.6 15.2a2.6 2.6 0 0 0 2.1 2.4"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinecap="round"
        opacity="0.65"
        fill="none"
      />
    </svg>
  ),
  hospital: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" aria-hidden="true">
      <rect x="7" y="4.5" width="10" height="15" rx="1.2" fill="#4C93E8" />
      <rect x="3" y="9.5" width="4.5" height="10" rx="0.9" fill="#8CC1FA" />
      <rect x="16.5" y="9.5" width="4.5" height="10" rx="0.9" fill="#8CC1FA" />
      <path d="M12 7.2V11.2M10 9.2H14" stroke="#FFFFFF" strokeWidth="1.7" strokeLinecap="round" />
      <rect x="10.4" y="14.5" width="3.2" height="5" rx="0.5" fill="#DCEEFF" />
      <rect x="4.5" y="12" width="1.6" height="1.6" rx="0.3" fill="#FFFFFF" opacity="0.85" />
      <rect x="4.5" y="15" width="1.6" height="1.6" rx="0.3" fill="#FFFFFF" opacity="0.85" />
      <rect x="17.9" y="12" width="1.6" height="1.6" rx="0.3" fill="#FFFFFF" opacity="0.85" />
      <rect x="17.9" y="15" width="1.6" height="1.6" rx="0.3" fill="#FFFFFF" opacity="0.85" />
    </svg>
  ),
  exchange: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" fill="none" aria-hidden="true">
      <path
        d="M5 9.2H18.2M18.2 9.2L14.8 5.8M18.2 9.2L14.8 12.6"
        stroke="#0BC4B0"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M19 15H5.8M5.8 15L9.2 11.6M5.8 15L9.2 18.4"
        stroke="#0BC4B0"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  analytics: (
    <svg viewBox="0 0 24 24" className="h-[19px] w-[19px]" aria-hidden="true">
      <rect x="4.5" y="12.5" width="3.6" height="6.8" rx="1.2" fill="#8D73E8" />
      <rect x="10.2" y="8.2" width="3.6" height="11.1" rx="1.2" fill="#7C62DF" />
      <rect x="15.9" y="4.7" width="3.6" height="14.6" rx="1.2" fill="#6E52D6" />
    </svg>
  ),
};

const FEATURES = [
  { key: "medicine", bg: "#E3F4FE", label: "Medicine\nInventory" },
  { key: "expiry", bg: "#EEE9FE", label: "Expiry Prevention" },
  { key: "blood", bg: "#FCE7EE", label: "Blood Inventory" },
  { key: "hospital", bg: "#E3F1FE", label: "Multi-Hospital\nManagement" },
  { key: "exchange", bg: "#E2FAF6", label: "Resource Exchange" },
  { key: "analytics", bg: "#EEE9FE", label: "Smart Analytics" },
];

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
    <div className="grid min-h-screen w-full lg:grid-cols-[1.37fr_1fr]">
      {/* ================= LEFT HERO PANEL (matches reference ~57.8%) ================= */}
      <div className="relative hidden flex-col justify-between overflow-hidden border-r border-[#EAE6F5] bg-[#F2ECFE] lg:flex">
        {/* Soft-focus pharmacy & medicine bottle background artwork */}
        <img
          src={loginHeroBg}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-right-bottom"
        />

        {/* Pastel lavender / blush pink / ice-blue atmospheric wash */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "linear-gradient(118deg, rgba(240,232,255,0.92) 0%, rgba(252,238,247,0.78) 32%, rgba(235,244,255,0.28) 62%, rgba(224,236,255,0.12) 100%)",
          }}
        />

        {/* Top-right sweeping lavender-blue organic curve on left panel */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 520"
          preserveAspectRatio="none"
          className="pointer-events-none absolute right-0 top-0 h-[55%] w-[68%]"
        >
          <defs>
            <linearGradient id="lhTopArc" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#DDD5FF" stopOpacity="0.65" />
              <stop offset="55%" stopColor="#E4ECFF" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#D7EAFE" stopOpacity="0.18" />
            </linearGradient>
          </defs>
          <path
            d="M800 0 L150 0 C220 140 370 250 560 220 C670 205 745 140 800 60 Z"
            fill="url(#lhTopArc)"
          />
          <path
            d="M800 0 L340 0 C410 90 560 155 800 120 Z"
            fill="#C7DBFD"
            fillOpacity="0.42"
          />
        </svg>

        {/* Bottom flowing pastel ice-blue & lavender waves */}
        <svg
          aria-hidden="true"
          viewBox="0 0 900 220"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[170px] w-full"
        >
          <defs>
            <linearGradient id="lhWaveIce" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#CFEBFA" stopOpacity="0.88" />
              <stop offset="60%" stopColor="#DCEFFB" stopOpacity="0.72" />
              <stop offset="100%" stopColor="#EAE6FE" stopOpacity="0.55" />
            </linearGradient>
            <linearGradient id="lhWaveLav" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#DDD3FD" stopOpacity="0.72" />
              <stop offset="55%" stopColor="#C8B9FA" stopOpacity="0.86" />
              <stop offset="100%" stopColor="#B5A3F7" stopOpacity="0.92" />
            </linearGradient>
          </defs>
          <path
            d="M0 105 C180 80 340 165 560 155 C720 148 820 110 900 85 L900 220 L0 220 Z"
            fill="url(#lhWaveIce)"
          />
          <path
            d="M360 220 C520 170 675 112 900 32 L900 220 Z"
            fill="url(#lhWaveLav)"
          />
        </svg>

        {/* Main Left Content */}
        <div className="relative z-10 px-10 pt-10 xl:px-14 xl:pt-12">
          <BrandLogo />

          <div className="mt-12 xl:mt-14">
            <h1 className="max-w-[540px] text-[38px] font-extrabold leading-[1.1] tracking-[-0.03em] text-[#1A1B3B] xl:text-[46px]">
              The right medicine
              <br />
              reaches the right place.
            </h1>

            <p className="mt-4 max-w-[430px] text-[16px] leading-[1.48] text-[#5B5E78] xl:text-[17.5px]">
              Smart inventory, expiry alerts and seamless coordination for better healthcare.
            </p>

            {/* Six Frosted Feature Cards (exact 2×3 layout) */}
            <div className="mt-7 grid max-w-[446px] grid-cols-2 gap-3.5">
              {FEATURES.map((item) => (
                <div
                  key={item.key}
                  className="flex min-h-[58px] items-center gap-3 rounded-[16px] border border-white/95 bg-white/86 px-3.5 py-2.5 backdrop-blur-md"
                  style={{
                    boxShadow: "0 10px 26px -14px rgba(92, 82, 175, 0.24)",
                  }}
                >
                  <div
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                    style={{ backgroundColor: item.bg }}
                  >
                    {FeatureIcons[item.key]}
                  </div>
                  <span className="whitespace-pre-line text-[13px] font-semibold leading-[1.22] text-[#28294A]">
                    {item.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Bottom-left Security Line */}
        <div className="relative z-10 px-10 pb-7 xl:px-14 xl:pb-8">
          <p className="flex items-center gap-2 text-[12.5px] font-medium text-[#535574]">
            <svg viewBox="0 0 24 24" className="h-[17px] w-[17px] shrink-0" aria-hidden="true">
              <path
                d="M12 2.5L4.5 5.6V11.2C4.5 16.2 7.7 20.6 12 22C16.3 20.6 19.5 16.2 19.5 11.2V5.6L12 2.5Z"
                fill="#7D6AE8"
              />
              <path
                d="M9 12.1L11.1 14.2L15.2 9.9"
                stroke="#FFFFFF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                fill="none"
              />
            </svg>
            <span>Role-based access · Two-factor verification · Batch-wise audit trail</span>
          </p>
        </div>
      </div>

      {/* ================= RIGHT AUTH PANEL (matches reference ~42.2%) ================= */}
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-white px-5 py-10 sm:px-10 lg:px-12">
        {/* Right-panel subtle top-right & bottom-right pastel circles / waves */}
        <svg
          aria-hidden="true"
          viewBox="0 0 500 500"
          className="pointer-events-none absolute -right-12 -top-10 h-[360px] w-[360px] sm:h-[420px] sm:w-[420px]"
        >
          <defs>
            <linearGradient id="rtTopBlue" x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#E6F4FF" stopOpacity="0.88" />
              <stop offset="100%" stopColor="#E9E4FF" stopOpacity="0.65" />
            </linearGradient>
          </defs>
          <circle cx="310" cy="145" r="205" fill="url(#rtTopBlue)" />
          <circle cx="375" cy="95" r="145" fill="#DCEEFF" fillOpacity="0.55" />
          <circle cx="430" cy="215" r="120" fill="#E6E0FE" fillOpacity="0.45" />
        </svg>

        <svg
          aria-hidden="true"
          viewBox="0 0 600 280"
          preserveAspectRatio="none"
          className="pointer-events-none absolute bottom-0 right-0 h-[190px] w-[92%] sm:h-[220px]"
        >
          <defs>
            <linearGradient id="rtBotLav" x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#F2EEFF" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#DAEAFE" stopOpacity="0.8" />
            </linearGradient>
          </defs>
          <path
            d="M0 280 C95 190 220 120 400 135 C490 142 545 105 600 55 L600 280 Z"
            fill="url(#rtBotLav)"
          />
          <path
            d="M150 280 C250 185 385 110 600 115 L600 280 Z"
            fill="#CBDDFD"
            fillOpacity="0.55"
          />
        </svg>

        <div className="relative z-10 w-full max-w-[392px]">
          {/* Mobile / Tablet brand header (hidden on lg desktop split) */}
          <div className="mb-8 lg:hidden">
            <BrandLogo compact />
          </div>

          {/* ---------------- 1. CREDENTIALS FORM ---------------- */}
          {mode === "credentials" && (
            <form onSubmit={submitCredentials} noValidate>
              <h2 className="text-[34px] font-extrabold leading-tight tracking-[-0.025em] text-[#1A1B3B] sm:text-[36px]">
                Sign in
              </h2>
              <p className="mb-7 mt-1.5 text-[13.5px] text-[#666882]">
                Enter your credentials to receive a 2FA verification code.
              </p>

              <div className="space-y-4">
                {/* Email */}
                <div>
                  <label
                    htmlFor="login-email"
                    className="mb-1.5 block text-[13.5px] font-bold text-[#1E1F3F]"
                  >
                    Email
                  </label>
                  <div className="relative">
                    <Mail
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#6F718B]"
                      strokeWidth={1.9}
                    />
                    <input
                      id="login-email"
                      type="email"
                      autoComplete="username"
                      placeholder="you@hospital.com"
                      value={form.email}
                      onChange={(e) => {
                        setForm({ ...form, email: e.target.value });
                        if (errors.email) setErrors({ ...errors, email: "" });
                      }}
                      className={`h-[46px] w-full rounded-[11px] border bg-white pl-11 pr-4 text-[14.5px] text-[#1E1F3F] placeholder:text-[#9A9CB3] transition focus:outline-none focus:ring-2 ${
                        errors.email
                          ? "border-danger-500 focus:border-danger-500 focus:ring-danger-100"
                          : "border-[#DDDCE8] hover:border-[#C9C1F2] focus:border-[#8B75E8] focus:ring-[#EDE7FE]"
                      }`}
                    />
                  </div>
                  {errors.email && (
                    <p className="mt-1 text-xs font-medium text-danger-600">
                      {errors.email}
                    </p>
                  )}
                </div>

                {/* Password */}
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label
                      htmlFor="login-password"
                      className="text-[13.5px] font-bold text-[#1E1F3F]"
                    >
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotEmail(form.email);
                        setForgotSent(false);
                        setMode("forgot");
                      }}
                      className="text-[13px] font-semibold text-[#7A62E0] transition hover:text-[#5C44C7]"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <Lock
                      className="pointer-events-none absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-[#6F718B]"
                      strokeWidth={1.9}
                    />
                    <input
                      id="login-password"
                      type={show ? "text" : "password"}
                      autoComplete="current-password"
                      placeholder="Enter your password"
                      value={form.password}
                      onChange={(e) => {
                        setForm({ ...form, password: e.target.value });
                        if (errors.password) setErrors({ ...errors, password: "" });
                      }}
                      className={`h-[46px] w-full rounded-[11px] border bg-white pl-11 pr-11 text-[14.5px] text-[#1E1F3F] placeholder:text-[#9A9CB3] transition focus:outline-none focus:ring-2 ${
                        errors.password
                          ? "border-danger-500 focus:border-danger-500 focus:ring-danger-100"
                          : "border-[#DDDCE8] hover:border-[#C9C1F2] focus:border-[#8B75E8] focus:ring-[#EDE7FE]"
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setShow(!show)}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#6F718B] transition hover:text-[#28283D]"
                      aria-label={show ? "Hide password" : "Show password"}
                    >
                      {show ? (
                        <EyeOff className="h-[18px] w-[18px]" strokeWidth={1.9} />
                      ) : (
                        <Eye className="h-[18px] w-[18px]" strokeWidth={1.9} />
                      )}
                    </button>
                  </div>
                  {errors.password && (
                    <p className="mt-1 text-xs font-medium text-danger-600">
                      {errors.password}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="mt-6 flex h-[46px] w-full items-center justify-center gap-2 rounded-[11px] text-[15px] font-semibold text-white transition duration-150 hover:brightness-[1.04] active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60"
                style={{
                  background: "linear-gradient(90deg, #9883F2 0%, #8373E8 100%)",
                  boxShadow: "0 10px 22px -10px rgba(122, 98, 224, 0.58)",
                }}
              >
                {busy ? (
                  <Spinner className="h-4 w-4 text-white" />
                ) : (
                  <>
                    Continue <ArrowRight className="h-4 w-4" strokeWidth={2.2} />
                  </>
                )}
              </button>

              <div className="mt-7 rounded-[13px] border border-dashed border-[#DFDCEA] bg-[#FAF9FD]/85 p-4 backdrop-blur-sm">
                <p className="mb-3 text-[12.5px] font-medium text-[#6C6E85]">
                  Demo accounts (from seed data)
                </p>
                <button
                  type="button"
                  className="inline-flex items-center gap-2 rounded-full border border-[#E5E3F0] bg-white px-4 py-2 text-[13px] font-semibold text-[#2B2C48] transition hover:border-[#CFC4F7] hover:bg-[#F5F2FF]"
                  style={{
                    boxShadow: "0 2px 8px -3px rgba(40, 40, 61, 0.09)",
                  }}
                  onClick={() => {
                    setForm({
                      email: "superadmin@medstock.com",
                      password: "Super@123",
                    });
                    setErrors({});
                  }}
                >
                  <User className="h-3.5 w-3.5 fill-[#6E6B94] text-[#6E6B94]" />
                  Fill Super Admin (Direct)
                </button>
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
                  className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-[#666882] hover:text-[#1A1B3B]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-lavender-50 text-brand-600 ring-1 ring-inset ring-lavender-200">
                  <KeyRound className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-[#1A1B3B]">
                  Enter verification code
                </h2>
                <p className="mt-1 text-sm text-[#666882]">
                  We sent an authentication code to{" "}
                  <strong className="text-[#1A1B3B]">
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
                  className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-[#666882] hover:text-[#1A1B3B]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-ice-50 text-info-600 ring-1 ring-inset ring-ice-200">
                  <Smartphone className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-[#1A1B3B]">
                  {totpData.useRecovery ? "Use backup recovery code" : "Google Authenticator"}
                </h2>
                <p className="mt-1 text-sm text-[#666882]">
                  {totpData.useRecovery ? (
                    <>
                      Enter a one-time backup recovery code for{" "}
                      <strong className="text-[#1A1B3B]">{totpData.maskedEmail}</strong>.
                    </>
                  ) : (
                    <>
                      Open Google Authenticator and enter the 6-digit code for{" "}
                      <strong className="text-[#1A1B3B]">{totpData.maskedEmail}</strong>.
                    </>
                  )}
                </p>
              </div>

              {!totpData.useRecovery ? (
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="totp-code-input" className="text-xs font-semibold text-[#1E1F3F]">
                      6-digit Authenticator Code
                    </label>
                    <span className="text-xs font-medium text-[#666882]">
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
                      <label htmlFor="totp-recovery-input" className="text-xs font-semibold text-[#1E1F3F]">
                        One-Time Backup Recovery Code
                      </label>
                      <span className="text-xs font-medium text-[#666882]">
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
                  <div className="rounded-xl border border-warning-200 bg-warning-50 p-3 text-xs text-warning-700">
                    Each recovery code works once. If you lost both your device and backup codes, contact your Hospital Administrator to reset 2FA for your account.
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy || totpTimeLeft <= 0}
                className="flex h-[46px] w-full items-center justify-center rounded-[11px] text-[15px] font-semibold text-white transition hover:brightness-[1.04] disabled:opacity-60"
                style={{
                  background: "linear-gradient(90deg, #9883F2 0%, #8373E8 100%)",
                  boxShadow: "0 10px 22px -10px rgba(122, 98, 224, 0.58)",
                }}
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
                  className="text-xs font-semibold text-[#7A62E0] hover:text-[#5C44C7] hover:underline"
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
                  className="mb-4 flex items-center gap-1.5 text-xs font-semibold text-[#666882] hover:text-[#1A1B3B]"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
                </button>
                <div className="mb-2 inline-flex h-10 w-10 items-center justify-center rounded-full bg-lavender-50 text-brand-600 ring-1 ring-inset ring-lavender-200">
                  <Mail className="h-5 w-5" />
                </div>
                <h2 className="text-2xl font-extrabold text-[#1A1B3B]">
                  Reset password
                </h2>
                <p className="mt-1 text-sm text-[#666882]">
                  Enter your account email to receive a secure, time-limited
                  reset link.
                </p>
              </div>

              {forgotSent ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-ice-200 bg-ice-50 p-4 text-sm text-teal-900">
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
                    className="flex h-[46px] w-full items-center justify-center rounded-[11px] text-[15px] font-semibold text-white transition hover:brightness-[1.04]"
                    style={{
                      background: "linear-gradient(90deg, #9883F2 0%, #8373E8 100%)",
                      boxShadow: "0 10px 22px -10px rgba(122, 98, 224, 0.58)",
                    }}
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
                    className="flex h-[46px] w-full items-center justify-center rounded-[11px] text-[15px] font-semibold text-white transition hover:brightness-[1.04] disabled:opacity-60"
                    style={{
                      background: "linear-gradient(90deg, #9883F2 0%, #8373E8 100%)",
                      boxShadow: "0 10px 22px -10px rgba(122, 98, 224, 0.58)",
                    }}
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
