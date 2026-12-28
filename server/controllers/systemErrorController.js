import mongoose from 'mongoose';
import SystemError from '../models/SystemError.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';
import { logSystemError } from '../services/systemErrorService.js';

// GET /api/system-errors (Super Admin only)
export const getSystemErrors = asyncHandler(async (req, res) => {
  const {
    page = 1,
    limit = 20,
    search = '',
    status = 'all',
    severity = 'all',
    module = 'all',
    statusCode = 'all',
    hospital = 'all',
    startDate,
    endDate,
  } = req.query;

  const query = {};

  if (status && status !== 'all') {
    query.status = status;
  }

  if (severity && severity !== 'all') {
    query.severity = severity;
  }

  if (module && module !== 'all') {
    query.module = module;
  }

  if (hospital && hospital !== 'all') {
    if (mongoose.Types.ObjectId.isValid(hospital)) {
      query.hospital = new mongoose.Types.ObjectId(hospital);
    }
  }

  if (statusCode && statusCode !== 'all') {
    if (statusCode === '5xx') {
      query.statusCode = { $gte: 500 };
    } else if (statusCode === '4xx') {
      query.statusCode = { $gte: 400, $lt: 500 };
    } else if (!Number.isNaN(Number(statusCode))) {
      query.statusCode = Number(statusCode);
    }
  }

  if (startDate || endDate) {
    query.lastSeenAt = {};
    if (startDate) {
      const s = new Date(startDate);
      s.setHours(0, 0, 0, 0);
      query.lastSeenAt.$gte = s;
    }
    if (endDate) {
      const e = new Date(endDate);
      e.setHours(23, 59, 59, 999);
      query.lastSeenAt.$lte = e;
    }
  }

  if (search && search.trim()) {
    const rx = new RegExp(search.trim(), 'i');
    query.$or = [
      { incidentId: rx },
      { message: rx },
      { endpoint: rx },
      { errorType: rx },
      { hospitalName: rx },
    ];
  }

  const p = Math.max(1, Number(page));
  const l = Math.min(100, Math.max(1, Number(limit)));
  const skip = (p - 1) * l;

  const [incidents, total, stats] = await Promise.all([
    SystemError.find(query)
      .sort({ lastSeenAt: -1 })
      .skip(skip)
      .limit(l)
      .populate('user', 'name email role')
      .populate('hospital', 'name code')
      .lean(),
    SystemError.countDocuments(query),
    SystemError.aggregate([
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          unresolved: { $sum: { $cond: [{ $eq: ['$status', 'unresolved'] }, 1, 0] } },
          investigating: { $sum: { $cond: [{ $eq: ['$status', 'investigating'] }, 1, 0] } },
          resolved: { $sum: { $cond: [{ $eq: ['$status', 'resolved'] }, 1, 0] } },
          ignored: { $sum: { $cond: [{ $eq: ['$status', 'ignored'] }, 1, 0] } },
          fourXx: { $sum: { $cond: [{ $and: [{ $gte: ['$statusCode', 400] }, { $lt: ['$statusCode', 500] }] }, 1, 0] } },
          fiveXx: { $sum: { $cond: [{ $gte: ['$statusCode', 500] }, 1, 0] } },
          critical: { $sum: { $cond: [{ $eq: ['$severity', 'critical'] }, 1, 0] } },
        },
      },
    ]),
  ]);

  const summary = stats[0] || {
    total: 0,
    unresolved: 0,
    investigating: 0,
    resolved: 0,
    ignored: 0,
    fourXx: 0,
    fiveXx: 0,
    critical: 0,
  };

  ok(res, {
    incidents,
    pagination: {
      page: p,
      limit: l,
      total,
      pages: Math.ceil(total / l) || 1,
    },
    stats: summary,
  });
});

// GET /api/system-errors/:id (Super Admin only)
export const getSystemErrorById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isOid = mongoose.Types.ObjectId.isValid(id);
  const filter = isOid ? { _id: id } : { incidentId: id };

  const incident = await SystemError.findOne(filter)
    .populate('user', 'name email role phone')
    .populate('hospital', 'name code city state phone')
    .populate('resolvedBy', 'name email')
    .populate('history.changedBy', 'name email');

  if (!incident) throw new AppError('Incident not found', 404);

  ok(res, incident);
});

const VALID_STATUSES = ['unresolved', 'investigating', 'resolved', 'ignored'];
const MAX_BULK_IDS = 100;

