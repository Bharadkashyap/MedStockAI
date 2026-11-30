import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import Hospital from '../models/Hospital.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { sendOtpEmail, sendPasswordResetEmail, sendSecurityAlertEmail, sendPasswordChangeOtpEmail } from '../services/emailService.js';

const signToken = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '7d' });

export const publicUser = (u) => ({
  _id: u._id,
  name: u.name,
  email: u.email,
  role: u.role,
  phone: u.phone,
  department: u.department,
  lastLoginAt: u.lastLoginAt,
  emailPreferences: u.emailPreferences,
  hospital:
    u.hospital && u.hospital.name
      ? {
          _id: u.hospital._id,
          name: u.hospital.name,
          code: u.hospital.code,
          status: u.hospital.status,
          statusReason: u.hospital.statusReason,
          type: u.hospital.type,
          registrationNumber: u.hospital.registrationNumber,
          address: u.hospital.address,
          city: u.hospital.city,
          state: u.hospital.state,
          pincode: u.hospital.pincode,
          phone: u.hospital.phone,
          email: u.hospital.email,
          hasBloodBank: u.hospital.hasBloodBank,
          approvedAt: u.hospital.approvedAt,
        }
      : u.hospital || null,
});

function maskEmail(email) {
  if (!email || !email.includes('@')) return email;
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local.slice(0, 2)}***${local.slice(-1)}@${domain}`;
}

// ------------------------------------------------------------------------------------------------ 1. LOGIN (Stage 1: Credentials -> Email OTP)
export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const normalizedEmail = String(email || '').toLowerCase().trim();

  const user = await User.findOne({ email: normalizedEmail })
    .select('+password +loginOtp.lastSentAt')
    .populate('hospital', 'name code status statusReason');

  if (!user || !(await user.matchPassword(password))) {
    audit(req, 'auth.failed_login', { summary: `Failed login attempt for ${normalizedEmail}` });
    throw new AppError('Incorrect email or password', 401);
  }

  if (!user.isActive) {
    throw new AppError('This account has been disabled. Contact your hospital administrator.', 403);
  }

  if (user.isEmailVerified === false) {
    throw new AppError('Please verify your email address before logging in.', 403);
  }

  if (user.role !== ROLES.SUPER_ADMIN && user.hospital?.status !== 'approved') {
    const st = user.hospital?.status || 'unknown';
    const msg =
      st === 'pending'
        ? 'Your hospital registration is waiting for Super Admin approval.'
        : st === 'rejected'
        ? 'Your hospital registration was rejected.'
        : `Your hospital is ${st}. Contact the system administrator.`;
    throw new AppError(msg, 403);
  }

  // Super Admin does not require OTP - authenticate directly
  if (user.role === ROLES.SUPER_ADMIN) {
    user.lastLoginAt = new Date();
    user.loginOtp = undefined;
    await user.save();

    audit(req, 'auth.login', {
      entity: 'User',
      id: user._id,
      summary: `Super Admin ${user.name} logged in directly without OTP`,
    });

    const token = signToken(user._id);
    return ok(res, {
      otpRequired: false,
      token,
      user: publicUser(user),
    });
  }

  // Generate a cryptographically secure 4-digit OTP (supports 4 or 6 digits)
  const rawOtp = crypto.randomInt(1000, 10000).toString();
  const codeHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

  user.loginOtp = {
    codeHash,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5-minute expiry
    attempts: 0,
    lastSentAt: new Date(),
  };
  await user.save();

  // Send OTP email (never leaks rawOtp into logs or API responses)
  await sendOtpEmail({
    user,
    otpCode: rawOtp,
    hospitalName: user.hospital?.name,
  });

  // Issue temporary token for the OTP stage (cannot be used for protected resources)
  const tempToken = jwt.sign(
    { id: user._id, type: 'otp_pending', email: user.email },
    process.env.JWT_SECRET,
    { expiresIn: '10m' }
  );

  audit(req, 'auth.otp_sent', {
    entity: 'User',
    id: user._id,
    hospital: user.hospital?._id,
    summary: `Login OTP sent to ${user.email}`,
  });

  ok(
    res,
    {
      otpRequired: true,
      tempToken,
      email: maskEmail(user.email),
      expiresIn: 300,
      resendCooldown: 60,
    },
    'A verification code has been sent to your registered email.'
  );
});

// ------------------------------------------------------------------------------------------------ 2. VERIFY OTP (Stage 2: Verification -> Session JWT)
export const verifyOtp = asyncHandler(async (req, res) => {
  const { tempToken, otp, email } = req.body;
  const cleanOtp = String(otp || '').trim();
  if (!cleanOtp || (cleanOtp.length !== 4 && cleanOtp.length !== 6)) {
    throw new AppError('Enter the complete verification code', 400);
  }

  let userId = null;
  if (tempToken) {
    try {
      const decoded = jwt.verify(tempToken, process.env.JWT_SECRET);
      userId = decoded.id;
    } catch {
      throw new AppError('Your verification session has expired. Please sign in again.', 401);
    }
  }

  const query = userId
    ? { _id: userId }
    : { email: String(email || '').toLowerCase().trim() };

  const user = await User.findOne(query)
    .select('+loginOtp.codeHash +loginOtp.expiresAt +loginOtp.attempts +loginOtp.lastSentAt')
    .populate('hospital', 'name code status statusReason');

  if (!user) throw new AppError('User not found. Please sign in again.', 401);
  if (!user.isActive) throw new AppError('This account has been disabled.', 403);

  if (!user.loginOtp?.codeHash || !user.loginOtp?.expiresAt) {
    throw new AppError('No verification code requested or already verified. Please sign in again.', 400);
  }

  // Check 5-minute expiration
  if (Date.now() > new Date(user.loginOtp.expiresAt).getTime()) {
    user.loginOtp = undefined;
    await user.save();
    throw new AppError('Verification code has expired. Please request a new code.', 400);
  }

  // Check attempt limits (max 5)
  if (user.loginOtp.attempts >= 5) {
    user.loginOtp = undefined;
    await user.save();
    sendSecurityAlertEmail({
      user,
      alertType: 'otp_failed_limit',
      details: 'Exceeded maximum verification attempts during sign-in.',
      req,
    }).catch(() => {});
    throw new AppError('Too many failed attempts. For security, please sign in again.', 429);
  }

  // Single-use verification via SHA-256 hash match
  const hash = crypto.createHash('sha256').update(String(otp).trim()).digest('hex');
  if (hash !== user.loginOtp.codeHash) {
    user.loginOtp.attempts = (user.loginOtp.attempts || 0) + 1;
    await user.save();
    const remaining = 5 - user.loginOtp.attempts;
    if (remaining <= 0) {
      user.loginOtp = undefined;
      await user.save();
      throw new AppError('Too many failed attempts. For security, please sign in again.', 429);
    }
    throw new AppError(`Incorrect verification code. ${remaining} attempt(s) remaining.`, 400);
  }

  // OTP is verified: immediately invalidate OTP, update lastLogin, issue JWT
  user.loginOtp = undefined;
  user.lastLoginAt = new Date();
  await user.save();

  req.user = user;
  audit(req, 'auth.login', {
    entity: 'User',
    id: user._id,
    summary: `${user.name} verified OTP and logged in`,
    hospital: user.hospital?._id,
  });

  ok(res, { token: signToken(user._id), user: publicUser(user) }, 'Authentication verified');
});

// ------------------------------------------------------------------------------------------------ 3. RESEND OTP
export const resendOtp = asyncHandler(async (req, res) => {
  const { tempToken, email } = req.body;

  let userId = null;
  if (tempToken) {
    try {
      const decoded = jwt.verify(tempToken, process.env.JWT_SECRET);
      userId = decoded.id;
    } catch {
      // fallback to email
    }
  }

  const query = userId
    ? { _id: userId }
    : { email: String(email || '').toLowerCase().trim() };

  const user = await User.findOne(query)
    .select('+loginOtp.lastSentAt')
    .populate('hospital', 'name code status');

  if (!user || !user.isActive) {
    throw new AppError('Cannot resend code. Please sign in again.', 400);
  }

  // Enforce 60-second cooldown
  const lastSent = user.loginOtp?.lastSentAt ? new Date(user.loginOtp.lastSentAt).getTime() : 0;
  const elapsed = Date.now() - lastSent;
  if (elapsed < 60 * 1000) {
    const waitSec = Math.ceil((60000 - elapsed) / 1000);
    throw new AppError(`Please wait ${waitSec}s before requesting a new verification code`, 429);
  }

  const rawOtp = crypto.randomInt(1000, 10000).toString();
  const codeHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

  user.loginOtp = {
    codeHash,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000),
    attempts: 0,
    lastSentAt: new Date(),
  };
  await user.save();

  await sendOtpEmail({
    user,
    otpCode: rawOtp,
    hospitalName: user.hospital?.name,
  });

  ok(
    res,
    {
      expiresIn: 300,
      resendCooldown: 60,
    },
    'A fresh verification code has been sent to your registered email.'
  );
});

// ------------------------------------------------------------------------------------------------ 4. FORGOT PASSWORD
export const forgotPassword = asyncHandler(async (req, res) => {
  const { email } = req.body;
  const normalizedEmail = String(email || '').toLowerCase().trim();

  const user = await User.findOne({ email: normalizedEmail }).populate('hospital', 'name');

  // Generic message always returned to prevent email discovery attacks
  const genericMsg = 'If an account exists with this email address, password reset instructions have been sent.';

  if (!user || !user.isActive) {
    return ok(res, null, genericMsg);
  }

  // Generate secure 32-byte hex token and store SHA-256 hash with 15-minute expiry
  const resetToken = crypto.randomBytes(32).toString('hex');
  user.resetPasswordToken = crypto.createHash('sha256').update(resetToken).digest('hex');
  user.resetPasswordExpires = new Date(Date.now() + 15 * 60 * 1000);
  await user.save();

  await sendPasswordResetEmail({
    user,
    token: resetToken,
    hospitalName: user.hospital?.name,
  });

  audit(req, 'auth.password_reset_request', {
    entity: 'User',
    id: user._id,
    summary: `Password reset requested for ${user.email}`,
  });

  ok(res, null, genericMsg);
});

// ------------------------------------------------------------------------------------------------ 5. RESET PASSWORD
export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  if (!token) throw new AppError('Reset token is required', 400);
  if (!newPassword || String(newPassword).length < 6) {
    throw new AppError('New password must be at least 6 characters', 400);
  }

  const hashedToken = crypto.createHash('sha256').update(String(token).trim()).digest('hex');

  const user = await User.findOne({
    resetPasswordToken: hashedToken,
    resetPasswordExpires: { $gt: new Date() },
  })
    .select('+password')
    .populate('hospital', 'name');

  if (!user) {
    throw new AppError('Password reset link is invalid or has expired', 400);
  }

  user.password = newPassword;
  user.resetPasswordToken = undefined;
  user.resetPasswordExpires = undefined;
  user.loginOtp = undefined; // clear any pending OTP
  user.passwordChangedAt = new Date();
  await user.save();

  // Send security alert notice
  sendSecurityAlertEmail({
    user,
    alertType: 'password_changed',
    details: 'Your account password was successfully reset via email recovery link.',
    req,
  }).catch(() => {});

  audit(req, 'auth.password_reset_success', {
    entity: 'User',
    id: user._id,
    summary: `Password successfully reset for ${user.email}`,
  });

  ok(res, null, 'Password successfully reset. You may now log in with your new password.');
});

// ------------------------------------------------------------------------------------------------ 6. REGISTER HOSPITAL
export const registerHospital = asyncHandler(async (req, res) => {
  const { hospital: h = {}, admin: a = {} } = req.body;
  if (!h.name || !a.name || !a.email || !a.password) {
    throw new AppError('Hospital name and the admin name, email and password are required', 400);
  }
  if (!/^\S+@\S+\.\S+$/.test(String(a.email).trim())) {
    throw new AppError('A valid admin email is required', 400);
  }
  if (h.email && !/^\S+@\S+\.\S+$/.test(String(h.email).trim())) {
    throw new AppError('A valid hospital email is required', 400);
  }
  if (String(a.password).length < 6) {
    throw new AppError('Password must be at least 6 characters', 400);
  }
  if (await User.exists({ email: String(a.email).toLowerCase().trim() })) {
    throw new AppError('An account with this email already exists', 409);
  }
  const code = (
    h.code ||
    h.name.replace(/[^A-Za-z]/g, '').slice(0, 3) + '-' + Math.floor(1000 + Math.random() * 9000)
  ).toUpperCase();

  const hospital = await Hospital.create({
    name: h.name,
    code,
    registrationNumber: h.registrationNumber,
    type: h.type || undefined,
    address: h.address,
    city: h.city,
    state: h.state,
    pincode: h.pincode,
    phone: h.phone,
    email: h.email,
    hasBloodBank: h.hasBloodBank !== false,
    status: 'pending',
  });

  try {
    await User.create({
      name: a.name,
      email: a.email,
      password: a.password,
      phone: a.phone,
      role: ROLES.HOSPITAL_ADMIN,
      hospital: hospital._id,
    });
  } catch (e) {
    await hospital.deleteOne();
    throw e;
  }
  ok(res, { code: hospital.code }, 'Registration submitted. The Super Admin will review and approve your hospital.', 201);
});

export const me = asyncHandler(async (req, res) => ok(res, publicUser(req.user)));

export const updateProfile = asyncHandler(async (req, res) => {
  const { name, phone, emailPreferences } = req.body;
  req.user.name = name || req.user.name;
  req.user.phone = phone ?? req.user.phone;
  if (emailPreferences && typeof emailPreferences === 'object') {
    req.user.emailPreferences = {
      ...req.user.emailPreferences,
      ...emailPreferences,
      securityAlerts: true, // security alerts cannot be disabled
    };
  }
  await req.user.save();
  ok(res, publicUser(req.user), 'Profile updated');
});

// ------------------------------------------------------------------------------------------------ 7. OTP-VERIFIED PASSWORD CHANGE
export const requestPasswordChangeOtp = asyncHandler(async (req, res) => {
  const user = await User.findById(req.user._id)
    .select('+passwordChangeOtp.lastSentAt')
    .populate('hospital', 'name');

  if (!user || !user.isActive) throw new AppError('Account not found or inactive', 401);

  // Enforce 60-second cooldown
  const lastSent = user.passwordChangeOtp?.lastSentAt
    ? new Date(user.passwordChangeOtp.lastSentAt).getTime()
    : 0;
  const elapsed = Date.now() - lastSent;
  if (elapsed < 60 * 1000) {
    const waitSec = Math.ceil((60000 - elapsed) / 1000);
    throw new AppError(`Please wait ${waitSec}s before requesting a new verification code`, 429);
  }

  // Generate cryptographically secure 4-digit OTP (supports 4 or 6 digits)
  const rawOtp = crypto.randomInt(1000, 10000).toString();
  const codeHash = crypto.createHash('sha256').update(rawOtp).digest('hex');

  user.passwordChangeOtp = {
    codeHash,
    expiresAt: new Date(Date.now() + 5 * 60 * 1000), // 5-minute expiry
    attempts: 0,
    lastSentAt: new Date(),
  };
  user.passwordChangeToken = undefined; // clear any pending ticket
  await user.save();

  // Send OTP email (never leaks rawOtp into logs or API responses)
  await sendPasswordChangeOtpEmail({
    user,
    otpCode: rawOtp,
    hospitalName: user.hospital?.name,
  });

  audit(req, 'auth.password_change_otp_sent', {
    entity: 'User',
    id: user._id,
    summary: `Password change verification code sent to ${maskEmail(user.email)}`,
  });

  ok(
    res,
    {
      expiresIn: 300,
      resendCooldown: 60,
      maskedEmail: maskEmail(user.email),
    },
    'Verification code sent to your registered email address.'
  );
});

export const verifyPasswordChangeOtp = asyncHandler(async (req, res) => {
  const { otp } = req.body;
  const cleanOtp = String(otp || '').trim();
  if (!cleanOtp || (cleanOtp.length !== 4 && cleanOtp.length !== 6)) {
    throw new AppError('Enter the complete verification code', 400);
  }

  const user = await User.findById(req.user._id)
    .select('+passwordChangeOtp.codeHash +passwordChangeOtp.expiresAt +passwordChangeOtp.attempts')
    .populate('hospital', 'name');

  if (!user || !user.isActive) throw new AppError('Account not found or inactive', 401);

  if (!user.passwordChangeOtp?.codeHash || !user.passwordChangeOtp?.expiresAt) {
    throw new AppError('No verification code requested or already verified. Please request a new code.', 400);
  }

  // Check 5-minute expiration
  if (Date.now() > new Date(user.passwordChangeOtp.expiresAt).getTime()) {
    user.passwordChangeOtp = undefined;
    await user.save();
    throw new AppError('Verification code has expired. Please request a new code.', 400);
  }

  // Check attempt limits (max 5)
  if (user.passwordChangeOtp.attempts >= 5) {
    user.passwordChangeOtp = undefined;
    await user.save();
    sendSecurityAlertEmail({
      user,
      alertType: 'otp_failed_limit',
      details: 'Exceeded maximum verification attempts during password change.',
      req,
    }).catch(() => {});
    throw new AppError('Too many failed attempts. For security, please request a new verification code.', 429);
  }

  // Compare SHA-256 hash
  const hash = crypto.createHash('sha256').update(String(otp).trim()).digest('hex');
  if (hash !== user.passwordChangeOtp.codeHash) {
    user.passwordChangeOtp.attempts = (user.passwordChangeOtp.attempts || 0) + 1;
    await user.save();
    const remaining = 5 - user.passwordChangeOtp.attempts;
    if (remaining <= 0) {
      user.passwordChangeOtp = undefined;
      await user.save();
      throw new AppError('Too many failed attempts. For security, please request a new verification code.', 429);
    }
    throw new AppError(`Incorrect verification code. ${remaining} attempt(s) remaining.`, 400);
  }

  // OTP verified: generate single-use 15-minute change ticket
  const changeTicket = crypto.randomBytes(32).toString('hex');
  const tokenHash = crypto.createHash('sha256').update(changeTicket).digest('hex');

  user.passwordChangeOtp = undefined;
  user.passwordChangeToken = {
    tokenHash,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  };
  await user.save();

  audit(req, 'auth.password_change_otp_verified', {
    entity: 'User',
    id: user._id,
    summary: 'Password change OTP verified successfully',
  });

  ok(
    res,
    {
      verified: true,
      changeTicket,
    },
    'Verification successful. You may now enter your new password.'
  );
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword, changeTicket } = req.body;

  if (!newPassword || String(newPassword).length < 6) {
    throw new AppError('New password must be at least 6 characters', 400);
  }

  const user = await User.findById(req.user._id)
    .select('+password +passwordChangeToken.tokenHash +passwordChangeToken.expiresAt')
    .populate('hospital', 'name');

  if (!user || !user.isActive) throw new AppError('Account not found or inactive', 401);

  // If changeTicket is provided, verify single-use OTP authorization ticket
  if (changeTicket) {
    if (!user.passwordChangeToken?.tokenHash || !user.passwordChangeToken?.expiresAt) {
      throw new AppError('Password change session expired or not authorized. Please verify OTP first.', 400);
    }
    if (Date.now() > new Date(user.passwordChangeToken.expiresAt).getTime()) {
      user.passwordChangeToken = undefined;
      await user.save();
      throw new AppError('Password change session expired. Please request a new verification code.', 400);
    }

    const submittedHash = crypto.createHash('sha256').update(String(changeTicket).trim()).digest('hex');
    if (submittedHash !== user.passwordChangeToken.tokenHash) {
      throw new AppError('Invalid or expired password change token.', 400);
    }

    // Invalidate change token immediately (single-use)
    user.passwordChangeToken = undefined;
  } else {
    // If not using changeTicket, require currentPassword as fallback
    if (!currentPassword) {
      throw new AppError('Please complete OTP verification or provide current password', 400);
    }
    if (!(await user.matchPassword(currentPassword))) {
      throw new AppError('Current password is incorrect', 400);
    }
  }

  // Update password (hashed via userSchema.pre('save'))
  user.password = newPassword;
  user.loginOtp = undefined;
  user.passwordChangedAt = new Date();
  await user.save();

  sendSecurityAlertEmail({
    user,
    alertType: 'password_changed',
    details: 'Password was updated after verification from your account profile.',
    req,
  }).catch(() => {});

  audit(req, 'auth.password_change', {
    entity: 'User',
    id: user._id,
    summary: 'Password changed successfully',
  });

  ok(res, null, 'Password updated successfully. Please use your new password for future sign-ins.');
});

export const logout = asyncHandler(async (req, res) => {
  if (req.user) {
    audit(req, 'auth.logout', {
      entity: 'User',
      id: req.user._id,
      summary: `${req.user.name} logged out`,
    });
  }
  ok(res, null, 'Logged out successfully');
});
