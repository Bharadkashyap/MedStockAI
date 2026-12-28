// Super Admin: the whole system. These handlers run UNSCOPED (the Super Admin has no hospital).
import mongoose from 'mongoose';
import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import BloodUnit, { BLOOD_GROUPS } from '../models/BloodUnit.js';
import TransferRequest from '../models/TransferRequest.js';
import Disposal from '../models/Disposal.js';
import AuditLog from '../models/AuditLog.js';
import SystemSetting from '../models/SystemSetting.js';
import { AppError, DAY, asyncHandler, ok, round2 } from '../utils/helpers.js';
import { getSettings, getSystemSettings, scanAlerts } from '../utils/inventory.js';
import { ROLES, ROLE_LIST, PERMISSION_MATRIX } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { runWithHospital } from '../lib/tenant.js';
import { sendSecurityAlertEmail } from '../services/emailService.js';
import { getRetentionOverview, listSoftDeletedRecords, runRetentionCleanup, updateRetentionSettings } from '../services/retentionService.js';

const idStr = (x) => String(x?._id || x);

// ------------------------------------------------------------------ hospitals
export const listHospitals = asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const [hospitals, users, meds, blood] = await Promise.all([
    Hospital.find(filter).sort({ createdAt: -1 }).lean(),
    User.aggregate([
      { $match: { hospital: { $ne: null } } },
      { $group: { _id: '$hospital', totalUsers: { $sum: 1 }, activeUsers: { $sum: { $cond: ['$isActive', 1, 0] } } } },
    ]),
    Medicine.aggregate([{ $group: { _id: '$hospital', n: { $sum: 1 } } }]),
    BloodUnit.aggregate([{ $match: { status: { $ne: 'disposed' } } }, { $group: { _id: '$hospital', n: { $sum: 1 } } }]),
  ]);
  const uMap = new Map(users.map((u) => [idStr(u._id), { totalUsers: u.totalUsers, activeUsers: u.activeUsers }]));
  const mMap = new Map(meds.map((m) => [idStr(m._id), m.n]));
  const bMap = new Map(blood.map((m) => [idStr(m._id), m.n]));
  ok(
    res,
    hospitals.map((h) => {
      const uc = uMap.get(idStr(h._id)) || { totalUsers: 0, activeUsers: 0 };
      return {
        ...h,
        userCount: uc.totalUsers,
        activeUserCount: uc.activeUsers,
        medicines: mMap.get(idStr(h._id)) || 0,
        bloodUnits: bMap.get(idStr(h._id)) || 0,
      };
    })
  );
});

export const getHospital = asyncHandler(async (req, res) => {
  const h = await Hospital.findById(req.params.id).lean();
  if (!h) throw new AppError('Hospital not found', 404);
  const [userCount, activeUserCount] = await Promise.all([
    User.countDocuments({ hospital: h._id }),
    User.countDocuments({ hospital: h._id, isActive: true }),
  ]);
  ok(res, { ...h, userCount, activeUserCount });
});

// Super Admin creates a hospital together with its first Hospital Admin account (approved immediately)
export const createHospital = asyncHandler(async (req, res) => {
  const { hospital: h = {}, admin: a = {} } = req.body;
  if (!h.name) throw new AppError('Hospital name is required', 400);
  if (!a.name || !a.email || !a.password) throw new AppError('Admin name, email and password are required', 400);
  if (!/^\S+@\S+\.\S+$/.test(String(a.email).trim())) throw new AppError('A valid admin email is required', 400);
  if (h.email && !/^\S+@\S+\.\S+$/.test(String(h.email).trim())) throw new AppError('A valid hospital email is required', 400);
  if (String(a.password).length < 6) throw new AppError('Admin password must be at least 6 characters', 400);
  const code = (h.code || h.name.replace(/[^A-Za-z]/g, '').slice(0, 3) + '-' + Math.floor(1000 + Math.random() * 9000)).toUpperCase();
  const hospital = await Hospital.create({ ...pickHospital(h), code, status: 'approved', approvedAt: new Date(), statusChangedAt: new Date(), statusChangedBy: req.user._id });
  try { await User.create({ name: a.name, email: a.email, password: a.password, phone: a.phone, role: ROLES.HOSPITAL_ADMIN, hospital: hospital._id }); }
  catch (e) { await hospital.deleteOne(); throw e; }
  await runWithHospital(hospital._id, getSettings);
  audit(req, 'hospital.create', { entity: 'Hospital', id: hospital._id, hospital: hospital._id, summary: `Created hospital ${hospital.name}` });
  ok(res, hospital, 'Hospital created', 201);
});

