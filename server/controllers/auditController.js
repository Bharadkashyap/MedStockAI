import AuditLog from '../models/AuditLog.js';
import { asyncHandler, ok, DAY } from '../utils/helpers.js';
import { ROLES } from '../config/roles.js';

// GET /api/audit?action=&user=&hospital=&from=&to=&search=&limit=
//   Super Admin   : all logs (optionally one hospital)
//   Hospital Admin: own hospital only (the tenant plugin applies this automatically)
//   Others        : only their own activity
export const listAudit = asyncHandler(async (req, res) => {
  const { action, user, hospital, from, to, search } = req.query;
  const filter = {};
  if (req.user.role === ROLES.SUPER_ADMIN) { if (hospital === 'system') filter.hospital = null; else if (hospital) filter.hospital = hospital; }
  else if (req.user.role !== ROLES.HOSPITAL_ADMIN) filter.user = req.user._id;
  if (user && (req.user.role === ROLES.SUPER_ADMIN || req.user.role === ROLES.HOSPITAL_ADMIN)) filter.user = user;
  if (action) filter.action = new RegExp(`^${action.replace(/[^\w.]/g, '')}`);
  if (search) filter.summary = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(new Date(to).getTime() + DAY - 1);
  }
  const limit = Math.min(Number(req.query.limit) || 300, 1000);
  const rows = await AuditLog.find(filter).populate('hospital', 'name code').sort({ createdAt: -1 }).limit(limit).lean();
  ok(res, rows);
});