async function applyIncidentStatusTransition(incident, { status, note = '', user }) {
  // Require meaningful resolution note for critical errors when resolving
  const resolutionNote = typeof note === 'string' ? note.trim() : '';
  if (status === 'resolved' && incident.severity === 'critical' && resolutionNote.length < 5) {
    throw new AppError(
      'A meaningful resolution note (at least 5 characters) is required to resolve critical incidents.',
      400
    );
  }

  const previousStatus = incident.status;
  const wasSoftDeleted = Boolean(incident.isDeleted);
  const isReopening = status === 'unresolved' || status === 'investigating';

  // Protected append-only status change record
  const historyEntry = {
    previousStatus,
    newStatus: status,
    note: wasSoftDeleted && isReopening
      ? [resolutionNote, 'Reopened issue and cancelled pending deletion'].filter(Boolean).join(' · ')
      : resolutionNote,
    changedBy: user._id,
    changedByName: user.name,
    changedAt: new Date(),
  };

  incident.status = status;
  incident.resolutionNote = resolutionNote || incident.resolutionNote;
  incident.history.push(historyEntry);

  if (status === 'resolved') {
    incident.resolvedBy = user._id;
    incident.resolvedByName = user.name;
    incident.resolvedAt = new Date();
  } else if (isReopening) {
    incident.resolvedBy = undefined;
    incident.resolvedByName = undefined;
    incident.resolvedAt = undefined;
    // Cancel any pending soft deletion and restore active visibility
    incident.isDeleted = false;
    incident.deletedAt = null;
    incident.deletionReason = null;
  }

  await incident.save();
  return { previousStatus, wasSoftDeleted, resolutionNote };
}

function parseBulkIds(rawIds) {
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    throw new AppError('Please select at least one incident', 400);
  }
  if (rawIds.length > MAX_BULK_IDS) {
    throw new AppError(`Cannot process more than ${MAX_BULK_IDS} incidents at once`, 400);
  }
  const unique = [...new Set(rawIds.map((x) => String(x || '').trim()).filter(Boolean))];
  if (unique.length === 0) {
    throw new AppError('Please select at least one valid incident', 400);
  }
  const validOids = unique.filter((id) => mongoose.Types.ObjectId.isValid(id));
  return { unique, validOids };
}

// PATCH /api/system-errors/:id/status (Super Admin only)
export const updateSystemErrorStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status, note = '' } = req.body;

  if (!status || !VALID_STATUSES.includes(status)) {
    throw new AppError(`Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}`, 400);
  }

  const isOid = mongoose.Types.ObjectId.isValid(id);
  const filter = isOid ? { _id: id } : { incidentId: id };
  const isReopening = status === 'unresolved' || status === 'investigating';
  const incidentQuery = SystemError.findOne(filter);
  if (isReopening) {
    incidentQuery.setOptions({ includeDeleted: true });
  }
  const incident = await incidentQuery;

  if (!incident) throw new AppError('Incident not found', 404);

  const { previousStatus, resolutionNote } = await applyIncidentStatusTransition(incident, {
    status,
    note,
    user: req.user,
  });

  audit(req, 'system.error_status_update', {
    entity: 'SystemError',
    id: incident._id,
    summary: `Incident ${incident.incidentId} status changed from ${previousStatus} to ${status}`,
    previousStatus,
    newStatus: status,
    resolutionNote,
  });

  ok(res, incident, `Incident status updated to ${status}`);
});

// PATCH /api/system-errors/bulk-status (Super Admin only)
export const bulkUpdateSystemErrorStatus = asyncHandler(async (req, res) => {
  const { ids, status, note = '' } = req.body || {};

  if (!status || !VALID_STATUSES.includes(status)) {
    throw new AppError(`Invalid status. Must be one of: ${VALID_STATUSES.join(', ')}`, 400);
  }

  const { unique, validOids } = parseBulkIds(ids);
  const docs = validOids.length ? await SystemError.find({ _id: { $in: validOids } }) : [];
  const docMap = new Map(docs.map((d) => [String(d._id), d]));

  const updatedIds = [];
  const updatedIncidentIds = [];
  const skipped = [];

  for (const id of unique) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      skipped.push({ id, reason: 'Invalid record ID' });
      continue;
    }
    const incident = docMap.get(id);
    if (!incident) {
      skipped.push({ id, reason: 'Record not found or already deleted' });
      continue;
    }
    if (incident.status === status) {
      skipped.push({ id, incidentId: incident.incidentId, reason: `Already marked as ${status}` });
      continue;
    }
    try {
      await applyIncidentStatusTransition(incident, { status, note, user: req.user });
      updatedIds.push(String(incident._id));
      updatedIncidentIds.push(incident.incidentId);
    } catch (err) {
      skipped.push({ id, incidentId: incident.incidentId, reason: err.message });
    }
  }

  if (updatedIds.length > 0) {
    audit(req, 'system.error_bulk_status_update', {
      entity: 'SystemError',
      summary: `Bulk updated ${updatedIds.length} incident(s) to ${status}`,
      details: {
        status,
        updatedCount: updatedIds.length,
        skippedCount: skipped.length,
        incidentIds: updatedIncidentIds,
        note: typeof note === 'string' ? note.trim() : '',
      },
    });
  }

  ok(
    res,
    {
      status,
      updatedCount: updatedIds.length,
      skippedCount: skipped.length,
      updatedIds,
      updatedIncidentIds,
      skipped,
    },
    updatedIds.length > 0
      ? `Updated ${updatedIds.length} incident(s) to ${status}`
      : 'No incidents were updated'
  );
});