const pickHospital = (h) => Object.fromEntries(['name', 'registrationNumber', 'type', 'addressLine1', 'addressLine2', 'address', 'city', 'state', 'country', 'pincode', 'phone', 'email', 'hasBloodBank'].filter((k) => h[k] !== undefined && h[k] !== '').map((k) => [k, h[k]]));

export const updateHospital = asyncHandler(async (req, res) => {
  const h = await Hospital.findById(req.params.id);
  if (!h) throw new AppError('Hospital not found', 404);
  h.set(pickHospital(req.body));
  await h.save();
  audit(req, 'hospital.update', { entity: 'Hospital', id: h._id, hospital: h._id, summary: `Updated hospital ${h.name}` });
  ok(res, h, 'Hospital updated');
});

// PATCH /api/admin/hospitals/:id/status  { status: approved|suspended|deactivated|rejected, reason }
export const setHospitalStatus = asyncHandler(async (req, res) => {
  const { status, reason } = req.body;
  const allowed = { pending: ['approved', 'rejected'], approved: ['suspended', 'deactivated'], suspended: ['approved', 'deactivated'], rejected: ['approved'], deactivated: ['approved'] };
  const h = await Hospital.findById(req.params.id);
  if (!h) throw new AppError('Hospital not found', 404);
  if (!allowed[h.status]?.includes(status)) throw new AppError(`A ${h.status} hospital cannot be changed to ${status}`, 400);
  if (['suspended', 'deactivated', 'rejected'].includes(status) && !reason?.trim()) throw new AppError('Please give a reason', 400);
  h.status = status;
  h.statusReason = reason?.trim();
  h.statusChangedAt = new Date();
  h.statusChangedBy = req.user._id;
  if (status === 'approved') h.approvedAt = h.approvedAt || new Date();
  await h.save();
  if (status === 'approved') await runWithHospital(h._id, async () => { await getSettings(); await scanAlerts(); });
  (async () => {
    try {
      const admins = await User.find({ hospital: h._id, role: ROLES.HOSPITAL_ADMIN, isActive: true });
      for (const adm of admins) {
        sendSecurityAlertEmail({
          user: adm,
          alertType: 'status_changed',
          details: `Hospital registration status for ${h.name} was changed to "${status}".${reason ? ' Note: ' + reason : ''}`,
          req,
        });
      }
    } catch (err) {
      console.error('Hospital status email error:', err.message);
    }
  })();
  audit(req, `hospital.${status}`, { entity: 'Hospital', id: h._id, hospital: h._id, summary: `Hospital ${h.name} ${status}${reason ? ': ' + reason : ''}` });
  ok(res, h, `${h.name} is now ${status}`);
});

