import BloodUnit, { BLOOD_COMPONENTS, BLOOD_GROUPS, SHELF_LIFE } from '../models/BloodUnit.js';
import Disposal from '../models/Disposal.js';
import TransferRequest from '../models/TransferRequest.js';
import Task from '../models/Task.js';
import { AppError, DAY, asyncHandler, escapeRegex, ok } from '../utils/helpers.js';
import { getSystemSettings } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { notify } from './notificationController.js';

const withInfo = (u, sys) => {
  const daysLeft = Math.ceil((new Date(u.expiryDate) - new Date()) / DAY);
  const expired = new Date(u.expiryDate) <= new Date();
  return { ...u, daysLeft, expired, nearExpiry: !expired && daysLeft <= sys.bloodNearExpiryDays };
};

// GET /api/blood/units?status=&bloodGroup=&component=&search=&expiring=true
export const listUnits = asyncHandler(async (req, res) => {
  const { status, bloodGroup, component, search, expiring } = req.query;
  const sys = await getSystemSettings();
  const filter = {};
  if (status) filter.status = status; else if (req.query.includeDisposed !== 'true') filter.status = { $ne: 'disposed' };
  if (bloodGroup) filter.bloodGroup = bloodGroup;
  if (component) filter.component = component;
  if (search) filter.$or = [{ unitNumber: new RegExp(escapeRegex(search), 'i') }, { donorRef: new RegExp(escapeRegex(search), 'i') }];
  if (expiring === 'true') filter.expiryDate = { $lte: new Date(Date.now() + sys.bloodNearExpiryDays * DAY) };
  const units = await BloodUnit.find(filter).populate('screening.verifiedBy', 'name').sort({ expiryDate: 1 }).limit(2000).lean();
  ok(res, units.map((u) => withInfo(u, sys)));
});

// GET /api/blood/summary -> available units by group x component, with the low-stock threshold
export const summary = asyncHandler(async (req, res) => {
  const sys = await getSystemSettings();
  const now = new Date();
  const [avail, other] = await Promise.all([
    BloodUnit.aggregate([{ $match: { status: 'available', expiryDate: { $gt: now } } }, { $group: { _id: { g: '$bloodGroup', c: '$component' }, n: { $sum: 1 } } }]),
    BloodUnit.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
  ]);
  ok(res, buildSummary(avail, other, sys));
});

export function buildSummary(avail, other, sys) {
  const matrix = {};
  const byGroup = Object.fromEntries(BLOOD_GROUPS.map((g) => [g, 0]));
  for (const r of avail) {
    matrix[r._id.g] = matrix[r._id.g] || {};
    matrix[r._id.g][r._id.c] = r.n;
    byGroup[r._id.g] += r.n;
  }
  return {
    threshold: sys.bloodLowStockThreshold,
    groups: BLOOD_GROUPS.map((g) => ({ group: g, available: byGroup[g], status: byGroup[g] === 0 ? 'out' : byGroup[g] <= sys.bloodLowStockThreshold ? 'low' : 'ok', components: matrix[g] || {} })),
    components: BLOOD_COMPONENTS,
    totalAvailable: Object.values(byGroup).reduce((a, b) => a + b, 0),
    byStatus: Object.fromEntries(other.map((o) => [o._id, o.n])),
  };
}

// POST /api/blood/units  -> add one unit (bag). Becomes "available" only when screening has passed.
export const createUnit = asyncHandler(async (req, res) => {
  const b = req.body;
  const collection = new Date(b.collectionDate);
  if (Number.isNaN(collection.getTime())) throw new AppError('Enter a valid collection date', 400);
  if (collection > new Date()) throw new AppError('Collection date cannot be in the future', 400);
  const expiry = b.expiryDate ? new Date(b.expiryDate) : new Date(collection.getTime() + (SHELF_LIFE[b.component || 'Whole Blood'] || 35) * DAY);
  if (expiry <= collection) throw new AppError('Expiry date must be after the collection date', 400);
  const passed = b.screeningStatus === 'passed';
  const failed = b.screeningStatus === 'failed';
  const unit = await BloodUnit.create({
    unitNumber: b.unitNumber, bloodGroup: b.bloodGroup, component: b.component || 'Whole Blood', volumeMl: b.volumeMl || undefined, collectionDate: collection, expiryDate: expiry,
    donorRef: b.donorRef || undefined, storageLocation: b.storageLocation || undefined, createdBy: req.user._id,
    screening: { status: passed ? 'passed' : failed ? 'failed' : 'pending', notes: b.screeningNotes || undefined, verifiedBy: passed || failed ? req.user._id : undefined, verifiedAt: passed || failed ? new Date() : undefined },
    status: passed && expiry > new Date() ? 'available' : 'quarantined',
  });
  if (failed) await Disposal.create({ kind: 'blood', reason: 'failed_screening', bloodUnit: unit._id, unitNumber: unit.unitNumber, bloodGroup: unit.bloodGroup, component: unit.component, reportedBy: req.user._id, note: 'Screening failed on entry' });
  audit(req, 'blood.create', { entity: 'BloodUnit', id: unit._id, summary: `Blood unit ${unit.unitNumber} (${unit.bloodGroup} ${unit.component}) added`, details: { status: unit.status, screening: unit.screening.status } });
  ok(res, unit, `Unit ${unit.unitNumber} added${unit.status === 'quarantined' ? ' (held in quarantine until screening passes)' : ''}`, 201);
});

