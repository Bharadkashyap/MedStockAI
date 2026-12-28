import User from '../models/User.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { ROLES, STAFF_ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { sendSecurityAlertEmail } from '../services/emailService.js';
import {
  EMPLOYMENT_STATUSES,
  assertEmployeeIdUnique,
  diffFields,
  generateEmployeeId,
  resolveAndSyncDepartment,
  validatePersonalFields,
  validateProfessionalFields,
} from '../utils/staffProfile.js';

const PERSONAL_AUDIT_KEYS = ['name', 'phone', 'gender', 'dateOfBirth', 'address'];
const PROFESSIONAL_AUDIT_KEYS = ['employeeId', 'department', 'designation', 'joiningDate', 'employmentStatus', 'role'];

// ---------- Hospital Admin: manage users of OWN hospital (Pharmacist / Blood Bank Staff only) ----------
export const listUsers = asyncHandler(async (req, res) => {
  const filter = { hospital: req.hospitalId, role: { $ne: ROLES.SUPER_ADMIN } };
  if (req.query.role && [...STAFF_ROLES, ROLES.HOSPITAL_ADMIN].includes(req.query.role)) {
    filter.role = req.query.role;
  }
  if (req.query.employmentStatus && EMPLOYMENT_STATUSES.includes(req.query.employmentStatus)) {
    filter.employmentStatus = req.query.employmentStatus;
  }
  if (req.query.search && String(req.query.search).trim()) {
    const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { email: rx }, { department: rx }, { employeeId: rx }, { designation: rx }];
  }
  ok(res, await User.find(filter).sort({ createdAt: -1 }));
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, hospital: req.hospitalId, role: { $ne: ROLES.SUPER_ADMIN } });
  if (!user) throw new AppError('User not found', 404);
  ok(res, user);
});

// light list used by dropdowns (assign task / request to ...)
export const listStaffBrief = asyncHandler(async (req, res) =>
  ok(
    res,
    await User.find({ hospital: req.hospitalId, role: { $in: STAFF_ROLES }, isActive: true })
      .select('name role department employeeId designation employmentStatus')
      .sort({ name: 1 })
  )
);

export const createUser = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const { email, password, role, department, customDepartment } = body;

  if (!STAFF_ROLES.includes(role)) {
    throw new AppError('You can only create Pharmacist or Blood Bank Staff accounts', 400);
  }
  const normalizedEmail = String(email || '').toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(normalizedEmail)) {
    throw new AppError('A valid email address is required', 400);
  }
  if (!password || String(password).length < 6) {
    throw new AppError('Password must be at least 6 characters', 400);
  }

  const personal = validatePersonalFields(body, { requireName: true });
  const professional = validateProfessionalFields(body);
  const deptResult = await resolveAndSyncDepartment(req.hospitalId, { department, customDepartment });

  let employeeId = professional.employeeId;
  let user = null;
  if (employeeId) {
    await assertEmployeeIdUnique(req.hospitalId, employeeId);
    user = await User.create({
      ...personal,
      ...professional,
      employeeId,
      department: deptResult.provided ? deptResult.department : undefined,
      joiningDate: professional.joiningDate || new Date(),
      employmentStatus: professional.employmentStatus || 'Active',
      email: normalizedEmail,
      password,
      role,
      hospital: req.hospitalId,
    });
  } else {
    // Auto-generate unique Employee ID per hospital with retry on concurrent duplicate
    let lastErr;
    for (let attempt = 0; attempt < 3; attempt++) {
      employeeId = await generateEmployeeId(req.hospitalId);
      try {
        user = await User.create({
          ...personal,
          ...professional,
          employeeId,
          department: deptResult.provided ? deptResult.department : undefined,
          joiningDate: professional.joiningDate || new Date(),
          employmentStatus: professional.employmentStatus || 'Active',
          email: normalizedEmail,
          password,
          role,
          hospital: req.hospitalId,
        });
        break;
      } catch (err) {
        if (err?.code === 11000 && err?.keyPattern?.employeeId) {
          lastErr = err;
          continue;
        }
        throw err;
      }
    }
    if (!user) throw lastErr || new AppError('Could not generate a unique Employee ID', 409);
  }

  if (deptResult.addedDepartment) {
    audit(req, 'hospital.department_add', {
      entity: 'Hospital',
      id: req.hospitalId,
      hospital: req.hospitalId,
      logCategory: 'user_activity',
      summary: `Added new department "${deptResult.addedDepartment}" while creating staff account for ${user.name}`,
    });
  }

  audit(req, 'user.create', {
    entity: 'User',
    id: user._id,
    hospital: req.hospitalId,
    logCategory: 'user_activity',
    summary: `Created ${role} account for ${user.name} (${user.employeeId})`,
    details: {
      employeeId: user.employeeId,
      role: user.role,
      department: user.department || null,
      designation: user.designation || null,
      employmentStatus: user.employmentStatus,
    },
  });

  ok(res, user, 'Staff account created', 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, hospital: req.hospitalId });
  if (!user) throw new AppError('User not found', 404);
  if (user.role === ROLES.HOSPITAL_ADMIN) {
    throw new AppError('Hospital Admin accounts are managed by the Super Admin', 403);
  }

  const body = req.body || {};
  const { role, isActive, password, department, customDepartment } = body;

  if (role && !STAFF_ROLES.includes(role)) {
    throw new AppError('Role must be Pharmacist or Blood Bank Staff', 400);
  }
  if (password !== undefined && password !== '' && String(password).length < 6) {
    throw new AppError('Password must be at least 6 characters', 400);
  }

  const before = {
    name: user.name,
    phone: user.phone,
    gender: user.gender,
    dateOfBirth: user.dateOfBirth,
    address: user.address,
    employeeId: user.employeeId,
    department: user.department,
    designation: user.designation,
    joiningDate: user.joiningDate,
    employmentStatus: user.employmentStatus,
    role: user.role,
    isActive: user.isActive,
  };

  const personal = validatePersonalFields(body);
  const professional = validateProfessionalFields(body);

  if (body.employeeId !== undefined && !professional.employeeId && user.employeeId) {
    throw new AppError('Employee ID cannot be empty', 400);
  }
  if (professional.employeeId) {
    await assertEmployeeIdUnique(req.hospitalId, professional.employeeId, user._id);
  }

  const deptResult = await resolveAndSyncDepartment(req.hospitalId, { department, customDepartment });

  Object.assign(user, personal, professional);
  if (deptResult.provided) user.department = deptResult.department;
  if (role) user.role = role;
  if (typeof isActive === 'boolean') user.isActive = isActive;
  if (password) user.password = password;

  await user.save();

  if (deptResult.addedDepartment) {
    audit(req, 'hospital.department_add', {
      entity: 'Hospital',
      id: req.hospitalId,
      hospital: req.hospitalId,
      logCategory: 'user_activity',
      summary: `Added new department "${deptResult.addedDepartment}" while updating ${user.name}`,
    });
  }

  if (typeof isActive === 'boolean' || password) {
    sendSecurityAlertEmail({
      user,
      alertType: password ? 'password_changed' : 'status_changed',
      details: password
        ? 'Your account password was updated by your hospital administrator.'
        : `Your account was ${isActive ? 'activated' : 'deactivated'} by your hospital administrator.`,
      req,
    }).catch(() => {});
  }

  const personalChanges = diffFields(before, user, PERSONAL_AUDIT_KEYS);
  const professionalChanges = diffFields(before, user, PROFESSIONAL_AUDIT_KEYS);
  const statusChanged = before.isActive !== user.isActive;

  audit(req, 'user.update', {
    entity: 'User',
    id: user._id,
    hospital: req.hospitalId,
    logCategory: 'user_activity',
    summary: `Updated account of ${user.name}${Object.keys(professionalChanges).length ? ' (professional info changed)' : ''}`,
    details: {
      personalChanges: Object.keys(personalChanges).length ? personalChanges : undefined,
      professionalChanges: Object.keys(professionalChanges).length ? professionalChanges : undefined,
      isActive: statusChanged ? user.isActive : undefined,
      passwordReset: !!password,
    },
  });

  if (Object.keys(professionalChanges).length > 0) {
    audit(req, 'user.professional_update', {
      entity: 'User',
      id: user._id,
      hospital: req.hospitalId,
      logCategory: 'user_activity',
      summary: `Updated professional info for ${user.name} (${Object.keys(professionalChanges).join(', ')})`,
      details: { changes: professionalChanges },
    });
  }

  ok(res, user, 'Staff account updated');
});