// ------------------------------------------------------------------ users (Super Admin sees ONLY platform admins & aggregate stats; never hospital employees)
export const getUserSummary = asyncHandler(async (req, res) => {
  const [hospitals, userAgg, totalUsers, activeUsers, superAdmins] = await Promise.all([
    Hospital.find().select('name code city state status hasBloodBank createdAt').sort({ createdAt: -1 }).lean(),
    User.aggregate([
      { $match: { hospital: { $ne: null } } },
      { $group: { _id: '$hospital', totalUsers: { $sum: 1 }, activeUsers: { $sum: { $cond: ['$isActive', 1, 0] } } } },
    ]),
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ role: ROLES.SUPER_ADMIN }),
  ]);
  const uMap = new Map(userAgg.map((u) => [idStr(u._id), { totalUsers: u.totalUsers, activeUsers: u.activeUsers }]));
  const hospitalSummaries = hospitals.map((h) => {
    const counts = uMap.get(idStr(h._id)) || { totalUsers: 0, activeUsers: 0 };
    return {
      _id: h._id,
      name: h.name,
      code: h.code,
      city: h.city,
      state: h.state,
      status: h.status,
      hasBloodBank: h.hasBloodBank,
      createdAt: h.createdAt,
      totalUsers: counts.totalUsers,
      activeUsers: counts.activeUsers,
    };
  });
  ok(res, {
    totals: {
      totalHospitals: hospitals.length,
      approvedHospitals: hospitals.filter((h) => h.status === 'approved').length,
      pendingHospitals: hospitals.filter((h) => h.status === 'pending').length,
      suspendedHospitals: hospitals.filter((h) => h.status === 'suspended').length,
      deactivatedHospitals: hospitals.filter((h) => h.status === 'deactivated').length,
      totalUsers,
      activeUsers,
      superAdmins,
      hospitalUsers: Math.max(0, totalUsers - superAdmins),
    },
    hospitals: hospitalSummaries,
  });
});

export const listUsers = asyncHandler(async (req, res) => {
  if (req.query.hospital || (req.query.role && req.query.role !== ROLES.SUPER_ADMIN)) {
    throw new AppError('Access denied: individual hospital employee accounts cannot be accessed by Super Admin', 403);
  }
  const filter = { role: ROLES.SUPER_ADMIN };
  if (req.query.search && String(req.query.search).trim()) {
    const rx = new RegExp(String(req.query.search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ name: rx }, { email: rx }];
  }
  ok(res, await User.find(filter).select('name email phone role department isActive lastLoginAt createdAt').sort({ name: 1 }));
});

export const getUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id).select('name email phone role hospital department isActive lastLoginAt createdAt').lean();
  if (!user) throw new AppError('User not found', 404);
  if (user.role !== ROLES.SUPER_ADMIN || user.hospital) {
    throw new AppError('Access denied: hospital employee records are restricted to their Hospital Admin', 403);
  }
  ok(res, user);
});

export const createUser = asyncHandler(async (req, res) => {
  const { name, email, password, phone, role, department } = req.body;
  if (role !== ROLES.SUPER_ADMIN) {
    throw new AppError('Hospital employee accounts are private and managed only by their Hospital Admin', 403);
  }
  const user = await User.create({ name, email, password, phone, department, role: ROLES.SUPER_ADMIN });
  audit(req, 'user.create', { entity: 'User', id: user._id, summary: `Created Super Admin account for ${name}` });
  ok(res, user, 'Super Admin account created', 201);
});

export const updateUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);
  if (user.role !== ROLES.SUPER_ADMIN || user.hospital) {
    throw new AppError('Access denied: hospital employee records cannot be modified by Super Admin', 403);
  }
  const { name, phone, role, hospital, isActive, password, department } = req.body;
  if ((role && role !== ROLES.SUPER_ADMIN) || hospital) {
    throw new AppError('Super Admin accounts cannot be reassigned to hospital roles', 403);
  }
  const self = idStr(user._id) === idStr(req.user._id);
  if (self && isActive === false) throw new AppError('You cannot disable your own account', 400);
  if (name) user.name = name;
  if (phone !== undefined) user.phone = phone;
  if (department !== undefined) user.department = department;
  if (typeof isActive === 'boolean') user.isActive = isActive;
  if (password) user.password = password;
  await user.save();
  if (typeof isActive === 'boolean' || password) {
    sendSecurityAlertEmail({
      user,
      alertType: password ? 'password_changed' : 'status_changed',
      details: password
        ? 'Your account password was updated by the system administrator.'
        : `Your account was ${isActive ? 'activated' : 'deactivated'} by the system administrator.`,
      req,
    }).catch(() => {});
  }
  audit(req, 'user.update', { entity: 'User', id: user._id, summary: `Updated Super Admin account of ${user.name}`, details: { isActive, passwordReset: !!password } });
  ok(res, user, 'User updated');
});

