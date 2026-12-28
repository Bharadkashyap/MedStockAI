import AuditLog from '../models/AuditLog.js';
import Hospital from '../models/Hospital.js';
import { AppError, asyncHandler, ok, DAY } from '../utils/helpers.js';
import { ROLES } from '../config/roles.js';
import { PLATFORM_AUDIT_MATCH, SYSTEM_AUDIT_MATCH, USER_ACTIVITY_MATCH, isPlatformAuditDoc } from '../config/retention.js';
import { unscoped } from '../lib/tenant.js';

function sanitizeForSuperAdmin(doc) {
  const out = { ...doc };
  if (out.role !== ROLES.SUPER_ADMIN) {
    delete out.user;
    delete out.userName;
    delete out.role;
    delete out.ip;
  }
  return out;
}

function sanitizeForHospital(doc) {
  if (doc.role === ROLES.SUPER_ADMIN) {
    const out = { ...doc };
    delete out.user;
    out.userName = 'Platform Admin';
    return out;
  }
  return doc;
}

// GET /api/audit?action=&user=&hospital=&from=&to=&search=&limit=&category=
//   Super Admin   : ONLY platform-level logs (PLATFORM_AUDIT_MATCH). Never hospital employee activities or identities.
//   Hospital Admin: own hospital logs only (employees, logins, inventory, billing, stock).
//   Others        : only their own activity within their own hospital.
export const listAudit = asyncHandler(async (req, res) => {
  const { action, user, hospital, from, to, search, category } = req.query;
  const isSuper = req.user.role === ROLES.SUPER_ADMIN;
  const isHospitalAdmin = req.user.role === ROLES.HOSPITAL_ADMIN;

  if (!isSuper && hospital && String(hospital) !== String(req.hospitalId)) {
    throw new AppError('Access denied: you cannot view audit logs of another hospital', 403);
  }

  if (isSuper) {
    if (category === 'user_activity') {
      throw new AppError('Access denied: hospital employee activity logs are private to each hospital', 403);
    }
    if (user && String(user) !== String(req.user._id)) {
      throw new AppError('Access denied: Super Admin cannot filter audit logs by individual hospital employees', 403);
    }
  } else if (!isHospitalAdmin && user && String(user) !== String(req.user._id)) {
    throw new AppError('Access denied: you can only view your own audit activity', 403);
  }

  const andClauses = [];
  const filter = {};

  if (isSuper) {
    andClauses.push(PLATFORM_AUDIT_MATCH);
    if (hospital === 'system') filter.hospital = null;
    else if (hospital) filter.hospital = hospital;
  } else {
    filter.hospital = req.hospitalId;
    if (!isHospitalAdmin) {
      filter.user = req.user._id;
    } else if (user) {
      filter.user = user;
    }
  }

  if (category === 'user_activity') andClauses.push(USER_ACTIVITY_MATCH);
  else if (category === 'system_audit') andClauses.push(SYSTEM_AUDIT_MATCH);

  if (andClauses.length) filter.$and = andClauses;
  if (action) filter.action = new RegExp(`^${String(action).replace(/[^\w.]/g, '')}`);
  if (search) filter.summary = new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(new Date(to).getTime() + DAY - 1);
  }

  const limit = Math.min(Math.max(1, Number(req.query.limit) || 300), 1000);
  const rows = await AuditLog.find(filter).populate('hospital', 'name code').sort({ createdAt: -1 }).limit(limit).lean();
  const sanitized = isSuper ? rows.map(sanitizeForSuperAdmin) : rows.map(sanitizeForHospital);
  ok(res, sanitized);
});

// GET /api/audit/summary -> aggregate hospital activity statistics (no employee identities)
export const auditSummary = asyncHandler(async (req, res) => {
  const isSuper = req.user.role === ROLES.SUPER_ADMIN;
  const isHospitalAdmin = req.user.role === ROLES.HOSPITAL_ADMIN;
  if (!isSuper && !isHospitalAdmin) {
    throw new AppError('Access denied', 403);
  }

  const days = Math.min(365, Math.max(1, Number(req.query.days) || 30));
  const since = new Date(Date.now() - days * DAY);

  if (isSuper) {
    const [hospitals, agg, platformCount] = await unscoped(async () =>
      Promise.all([
        Hospital.find().select('name code city status').sort({ name: 1 }).lean(),
        AuditLog.aggregate([
          { $match: { createdAt: { $gte: since }, hospital: { $ne: null } } },
          {
            $group: {
              _id: '$hospital',
              totalEvents: { $sum: 1 },
              operationalEvents: { $sum: { $cond: [{ $eq: ['$logCategory', 'user_activity'] }, 1, 0] } },
              systemEvents: { $sum: { $cond: [{ $eq: ['$logCategory', 'system_audit'] }, 1, 0] } },
              lastActivityAt: { $max: '$createdAt' },
            },
          },
        ]),
        AuditLog.countDocuments({ createdAt: { $gte: since }, $and: [PLATFORM_AUDIT_MATCH] }),
      ])
    );

    const aMap = new Map(agg.map((a) => [String(a._id), a]));
    const byHospital = hospitals.map((h) => {
      const stats = aMap.get(String(h._id));
      return {
        _id: h._id,
        name: h.name,
        code: h.code,
        city: h.city,
        status: h.status,
        totalEvents: stats?.totalEvents || 0,
        operationalEvents: stats?.operationalEvents || 0,
        systemEvents: stats?.systemEvents || 0,
        lastActivityAt: stats?.lastActivityAt || null,
      };
    });

    return ok(res, {
      days,
      platformEvents: platformCount,
      totalHospitalEvents: byHospital.reduce((s, h) => s + h.totalEvents, 0),
      hospitals: byHospital,
    });
  }

  // Hospital Admin aggregate for own hospital
  const [totalEvents, userActivityCount, systemAuditCount] = await Promise.all([
    AuditLog.countDocuments({ hospital: req.hospitalId, createdAt: { $gte: since } }),
    AuditLog.countDocuments({ hospital: req.hospitalId, createdAt: { $gte: since }, $and: [USER_ACTIVITY_MATCH] }),
    AuditLog.countDocuments({ hospital: req.hospitalId, createdAt: { $gte: since }, $and: [SYSTEM_AUDIT_MATCH] }),
  ]);

  ok(res, { days, totalEvents, userActivityCount, systemAuditCount });
});

// GET /api/audit/:id -> single log record lookup with strict role & tenant isolation
export const getAudit = asyncHandler(async (req, res) => {
  const isSuper = req.user.role === ROLES.SUPER_ADMIN;
  const isHospitalAdmin = req.user.role === ROLES.HOSPITAL_ADMIN;

  if (isSuper) {
    const doc = await AuditLog.findById(req.params.id).populate('hospital', 'name code').lean();
    if (!doc) throw new AppError('Audit log not found', 404);
    if (!isPlatformAuditDoc(doc)) {
      throw new AppError('Access denied: hospital employee audit records cannot be viewed by Super Admin', 403);
    }
    return ok(res, sanitizeForSuperAdmin(doc));
  }

  const filter = { _id: req.params.id, hospital: req.hospitalId };
  if (!isHospitalAdmin) filter.user = req.user._id;
  const doc = await AuditLog.findOne(filter).populate('hospital', 'name code').lean();
  if (!doc) throw new AppError('Audit log not found', 404);
  ok(res, sanitizeForHospital(doc));
});