export const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, hospital: req.hospitalId });
  if (!user) throw new AppError('User not found', 404);
  if (user.role === ROLES.HOSPITAL_ADMIN) throw new AppError('Hospital Admin accounts are managed by the Super Admin', 403);
  await user.deleteOne();
  audit(req, 'user.delete', {
    entity: 'User',
    id: user._id,
    hospital: req.hospitalId,
    logCategory: 'user_activity',
    summary: `Deleted account of ${user.name}`,
  });
  ok(res, null, 'Account deleted');
});

// Audited lost-device 2FA recovery for hospital staff by their Hospital Admin (never exposes secrets)
export const resetUserTwoFactor = asyncHandler(async (req, res) => {
  const { adminPassword } = req.body || {};
  if (!adminPassword) throw new AppError('Your Hospital Admin password is required to reset staff 2FA', 400);

  const adminUser = await User.findById(req.user._id).select('+password');
  if (!adminUser || !(await adminUser.matchPassword(String(adminPassword)))) {
    throw new AppError('Incorrect administrator password', 401);
  }

  const target = await User.findOne({ _id: req.params.id, hospital: req.hospitalId }).populate('hospital', 'name');
  if (!target) throw new AppError('User not found', 404);
  if (target.role === ROLES.HOSPITAL_ADMIN || target.role === ROLES.SUPER_ADMIN) {
    throw new AppError('Only Pharmacist or Blood Bank Staff 2FA can be reset here', 403);
  }
  if (!target.twoFactor?.enabled) {
    throw new AppError('Google Authenticator 2FA is not enabled on this user account', 400);
  }

  target.twoFactor = {
    enabled: false,
    disabledAt: new Date(),
  };
  target.loginOtp = undefined;
  await target.save();

  audit(req, 'auth.2fa_admin_reset', {
    entity: 'User',
    id: target._id,
    hospital: req.hospitalId,
    logCategory: 'user_activity',
    summary: `${req.user.name} reset Google Authenticator 2FA for ${target.name} (lost-device recovery)`,
  });

  sendSecurityAlertEmail({
    user: target,
    alertType: 'totp_disabled',
    details: 'Your Google Authenticator 2FA was reset by your hospital administrator for lost-device recovery. Email OTP verification has been restored.',
    req,
  }).catch(() => {});

  ok(res, { _id: target._id, twoFactor: { enabled: false } }, `Google Authenticator 2FA reset for ${target.name}`);
});