export const deleteUser = asyncHandler(async (req, res) => {
  const user = await User.findById(req.params.id);
  if (!user) throw new AppError('User not found', 404);
  if (user.role !== ROLES.SUPER_ADMIN || user.hospital) {
    throw new AppError('Access denied: hospital employee records cannot be deleted by Super Admin', 403);
  }
  if (idStr(user._id) === idStr(req.user._id)) throw new AppError('You cannot delete your own account', 400);
  await user.deleteOne();
  audit(req, 'user.delete', { entity: 'User', id: user._id, summary: `Deleted Super Admin account of ${user.name}` });
  ok(res, null, 'User deleted');
});

export const roles = asyncHandler(async (req, res) => ok(res, { roles: ROLE_LIST, matrix: PERMISSION_MATRIX }));

// ------------------------------------------------------------------ system settings & data retention
export const getSystemSettingsHandler = asyncHandler(async (req, res) => ok(res, await getSystemSettings()));

export const updateSystemSettings = asyncHandler(async (req, res) => {
  const s = await getSystemSettings();
  const num = ['defaultNearExpiryDays', 'defaultCriticalExpiryDays', 'bloodLowStockThreshold', 'bloodNearExpiryDays', 'pendingRequestAlertHours'];
  const bool = ['notifyOnLowStock', 'notifyOnExpiry', 'notifyOnBloodShortage', 'notifyOnNewRequest'];
  for (const k of num) if (req.body[k] !== undefined) { const v = Number(req.body[k]); if (Number.isNaN(v) || v < 0) throw new AppError(`${k} must be a positive number`, 400); s[k] = v; }
  for (const k of bool) if (typeof req.body[k] === 'boolean') s[k] = req.body[k];
  if (s.defaultCriticalExpiryDays > s.defaultNearExpiryDays) s.defaultCriticalExpiryDays = s.defaultNearExpiryDays;
  await s.save();

  // If retention fields were submitted alongside general system settings, validate & apply via the centralized retention service
  await updateRetentionSettings(req.body, { user: req.user, req, requireAtLeastOne: false });

  audit(req, 'system.settings', { entity: 'SystemSetting', id: s._id, summary: 'System settings / alert thresholds updated', details: req.body });
  scanAlerts();
  ok(res, await getSystemSettings(), 'System settings saved');
});

export const getRetentionSettings = asyncHandler(async (req, res) => {
  ok(res, await getRetentionOverview());
});

export const updateRetentionSettingsHandler = asyncHandler(async (req, res) => {
  const updated = await updateRetentionSettings(req.body, { user: req.user, req, requireAtLeastOne: true });
  ok(res, updated, 'Retention and cleanup settings saved');
});

export const triggerManualCleanup = asyncHandler(async (req, res) => {
  const summary = await runRetentionCleanup({ trigger: 'manual', triggeredBy: req.user, req });
  const overview = await getRetentionOverview();
  ok(res, { summary, overview }, 'Database cleanup executed successfully');
});

export const getSoftDeletedRecordsHandler = asyncHandler(async (req, res) => {
  const type = req.query.type === 'audit' ? 'audit' : 'issues';
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 50));
  ok(res, await listSoftDeletedRecords({ type, limit }));
});