// DELETE /api/system-errors/:id (Super Admin only - Soft Delete)
export const softDeleteSystemError = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const reason = typeof req.body?.reason === 'string' && req.body.reason.trim()
    ? req.body.reason.trim().slice(0, 250)
    : 'Soft-deleted by Super Admin';

  const isOid = mongoose.Types.ObjectId.isValid(id);
  const filter = isOid ? { _id: id } : { incidentId: id };
  const incident = await SystemError.findOne(filter);
  if (!incident) throw new AppError('Incident not found', 404);

  if (incident.isProtected) {
    throw new AppError('Protected records cannot be deleted', 403);
  }

  const now = new Date();
  incident.isDeleted = true;
  incident.deletedAt = now;
  incident.deletionReason = reason;
  incident.history.push({
    previousStatus: incident.status,
    newStatus: incident.status,
    note: `Soft-deleted: ${reason}`,
    changedBy: req.user._id,
    changedByName: req.user.name,
    changedAt: now,
  });
  await incident.save();

  audit(req, 'system.error_soft_delete', {
    entity: 'SystemError',
    id: incident._id,
    summary: `Soft-deleted incident ${incident.incidentId}`,
    details: { reason },
  });

  ok(res, { id: incident._id, incidentId: incident.incidentId }, 'Incident soft-deleted');
});

// POST /api/system-errors/bulk-delete (Super Admin only - Soft Delete)
export const bulkSoftDeleteSystemErrors = asyncHandler(async (req, res) => {
  const { ids, reason = '' } = req.body || {};
  const { unique, validOids } = parseBulkIds(ids);
  const cleanReason =
    typeof reason === 'string' && reason.trim()
      ? reason.trim().slice(0, 250)
      : 'Bulk soft-deleted by Super Admin';

  const docs = validOids.length ? await SystemError.find({ _id: { $in: validOids } }) : [];
  const docMap = new Map(docs.map((d) => [String(d._id), d]));

  const deletedIds = [];
  const deletedIncidentIds = [];
  const skipped = [];
  const now = new Date();

  for (const id of unique) {
    if (!mongoose.Types.ObjectId.isValid(id)) {
      skipped.push({ id, reason: 'Invalid record ID' });
      continue;
    }
    const incident = docMap.get(id);
    if (!incident) {
      skipped.push({ id, reason: 'Record not found or already deleted' });
      continue;
    }
    if (incident.isProtected) {
      skipped.push({ id, incidentId: incident.incidentId, reason: 'Protected record cannot be deleted' });
      continue;
    }

    incident.isDeleted = true;
    incident.deletedAt = now;
    incident.deletionReason = cleanReason;
    incident.history.push({
      previousStatus: incident.status,
      newStatus: incident.status,
      note: `Bulk soft-deleted: ${cleanReason}`,
      changedBy: req.user._id,
      changedByName: req.user.name,
      changedAt: now,
    });
    await incident.save();

    deletedIds.push(String(incident._id));
    deletedIncidentIds.push(incident.incidentId);
  }

  if (deletedIds.length > 0) {
    audit(req, 'system.error_bulk_delete', {
      entity: 'SystemError',
      summary: `Bulk soft-deleted ${deletedIds.length} system error incident(s)`,
      details: {
        deletedCount: deletedIds.length,
        skippedCount: skipped.length,
        incidentIds: deletedIncidentIds,
        reason: cleanReason,
      },
    });
  }

  ok(
    res,
    {
      deletedCount: deletedIds.length,
      skippedCount: skipped.length,
      deletedIds,
      deletedIncidentIds,
      skipped,
    },
    deletedIds.length > 0
      ? `Soft-deleted ${deletedIds.length} incident(s)`
      : 'No incidents were deleted'
  );
});

// GET /api/system-errors/:id/history (Super Admin only)
export const getSystemErrorHistory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isOid = mongoose.Types.ObjectId.isValid(id);
  const filter = isOid ? { _id: id } : { incidentId: id };

  const incident = await SystemError.findOne(filter)
    .select('incidentId status history')
    .populate('history.changedBy', 'name email role');

  if (!incident) throw new AppError('Incident not found', 404);

  const history = [...(incident.history || [])].sort(
    (a, b) => new Date(b.changedAt).getTime() - new Date(a.changedAt).getTime()
  );

  ok(res, { incidentId: incident.incidentId, currentStatus: incident.status, history });
});

// POST /api/system-errors/client (Client error reporting from React error boundaries)
export const reportClientError = asyncHandler(async (req, res) => {
  const { message, stack, componentStack, url } = req.body || {};

  if (!message) {
    throw new AppError('Error message is required', 400);
  }

  const combinedStack = [stack, componentStack ? `React Component Stack:\n${componentStack}` : ''].filter(Boolean).join('\n\n');

  const incident = await logSystemError({
    err: { name: 'ClientRenderError', message, stack: combinedStack },
    statusCode: 500,
    req,
    clientReport: true,
    customDetails: {
      endpoint: url || req.headers?.referer || '/client',
      method: 'CLIENT',
      module: 'Frontend UI',
      severity: 'high',
      errorType: 'ClientRenderError',
    },
  });

  ok(res, { incidentId: incident?.incidentId || null }, 'Client error recorded successfully', 201);
});
