// Physical stock counts: staff count, the Hospital Admin reviews the variance.
import StockCount from '../models/StockCount.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import Hospital from '../models/Hospital.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { notify } from './notificationController.js';
import { sendStockDiscrepancyEmail } from '../services/emailService.js';

// GET /api/counts/sheet -> medicine batches with the quantity the system expects (what the counter checks against)
export const medicineSheet = asyncHandler(async (req, res) => {
  const batches = await Batch.find({ quantity: { $gt: 0 } }).populate('medicine', 'name strength unit rack').sort({ 'medicine.name': 1 }).lean();
  ok(
    res,
    batches.map((b) => ({
      batchId: b._id,
      medicine: b.medicine?.name,
      strength: b.medicine?.strength,
      unit: b.medicine?.unit,
      rack: b.medicine?.rack,
      batchNumber: b.batchNumber,
      expiryDate: b.expiryDate,
      systemQty: b.quantity,
      reservedQty: b.reservedQuantity || 0,
      availableQty: Math.max(0, (b.quantity || 0) - (b.reservedQuantity || 0)),
    }))
  );
});

// POST /api/counts
//   medicine: { kind:'medicine', lines:[{ batchId, countedQty }], note }
//   blood:    { kind:'blood', unitNumbers:[ 'BAG-1', ... ], note }   (units scanned / physically found)
export const submitCount = asyncHandler(async (req, res) => {
  const { kind, note } = req.body;
  const expectKind = req.user.role === ROLES.PHARMACIST ? 'medicine' : 'blood';
  if (kind !== expectKind) throw new AppError(`Your role can only submit ${expectKind} counts`, 403);
  const doc = { kind, note, countedBy: req.user._id };
  if (kind === 'medicine') {
    if (!Array.isArray(req.body.lines) || !req.body.lines.length) throw new AppError('Enter the counted quantity for at least one batch', 400);
    const batches = await Batch.find({ _id: { $in: req.body.lines.map((l) => l.batchId) } }).populate('medicine', 'name').lean();
    const map = new Map(batches.map((b) => [String(b._id), b]));
    doc.lines = req.body.lines.map((l) => {
      const b = map.get(String(l.batchId));
      const counted = Number(l.countedQty);
      if (!b || !Number.isInteger(counted) || counted < 0) throw new AppError('Every counted line needs a valid batch and a whole-number quantity (0 or more)', 400);
      return { batch: b._id, medicineName: b.medicine?.name, batchNumber: b.batchNumber, systemQty: b.quantity, countedQty: counted, variance: counted - b.quantity };
    });
    doc.totals = { systemQty: doc.lines.reduce((s, l) => s + l.systemQty, 0), countedQty: doc.lines.reduce((s, l) => s + l.countedQty, 0), variance: doc.lines.reduce((s, l) => s + l.variance, 0), linesWithVariance: doc.lines.filter((l) => l.variance !== 0).length };
  } else {
    const found = [...new Set((req.body.unitNumbers || []).map((u) => String(u).trim().toUpperCase()).filter(Boolean))];
    if (!found.length) throw new AppError('Scan or enter at least one unit number', 400);
    const expected = await BloodUnit.find({ status: { $in: ['available', 'reserved', 'quarantined'] } }).lean();
    const expectedSet = new Set(expected.map((u) => u.unitNumber));
    const missing = expected.filter((u) => !found.includes(u.unitNumber)).map((u) => ({ unitNumber: u.unitNumber, bloodGroup: u.bloodGroup, component: u.component }));
    const unknown = found.filter((n) => !expectedSet.has(n));
    doc.blood = { expected: expected.length, found: found.length - unknown.length, missing, unknown };
    doc.totals = { systemQty: expected.length, countedQty: found.length - unknown.length, variance: -missing.length, linesWithVariance: missing.length + unknown.length };
  }
  const c = await StockCount.create(doc);
  notify({ hospital: req.hospitalId, audience: ['hospital_admin'], type: 'approval', severity: doc.totals.linesWithVariance ? 'warning' : 'info', title: `${kind === 'medicine' ? 'Medicine' : 'Blood'} stock count submitted`, message: doc.totals.linesWithVariance ? `${doc.totals.linesWithVariance} item(s) with variance. Please review.` : 'No variance found.', link: '/approvals' });
  if (doc.totals.linesWithVariance > 0) {
    (async () => {
      try {
        const hosp = await Hospital.findById(req.hospitalId).select('name').lean();
        const varianceLines = kind === 'medicine'
          ? (doc.lines || []).filter((l) => l.variance !== 0)
          : (doc.blood?.missing || []).map((m) => ({ unitNumber: m.unitNumber, bloodGroup: m.bloodGroup, component: m.component, systemQty: 1, countedQty: 0, variance: -1 }));

        sendStockDiscrepancyEmail({
          hospitalId: req.hospitalId,
          hospitalName: hosp?.name || 'MedStock Hospital',
          kind,
          countNumber: `SC-${c._id.toString().slice(-6).toUpperCase()}`,
          countedByName: req.user.name,
          varianceLines,
          totals: doc.totals,
        }).catch(() => {});
      } catch (err) {
        console.error('Stock discrepancy email error:', err.message);
      }
    })();
  }
  audit(req, 'count.submit', { entity: 'StockCount', id: c._id, summary: `${kind} stock count submitted (${doc.totals.linesWithVariance} variance line(s))` });
  ok(res, c, 'Stock count submitted for review', 201);
});

export const listCounts = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.user.role === ROLES.PHARMACIST) { filter.kind = 'medicine'; filter.countedBy = req.user._id; }
  else if (req.user.role === ROLES.BLOOD_BANK) { filter.kind = 'blood'; filter.countedBy = req.user._id; }
  ok(res, await StockCount.find(filter).populate('countedBy', 'name').populate('reviewedBy', 'name').sort({ createdAt: -1 }).limit(200).lean());
});

export const reviewCount = asyncHandler(async (req, res) => {
  const c = await StockCount.findOneAndUpdate({ _id: req.params.id, status: 'submitted' }, { status: 'reviewed', reviewedBy: req.user._id, reviewedAt: new Date(), reviewNote: req.body.note }, { new: true });
  if (!c) throw new AppError('Count not found or already reviewed', 404);
  notify({ hospital: req.hospitalId, user: c.countedBy, type: 'approval', title: 'Your stock count was reviewed', message: req.body.note || 'The Hospital Admin reviewed your count.' });
  audit(req, 'count.review', { entity: 'StockCount', id: c._id, summary: `Reviewed ${c.kind} stock count` });
  ok(res, c, 'Count marked as reviewed');
});