// ------------------------------------------------------------------ reports
const stockPerHospital = async () => {
  const now = new Date();
  const [batch, meds, blood, bloodGroups] = await Promise.all([
    Batch.aggregate([{ $match: { quantity: { $gt: 0 } } }, { $group: { _id: { h: '$hospital', m: '$medicine' }, sellable: { $sum: { $cond: [{ $gt: ['$expiryDate', now] }, '$quantity', 0] } }, expired: { $sum: { $cond: [{ $lte: ['$expiryDate', now] }, '$quantity', 0] } }, value: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } } } }]),
    Medicine.find({ isActive: true }).select('hospital reorderLevel').lean(),
    BloodUnit.aggregate([{ $match: { status: { $ne: 'disposed' } } }, { $group: { _id: { h: '$hospital', s: '$status', e: { $lte: ['$expiryDate', now] } }, n: { $sum: 1 } } }]),
    BloodUnit.aggregate([{ $match: { status: 'available', expiryDate: { $gt: now } } }, { $group: { _id: { h: '$hospital', g: '$bloodGroup' }, n: { $sum: 1 } } }]),
  ]);
  const by = new Map(); // hospitalId -> row
  const row = (h) => { const k = idStr(h); if (!by.has(k)) by.set(k, { hospital: k, medicine: { medicines: 0, sellableUnits: 0, expiredUnits: 0, stockValue: 0, lowStock: 0, outOfStock: 0 }, blood: { available: 0, quarantined: 0, reserved: 0, expired: 0, byGroup: Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0])) } }); return by.get(k); };
  const sellable = new Map(batch.map((b) => [idStr(b._id.m), b]));
  for (const b of batch) { const r = row(b._id.h).medicine; r.sellableUnits += b.sellable; r.expiredUnits += b.expired; r.stockValue = round2(r.stockValue + b.value); }
  for (const m of meds) { const r = row(m.hospital).medicine; r.medicines += 1; const s = sellable.get(idStr(m._id))?.sellable || 0; if (s <= 0) r.outOfStock += 1; else if (s <= m.reorderLevel) r.lowStock += 1; }
  for (const b of blood) { const r = row(b._id.h).blood; if (b._id.e) r.expired += b.n; if (b._id.s === 'quarantined') r.quarantined += b.n; else if (b._id.s === 'reserved') r.reserved += b.n; }
  for (const g of bloodGroups) { const r = row(g._id.h).blood; r.byGroup[g._id.g] = g.n; r.available += g.n; }
  return by;
};

// GET /api/admin/inventory -> medicine & blood availability of every hospital
export const inventory = asyncHandler(async (req, res) => {
  const [hospitals, stock] = await Promise.all([Hospital.find({ status: { $in: ['approved', 'suspended'] } }).select('name code city status hasBloodBank').sort({ name: 1 }).lean(), stockPerHospital()]);
  const blank = { medicine: { medicines: 0, sellableUnits: 0, expiredUnits: 0, stockValue: 0, lowStock: 0, outOfStock: 0 }, blood: { available: 0, quarantined: 0, reserved: 0, expired: 0, byGroup: Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0])) } };
  const rows = hospitals.map((h) => ({ ...(stock.get(idStr(h._id)) || blank), hospital: h }));
  const totals = rows.reduce((t, r) => ({
    sellableUnits: t.sellableUnits + r.medicine.sellableUnits, stockValue: round2(t.stockValue + r.medicine.stockValue), expiredUnits: t.expiredUnits + r.medicine.expiredUnits,
    bloodAvailable: t.bloodAvailable + r.blood.available, byGroup: Object.fromEntries(BLOOD_GROUPS.map((g) => [g, (t.byGroup[g] || 0) + r.blood.byGroup[g]])),
  }), { sellableUnits: 0, stockValue: 0, expiredUnits: 0, bloodAvailable: 0, byGroup: {} });
  ok(res, { rows, totals, groups: BLOOD_GROUPS });
});

