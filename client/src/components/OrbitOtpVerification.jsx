import { useState, useRef, useEffect, useCallback } from 'react';
import { CheckCircle2, AlertCircle, RefreshCw, Lock } from 'lucide-react';
import { Spinner } from './ui';

/**
 * OrbitOtpVerification
 *
 * 4 OTP input boxes arranged in a single horizontal row with a circular orbit animation.
 * Features:
 *  - Slowed 2.6s visible circular orbit (450 degrees / one and a quarter turns)
 *  - 4 OTP boxes visibly travel along the central orbital ring
 *  - Settle smoothly into a compact verified tile with subtle scale and glow effect
 *  - Short pause in neutral verifying state before showing green
 *  - Never shows green before actual backend confirmation
 *  - On success: displays "OTP Verified Successfully!", green checkmark animation,
 *    and remains visible for 1.8 seconds before transitioning to the dashboard
 *  - On error: displays subtle red state with shake and message, then resets for retry
 *  - Prevents repeated animation triggers and respects reduced motion settings
 */
export default function OrbitOtpVerification({
  onVerify,
  onResend,
  onCancel,
  timeLeft = 300,
  resendCooldown = 0,
  maskedEmail = '',
  isBusy = false,
  successTitle = 'OTP Verified Successfully!',
  successSubtitle = 'Authentication Confirmed • Opening Dashboard',
}) {
  const [digits, setDigits] = useState(['', '', '', '']);
  const [animState, setAnimState] = useState('idle'); // 'idle' | 'orbiting' | 'settled' | 'verified' | 'error'
  const [errorMessage, setErrorMessage] = useState('');
  const [focusedIndex, setFocusedIndex] = useState(0);

  const inputRefs = [useRef(null), useRef(null), useRef(null), useRef(null)];
  const isTriggeredRef = useRef(false);

  // Focus appropriate input on mount or when returning to idle
  useEffect(() => {
    if (animState === 'idle') {
      const firstEmpty = digits.findIndex((d) => !d);
      const target = firstEmpty === -1 ? 0 : firstEmpty;
      inputRefs[target]?.current?.focus();
    }
  }, [animState]);

  // Handle single digit input
  const handleDigitChange = (index, value) => {
    if (animState !== 'idle' || isBusy || isTriggeredRef.current) return;

    const cleaned = value.replace(/\D/g, '');
    if (!cleaned) {
      const nextDigits = [...digits];
      nextDigits[index] = '';
      setDigits(nextDigits);
      return;
    }

    const char = cleaned.slice(-1);
    const nextDigits = [...digits];
    nextDigits[index] = char;
    setDigits(nextDigits);

    // Auto-focus next box if not on the last box
    if (index < 3) {
      inputRefs[index + 1]?.current?.focus();
      setFocusedIndex(index + 1);
    } else {
      // 4th digit entered: check if all 4 digits are filled
      const fullCode = nextDigits.join('');
      if (fullCode.length === 4) {
        triggerOrbitVerification(fullCode);
      }
    }
  };

  // Handle keyboard navigation (Backspace, Left/Right arrows)
  const handleKeyDown = (index, e) => {
    if (animState !== 'idle' || isBusy || isTriggeredRef.current) return;

    if (e.key === 'Backspace') {
      if (!digits[index] && index > 0) {
        e.preventDefault();
        const nextDigits = [...digits];
        nextDigits[index - 1] = '';
        setDigits(nextDigits);
        inputRefs[index - 1]?.current?.focus();
        setFocusedIndex(index - 1);
      } else {
        const nextDigits = [...digits];
        nextDigits[index] = '';
        setDigits(nextDigits);
      }
    } else if (e.key === 'ArrowLeft' && index > 0) {
      e.preventDefault();
      inputRefs[index - 1]?.current?.focus();
      setFocusedIndex(index - 1);
    } else if (e.key === 'ArrowRight' && index < 3) {
      e.preventDefault();
      inputRefs[index + 1]?.current?.focus();
      setFocusedIndex(index + 1);
    }
  };

  // Handle pasting full 4-digit code
  const handlePaste = (e) => {
    if (animState !== 'idle' || isBusy || isTriggeredRef.current) return;
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 4);
    if (!pasted) return;

    const nextDigits = ['', '', '', ''];
    for (let i = 0; i < pasted.length; i++) {
      nextDigits[i] = pasted[i];
    }
    setDigits(nextDigits);

    if (pasted.length === 4) {
      triggerOrbitVerification(pasted);
    } else {
      const nextIndex = Math.min(pasted.length, 3);
      inputRefs[nextIndex]?.current?.focus();
      setFocusedIndex(nextIndex);
    }
  };

  // Trigger the 2.6s circular orbit, short settle pause, and backend verification
  const triggerOrbitVerification = useCallback(
    async (code) => {
      if (isTriggeredRef.current) return;
      isTriggeredRef.current = true;
      setErrorMessage('');
      setAnimState('orbiting');

      // Constants for controlled cinematic pacing
      const ORBIT_DURATION_MS = 2600; // Visible 450deg rotation
      const SETTLE_PAUSE_MS = 450;    // Short pause after settling into compact tile
      const SUCCESS_DISPLAY_MS = 1800; // Success message visible for ~1.8s before dashboard

      // Start the orbit timing
      const orbitPromise = new Promise((resolve) => setTimeout(resolve, ORBIT_DURATION_MS));

      // In parallel, start real backend verification
      let verifyResult = null;
      let verifyError = null;

      try {
        verifyResult = await onVerify(code);
      } catch (err) {
        verifyError = err;
      }

      // 1. Wait for the 2.6s 450-degree orbit to finish
      await orbitPromise;

      // 2. Settle into the compact tile with subtle scale and glow effect
      setAnimState('settled');

      // 3. Short deliberate pause in neutral state before revealing outcome
      await new Promise((resolve) => setTimeout(resolve, SETTLE_PAUSE_MS));

      // 4. Handle outcome: Error or Verified
      if (verifyError || !verifyResult) {
        // Subtle red error state - Never show green on failure!
        setAnimState('error');
        setErrorMessage(
          verifyError?.response?.data?.message ||
            verifyError?.message ||
            'Incorrect verification code. Please try again.'
        );

        // Allow retry after 1.5 seconds
        setTimeout(() => {
          isTriggeredRef.current = false;
          setDigits(['', '', '', '']);
          setAnimState('idle');
          setFocusedIndex(0);
        }, 1500);
      } else {
        // Backend confirmed! Transition to clean green verified state
        setAnimState('verified');

        // Keep the green verified state visible for 1.8 seconds before committing navigation
        setTimeout(async () => {
          if (verifyResult?.commit) {
            await verifyResult.commit();
          }
        }, SUCCESS_DISPLAY_MS);
      }
    },
    [onVerify]
  );

  const formatTimer = (sec) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}:${s < 10 ? '0' : ''}${s}`;
  };

  const isExpired = timeLeft <= 0;

  return (
    <div className="w-full select-none" role="region" aria-label="Two-factor authentication code">
      {/* Visual Hub & Orbit Arena */}
      <div className="relative flex min-h-[170px] w-full items-center justify-center py-6 overflow-visible">
        {/* Orbital Center Hub Guide Ring (visibly tracks the circular orbit) */}
        <div
          className={`pointer-events-none absolute h-[112px] w-[112px] rounded-full border-2 border-dashed border-teal-500/35 transition-opacity duration-500 ${
            animState === 'orbiting' ? 'opacity-100 animate-orbit-ring' : 'opacity-0'
          }`}
          style={{ transformOrigin: 'center center' }}
        />

        {/* ---------------- 1. ORBITAL ROTATION WRAPPER ---------------- */}
        <div
          className={`relative flex items-center justify-center ${
            animState === 'orbiting' ? 'orbit-hub-animating' : ''
          }`}
          style={{
            transformOrigin: 'center center',
            width: '260px',
            height: '64px',
          }}
        >
          {/* 4 Discrete Boxes */}
          {[0, 1, 2, 3].map((idx) => {
            const digit = digits[idx];
            const isFilled = digit !== '';
            const isCurrent = focusedIndex === idx && animState === 'idle';

            // Static horizontal positions relative to center: -96px, -32px, +32px, +96px
            const staticX = (idx - 1.5) * 64;

            let animClass = '';
            if (animState === 'orbiting') {
              animClass = `orbit-box-${idx}`;
            }

            return (
              <div
                key={idx}
                className={`absolute top-0 flex h-16 w-14 items-center justify-center rounded-2xl border transition-all duration-200 ${
                  animState === 'idle'
                    ? isCurrent
                      ? 'border-brand-600 bg-white ring-2 ring-brand-100 shadow-md scale-105'
                      : isFilled
                      ? 'border-ink-300 bg-white shadow-sm'
                      : 'border-ink-200 bg-ink-50/70 hover:border-ink-300'
                    : 'border-teal-500/60 bg-white/95 shadow-md'
                } ${animClass}`}
                style={{
                  left: 'calc(50% - 28px)',
                  transform:
                    animState === 'idle'
                      ? `translate3d(${staticX}px, 0, 0)`
                      : undefined,
                  transformOrigin: 'center center',
                  willChange: 'transform, opacity',
                  visibility:
                    animState === 'settled' || animState === 'verified' ? 'hidden' : 'visible',
                }}
                onClick={() => {
                  if (animState === 'idle' && !isExpired) {
                    inputRefs[idx]?.current?.focus();
                  }
                }}
              >
                {/* During orbit, digit remains crisply visible inside the traveling orb */}
                {animState === 'orbiting' ? (
                  <span className="font-mono text-xl font-black text-ink-900 pointer-events-none select-none">
                    {digit || '•'}
                  </span>
                ) : (
                  <input
                    ref={inputRefs[idx]}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={1}
                    disabled={animState !== 'idle' || isExpired || isBusy}
                    value={digit}
                    onChange={(e) => handleDigitChange(idx, e.target.value)}
                    onKeyDown={(e) => handleKeyDown(idx, e)}
                    onPaste={handlePaste}
                    onFocus={() => setFocusedIndex(idx)}
                    aria-label={`OTP Digit ${idx + 1} of 4`}
                    className="h-full w-full bg-transparent text-center font-mono text-2xl font-black text-ink-900 outline-none caret-brand-600"
                  />
                )}
              </div>
            );
          })}
        </div>

        {/* ---------------- 2. COMPACT VERIFIED OTP TILE ---------------- */}
        {(animState === 'settled' || animState === 'verified' || animState === 'error') && (
          <div
            className={`absolute z-20 flex items-center gap-3.5 rounded-2xl border px-5 py-3.5 transition-all duration-300 ${
              animState === 'verified'
                ? 'border-emerald-500 bg-emerald-50/95 text-emerald-950 shadow-emerald-200/50 ring-2 ring-emerald-500/20 animate-verified-pop'
                : animState === 'error'
                ? 'border-red-400 bg-red-50/95 text-red-950 shadow-red-100 ring-2 ring-red-400/20 animate-orbit-shake'
                : 'border-ink-200 bg-white text-ink-800 animate-compact-tile-in'
            }`}
            style={{ transformOrigin: 'center center' }}
            role="status"
            aria-live="polite"
          >
            {animState === 'verified' ? (
              <>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-md animate-checkmark-draw">
                  <CheckCircle2 className="h-6 w-6 stroke-[2.5]" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-extrabold text-emerald-950">
                    {successTitle}
                  </p>
                  <p className="text-xs font-semibold text-emerald-700">
                    {successSubtitle}
                  </p>
                </div>
              </>
            ) : animState === 'error' ? (
              <>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-red-600 text-white shadow-md">
                  <AlertCircle className="h-6 w-6" />
                </div>
                <div className="text-left">
                  <p className="text-sm font-extrabold text-red-950">
                    Verification Failed
                  </p>
                  <p className="text-xs font-semibold text-red-700">
                    Incorrect verification code. Please try again.
                  </p>
                </div>
              </>
            ) : (
              <>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-ink-100 text-ink-700">
                  <Spinner className="h-5 w-5 text-ink-700" />
                </div>
                <div className="text-left">
                  <div className="flex items-center gap-1.5 font-mono text-xs font-extrabold tracking-widest text-ink-600">
                    <span>●</span>
                    <span>●</span>
                    <span>●</span>
                    <span>●</span>
                  </div>
                  <p className="text-xs font-bold text-ink-800">
                    Verifying Credentials…
                  </p>
                </div>
              </>
            )}
          </div>
        )}
      </div>

      {/* Error Message Details Display */}
      {errorMessage && animState === 'idle' && (
        <div className="mt-2 flex items-center justify-center gap-1.5 text-center text-xs font-medium text-red-600 animate-in fade-in">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Expiry Timer & Security Badges */}
      <div className="mt-3 flex items-center justify-between text-xs text-ink-500">
        <span className="flex items-center gap-1.5">
          <Lock className="h-3 w-3 text-ink-400" />
          <span>Expires in:</span>
          <strong className={timeLeft < 60 ? 'font-bold text-red-600' : 'font-semibold text-ink-700'}>
            {formatTimer(timeLeft)}
          </strong>
        </span>
        <span className="rounded bg-ink-100/70 px-1.5 py-0.5 text-[11px] font-medium text-ink-600">
          Single-use 4-digit code
        </span>
      </div>

      {/* Resend & Actions */}
      <div className={`mt-5 pt-2 flex items-center ${onCancel ? 'justify-between' : 'justify-center'}`}>
        <button
          type="button"
          onClick={() => {
            if (resendCooldown <= 0 && !isBusy && animState !== 'orbiting') {
              setDigits(['', '', '', '']);
              setErrorMessage('');
              isTriggeredRef.current = false;
              setAnimState('idle');
              onResend();
            }
          }}
          disabled={resendCooldown > 0 || isBusy || animState === 'orbiting'}
          className={`inline-flex items-center gap-1.5 text-xs font-semibold transition ${
            resendCooldown > 0 || animState === 'orbiting'
              ? 'cursor-not-allowed text-ink-400'
              : 'text-brand-600 hover:text-brand-800'
          }`}
        >
          <RefreshCw className={`h-3 w-3 ${isBusy ? 'animate-spin' : ''}`} />
          {resendCooldown > 0
            ? `Resend code in ${resendCooldown}s`
            : 'Resend verification code'}
        </button>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={animState === 'orbiting' || animState === 'verified'}
            className="text-xs text-ink-500 hover:text-ink-800 transition disabled:opacity-40"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
