import User from '../models/User.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { ROLES, STAFF_ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { sendSecurityAlertEmail } from '../services/emailService.js';

// ---------- Hospital Admin: manage users of OWN hospital (Pharmacist / Blood Bank Staff only) ----------
export const listUsers = asyncHandler(async (req, res) => ok(res, await User.find({ hospital: req.hospitalId }).sort({ createdAt: -1 })));

// light list used by dropdowns (assign task / request to ...)
export const listStaffBrief = asyncHandler(async (req, res) =>
  ok(res, await User.find({ hospital: req.hospitalId, role: { $in: STAFF_ROLES }, isActive: true }).select('name role department').sort({ name: 1 })));

export const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role, department } = req.body;
  if (!STAFF_ROLES.includes(role)) throw new AppError('You can only create Pharmacist or Blood Bank Staff accounts', 400);
  const user = await User.create({ name, email, password, phone, department, role, hospital: req.hospitalId });
  audit(req, 'user.create', { entity: 'User', id: user._id, summary: `Created ${role} account for ${name}` });
  ok(res, user, 'Staff account created', 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, hospital: req.hospitalId });
  if (!user) throw new AppError('User not found', 404);
  if (user.role === ROLES.HOSPITAL_ADMIN) throw new AppError('Hospital Admin accounts are managed by the Super Admin', 403);
  const { name, phone, role, isActive, password, department } = req.body;
  if (role && !STAFF_ROLES.includes(role)) throw new AppError('Role must be Pharmacist or Blood Bank Staff', 400);
  if (name) user.name = name;
  if (phone !== undefined) user.phone = phone;
  if (department !== undefined) user.department = department;
  if (role) user.role = role;
  if (typeof isActive === 'boolean') user.isActive = isActive;
  if (password) user.password = password;
  await user.save();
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
  audit(req, 'user.update', { entity: 'User', id: user._id, summary: `Updated account of ${user.name}`, details: { role, isActive, passwordReset: !!password } });
  ok(res, user, 'Staff account updated');
});

export const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, hospital: req.hospitalId });
  if (!user) throw new AppError('User not found', 404);
  if (user.role === ROLES.HOSPITAL_ADMIN) throw new AppError('Hospital Admin accounts are managed by the Super Admin', 403);
  await user.deleteOne();
  audit(req, 'user.delete', { entity: 'User', id: user._id, summary: `Deleted account of ${user.name}` });
  ok(res, null, 'Account deleted');
});