// PUT /api/blood/units/:id -> correct descriptive details (not status)
export const updateUnit = asyncHandler(async (req, res) => {
  const unit = await BloodUnit.findById(req.params.id);
  if (!unit) throw new AppError('Blood unit not found', 404);
  if (['dispatched', 'disposed'].includes(unit.status)) throw new AppError(`A ${unit.status} unit can no longer be edited`, 400);
  for (const f of ['volumeMl', 'donorRef', 'storageLocation', 'expiryDate', 'component']) if (req.body[f] !== undefined && req.body[f] !== '') unit[f] = req.body[f];
  if (unit.expiryDate <= unit.collectionDate) throw new AppError('Expiry date must be after the collection date', 400);
  await unit.save();
  audit(req, 'blood.update', { entity: 'BloodUnit', id: unit._id, summary: `Blood unit ${unit.unitNumber} edited` });
  ok(res, unit, 'Unit updated');
});

// POST /api/blood/units/:id/screening  body: { status: 'passed'|'failed', notes }
export const setScreening = asyncHandler(async (req, res) => {
  const { status, notes } = req.body;
  if (!['passed', 'failed'].includes(status)) throw new AppError('Screening result must be passed or failed', 400);
  const unit = await BloodUnit.findById(req.params.id);
  if (!unit) throw new AppError('Blood unit not found', 404);
  if (['dispatched', 'disposed', 'reserved'].includes(unit.status)) throw new AppError(`Cannot change screening of a ${unit.status} unit`, 400);
  unit.screening = { status, notes, verifiedBy: req.user._id, verifiedAt: new Date() };
  if (status === 'passed') {
    if (await Disposal.exists({ bloodUnit: unit._id, status: 'pending' })) throw new AppError('This unit has a pending disposal report. Ask the Hospital Admin to decide it first.', 400);
    unit.status = unit.expiryDate > new Date() ? 'available' : 'quarantined';
  } else {
    unit.status = 'quarantined';
    if (!(await Disposal.exists({ bloodUnit: unit._id, status: 'pending' })))
      await Disposal.create({ kind: 'blood', reason: 'failed_screening', bloodUnit: unit._id, unitNumber: unit.unitNumber, bloodGroup: unit.bloodGroup, component: unit.component, reportedBy: req.user._id, note: notes });
  }
  await unit.save();
  audit(req, 'blood.screening', { entity: 'BloodUnit', id: unit._id, summary: `Screening ${status} for unit ${unit.unitNumber}`, details: { notes } });
  ok(res, unit, `Screening recorded as ${status}`);
});

// POST /api/blood/units/:id/quarantine  body: { reason, note } -> unit is held back and reported for disposal (Hospital Admin finalises)
export const quarantineUnit = asyncHandler(async (req, res) => {
  const { reason = 'unsuitable', note } = req.body;
  const unit = await BloodUnit.findById(req.params.id);
  if (!unit) throw new AppError('Blood unit not found', 404);
  if (['dispatched', 'disposed'].includes(unit.status)) throw new AppError(`This unit is already ${unit.status}`, 400);
  if (unit.status === 'reserved') throw new AppError('This unit is reserved for a request. Cancel the request first.', 400);
  if (await Disposal.exists({ bloodUnit: unit._id, status: 'pending' })) throw new AppError('A disposal report already exists for this unit', 409);
  if (!['damaged', 'expired', 'unsuitable', 'failed_screening', 'other'].includes(reason)) throw new AppError('Invalid reason', 400);
  unit.status = 'quarantined';
  await unit.save();
  const d = await Disposal.create({ kind: 'blood', reason, note, bloodUnit: unit._id, unitNumber: unit.unitNumber, bloodGroup: unit.bloodGroup, component: unit.component, reportedBy: req.user._id });
  notify({ hospital: req.hospitalId, audience: ['hospital_admin'], type: 'disposal', severity: 'warning', title: `Blood unit ${unit.unitNumber} awaiting disposal approval`, message: `${unit.bloodGroup} ${unit.component} - reason: ${reason}`, link: '/approvals' });
  audit(req, 'blood.quarantine', { entity: 'BloodUnit', id: unit._id, summary: `Unit ${unit.unitNumber} quarantined and reported for disposal (${reason})` });
  ok(res, d, 'Unit quarantined and sent to the Hospital Admin for disposal approval', 201);
});