// GET /api/admin/requests?status=&type=&hospital=  -> request activity + pending monitor
export const requests = asyncHandler(async (req, res) => {
  const sys = await getSystemSettings();
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.query.type) filter.type = req.query.type;
  if (req.query.hospital) filter.$or = [{ fromHospital: req.query.hospital }, { toHospital: req.query.hospital }];
  const [rows, byStatus, byDay] = await Promise.all([
    TransferRequest.find(filter).populate('fromHospital toHospital', 'name code city').sort({ createdAt: -1 }).limit(500).lean(),
    TransferRequest.aggregate([{ $group: { _id: { s: '$status', t: '$type' }, n: { $sum: 1 } } }]),
    TransferRequest.aggregate([{ $match: { createdAt: { $gte: new Date(Date.now() - 29 * DAY) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, n: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  const limit = sys.pendingRequestAlertHours * 3600 * 1000;
  ok(res, {
    rows: rows.map(({ createdBy, ...r }) => ({ ...r, ageHours: Math.round((Date.now() - new Date(r.createdAt)) / 3600000), overdue: ['pending', 'accepted'].includes(r.status) && Date.now() - new Date(r.createdAt) > limit })),
    byStatus: byStatus.map((b) => ({ status: b._id.s, type: b._id.t, count: b.n })),
    byDay: byDay.map((d) => ({ date: d._id, count: d.n })),
    alertHours: sys.pendingRequestAlertHours,
  });
});

// GET /api/admin/overview -> cards, health, organisation-wise activity
export const overview = asyncHandler(async (req, res) => {
  const since = new Date(Date.now() - 30 * DAY);
  const [hospitalsByStatus, totalUsers, activeUsers, superAdmins, reqCounts, pendingReqs, pendingDisposals, auditByHospital, stock, hospitals, sys, counts] = await Promise.all([
    Hospital.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    User.countDocuments(),
    User.countDocuments({ isActive: true }),
    User.countDocuments({ role: ROLES.SUPER_ADMIN }),
    TransferRequest.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    TransferRequest.find({ status: { $in: ['pending', 'accepted'] } }).populate('fromHospital toHospital', 'name').sort({ createdAt: 1 }).limit(10).lean(),
    Disposal.countDocuments({ status: 'pending' }),
    AuditLog.aggregate([{ $match: { createdAt: { $gte: since }, hospital: { $ne: null } } }, { $group: { _id: '$hospital', actions: { $sum: 1 }, users: { $addToSet: '$user' }, last: { $max: '$createdAt' } } }]),
    stockPerHospital(),
    Hospital.find().select('name code city status createdAt').lean(),
    getSystemSettings(),
    Promise.all([User.estimatedDocumentCount(), Medicine.countDocuments(), Batch.countDocuments(), BloodUnit.estimatedDocumentCount(), TransferRequest.countDocuments(), AuditLog.countDocuments()]),
  ]);
  const hs = Object.fromEntries(hospitalsByStatus.map((h) => [h._id, h.n]));
  const rs = Object.fromEntries(reqCounts.map((r) => [r._id, r.n]));
  const aMap = new Map(auditByHospital.map((a) => [idStr(a._id), a]));
  const limit = sys.pendingRequestAlertHours * 3600 * 1000;
  const org = hospitals.filter((h) => h.status === 'approved' || h.status === 'suspended').map((h) => {
    const s = stock.get(idStr(h._id));
    const a = aMap.get(idStr(h._id));
    return { _id: h._id, name: h.name, code: h.code, city: h.city, status: h.status, actions30d: a?.actions || 0, activeUsers30d: a?.users?.length || 0, lastActivity: a?.last || null, sellableUnits: s?.medicine.sellableUnits || 0, bloodAvailable: s?.blood.available || 0, lowStock: s?.medicine.lowStock || 0 };
  }).sort((a, b) => b.actions30d - a.actions30d);
  ok(res, {
    cards: {
      hospitals: hospitals.length, approved: hs.approved || 0, pending: hs.pending || 0, suspended: hs.suspended || 0, deactivated: hs.deactivated || 0,
      users: totalUsers, activeUsers, openRequests: (rs.pending || 0) + (rs.accepted || 0) + (rs.dispatched || 0), pendingRequests: rs.pending || 0, completedRequests: rs.received || 0, pendingDisposals,
      medicineUnits: [...stock.values()].reduce((s, r) => s + r.medicine.sellableUnits, 0), bloodUnits: [...stock.values()].reduce((s, r) => s + r.blood.available, 0),
    },
    userSummary: {
      totalUsers,
      activeUsers,
      superAdmins,
      hospitalUsers: Math.max(0, totalUsers - superAdmins),
    },
    requestsByStatus: rs,
    pendingRequests: pendingReqs.map((r) => ({ _id: r._id, requestNumber: r.requestNumber, type: r.type, status: r.status, urgency: r.urgency, from: r.fromHospital?.name, to: r.toHospital?.name, ageHours: Math.round((Date.now() - new Date(r.createdAt)) / 3600000), overdue: Date.now() - new Date(r.createdAt) > limit })),
    organisations: org,
    health: {
      database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected', dbName: mongoose.connection.name,
      uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), node: process.version,
      lastAlertScanAt: sys.lastAlertScanAt, collections: { users: counts[0], medicines: counts[1], batches: counts[2], bloodUnits: counts[3], requests: counts[4], auditLogs: counts[5] },
    },
  });
});