// GET /api/reports/blood
export const bloodReport = asyncHandler(async (req, res) => {
  const sys = await getSystemSettings();
  const [avail, other, expiring, byComponent, disposed, movement] = await Promise.all([
    BloodUnit.aggregate([{ $match: { status: 'available', expiryDate: { $gt: new Date() } } }, { $group: { _id: { g: '$bloodGroup', c: '$component' }, n: { $sum: 1 } } }]),
    BloodUnit.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    BloodUnit.find({ status: { $in: ['available', 'quarantined', 'reserved'] }, expiryDate: { $lte: new Date(Date.now() + 14 * DAY) } }).sort({ expiryDate: 1 }).limit(100).lean(),
    BloodUnit.aggregate([{ $match: { status: { $ne: 'disposed' } } }, { $group: { _id: '$component', n: { $sum: 1 } } }]),
    Disposal.aggregate([{ $match: { kind: 'blood', status: 'approved' } }, { $group: { _id: '$reason', n: { $sum: 1 } } }]),
    TransferRequest.aggregate([{ $match: { type: 'blood', $or: [{ fromHospital: req.hospitalId }, { toHospital: req.hospitalId }] } }, { $group: { _id: { dir: { $cond: [{ $eq: ['$toHospital', req.hospitalId] }, 'incoming', 'outgoing'] }, status: '$status' }, n: { $sum: 1 } } }]),
  ]);
  ok(res, {
    ...buildSummary(avail, other, sys),
    expiring: expiring.map((u) => withInfo(u, sys)),
    byComponent: byComponent.map((c) => ({ component: c._id, units: c.n })),
    disposedByReason: disposed.map((d) => ({ reason: d._id, units: d.n })),
    requests: movement.map((m) => ({ direction: m._id.dir, status: m._id.status, count: m.n })),
  });
});

// Dashboard for the Blood Bank Staff role (called from dashboardController)
export async function bloodDashboard(req, res) {
  const sys = await getSystemSettings();
  const now = new Date();
  const [avail, other, expiring, incoming, outgoing, tasks, recent] = await Promise.all([
    BloodUnit.aggregate([{ $match: { status: 'available', expiryDate: { $gt: now } } }, { $group: { _id: { g: '$bloodGroup', c: '$component' }, n: { $sum: 1 } } }]),
    BloodUnit.aggregate([{ $group: { _id: '$status', n: { $sum: 1 } } }]),
    BloodUnit.find({ status: { $in: ['available', 'reserved', 'quarantined'] }, expiryDate: { $lte: new Date(now.getTime() + sys.bloodNearExpiryDays * DAY) } }).sort({ expiryDate: 1 }).limit(8).lean(),
    TransferRequest.countDocuments({ type: 'blood', toHospital: req.hospitalId, status: { $in: ['pending', 'accepted'] } }),
    TransferRequest.countDocuments({ type: 'blood', fromHospital: req.hospitalId, status: { $in: ['pending', 'accepted', 'dispatched'] } }),
    Task.countDocuments({ assignedTo: req.user._id, status: { $ne: 'done' } }),
    TransferRequest.find({ type: 'blood', $or: [{ fromHospital: req.hospitalId }, { toHospital: req.hospitalId }] }).populate('fromHospital toHospital', 'name').sort({ createdAt: -1 }).limit(6).lean(),
  ]);
  const s = buildSummary(avail, other, sys);
  const pendingScreening = await BloodUnit.countDocuments({ 'screening.status': 'pending', status: { $ne: 'disposed' } });
  ok(res, {
    role: req.user.role,
    hospital: req.user.hospital || null,
    cards: {
      available: s.totalAvailable, quarantined: s.byStatus.quarantined || 0, reserved: s.byStatus.reserved || 0, pendingScreening,
      lowGroups: s.groups.filter((g) => g.status !== 'ok').length, expiringSoon: expiring.length, incomingRequests: incoming, outgoingRequests: outgoing, openTasks: tasks,
    },
    groups: s.groups, threshold: s.threshold,
    expiringList: expiring.map((u) => withInfo(u, sys)),
    recentRequests: recent.map((r) => ({ _id: r._id, requestNumber: r.requestNumber, status: r.status, urgency: r.urgency, blood: r.blood, direction: String(r.toHospital._id) === String(req.hospitalId) ? 'incoming' : 'outgoing', other: String(r.toHospital._id) === String(req.hospitalId) ? r.fromHospital.name : r.toHospital.name, createdAt: r.createdAt })),
  });
}
