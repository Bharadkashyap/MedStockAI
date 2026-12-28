// Staff REPORT damaged / expired / unsuitable stock. Only the Hospital Admin FINALISES the disposal.
import Disposal from '../models/Disposal.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import { AppError, asyncHandler, ok, round2 } from '../utils/helpers.js';
import { deductBatch, recordMovements, scanAlerts } from '../utils/inventory.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { notify } from './notificationController.js';

const MOVE_TYPE = { damaged: 'damage_out', expired: 'expired_writeoff', other: 'adjustment_out' };

// POST /api/disposals  (Pharmacist, medicine). Blood units are reported through POST /api/blood/units/:id/quarantine.
export const reportMedicine = asyncHandler(async (req, res) => {
  const { batchId, quantity, reason, note } = req.body;
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1) throw new AppError('Quantity must be a whole number above 0', 400);
  if (!MOVE_TYPE[reason]) throw new AppError('Reason must be damaged, expired or other', 400);
  const batch = await Batch.findById(batchId).populate('medicine', 'name unit');
  if (!batch) throw new AppError('Batch not found', 404);
  const pending = await Disposal.aggregate([{ $match: { batch: batch._id, status: 'pending' } }, { $group: { _id: null, n: { $sum: '$quantity' } } }]);
  const pendingQty = pending[0]?.n || 0;
  const reservedQty = Number(batch.reservedQuantity) || 0;
  const availableForDisposal = Math.max(0, (batch.quantity || 0) - reservedQty - pendingQty);

  if (availableForDisposal <= 0) {
    throw new AppError(
      `No available units in batch ${batch.batchNumber} to report for disposal. ` +
      (reservedQty > 0 ? `${reservedQty} unit(s) are reserved for exchange, ` : '') +
      (pendingQty > 0 ? `${pendingQty} unit(s) are already reported.` : 'Stock is 0.'),
      400
    );
  }

  if (qty > availableForDisposal) {
    throw new AppError(
      `Cannot report ${qty} unit(s). Only ${availableForDisposal} unit(s) available for disposal in batch ${batch.batchNumber}` +
      (reservedQty > 0 ? ` (${reservedQty} reserved, ${pendingQty} already reported)` : ` (${pendingQty} already reported)`),
      400
    );
  }
  const d = await Disposal.create({
    kind: 'medicine', reason, note, batch: batch._id, medicine: batch.medicine._id, medicineName: batch.medicine.name, batchNumber: batch.batchNumber, quantity: qty,
    valueAtCost: round2(qty * batch.purchasePrice), reportedBy: req.user._id,
  });
  notify({ hospital: req.hospitalId, audience: ['hospital_admin'], type: 'disposal', severity: 'warning', title: `Disposal approval needed: ${batch.medicine.name}`, message: `${qty} unit(s) of batch ${batch.batchNumber} reported as ${reason} by ${req.user.name}.`, link: '/approvals' });
  audit(req, 'disposal.report', { entity: 'Disposal', id: d._id, summary: `Reported ${qty} x ${batch.medicine.name} (batch ${batch.batchNumber}) as ${reason}` });
  ok(res, d, 'Reported. The Hospital Admin must approve before the stock is removed.', 201);
});

// GET /api/disposals?status=&kind=
export const listDisposals = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status) filter.status = req.query.status;
  if (req.user.role === ROLES.PHARMACIST) { filter.kind = 'medicine'; filter.reportedBy = req.user._id; }
  else if (req.user.role === ROLES.BLOOD_BANK) { filter.kind = 'blood'; filter.reportedBy = req.user._id; }
  else if (req.query.kind) filter.kind = req.query.kind;
  ok(res, await Disposal.find(filter).populate('reportedBy', 'name').populate('decidedBy', 'name').sort({ createdAt: -1 }).limit(500).lean());
});

// POST /api/disposals/:id/approve  (Hospital Admin)
export const approve = asyncHandler(async (req, res) => {
  const d = await Disposal.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status: 'approved', decidedBy: req.user._id, decidedAt: new Date(), decisionNote: req.body.note });
  if (!d) throw new AppError('Disposal report not found or already decided', 404);
  try {
    if (d.kind === 'medicine') {
      const updated = await deductBatch(d.batch, d.quantity, { allowExpired: true });
      if (!updated) throw new AppError('Stock of this batch is now lower than the reported quantity. Reject this report and ask for a new one.', 400);
      await recordMovements([{ medicine: d.medicine, batch: d.batch, batchNumber: d.batchNumber, type: MOVE_TYPE[d.reason] || 'adjustment_out', direction: 'out', quantity: d.quantity, balanceAfter: updated.quantity, note: `Disposal approved. ${d.note || ''}`.trim(), performedBy: req.user._id }]);
      scanAlerts();
    } else {
      await BloodUnit.updateOne({ _id: d.bloodUnit }, { status: 'disposed' });
    }
  } catch (err) {
    await Disposal.updateOne({ _id: d._id }, { status: 'pending', $unset: { decidedBy: 1, decidedAt: 1, decisionNote: 1 } });
    throw err;
  }
  notify({ hospital: req.hospitalId, user: d.reportedBy, type: 'disposal', title: 'Disposal approved', message: d.kind === 'medicine' ? `${d.quantity} x ${d.medicineName} removed from stock.` : `Unit ${d.unitNumber} disposed.` });
  audit(req, 'disposal.approve', { entity: 'Disposal', id: d._id, summary: d.kind === 'medicine' ? `Approved disposal of ${d.quantity} x ${d.medicineName} (${d.batchNumber})` : `Approved disposal of blood unit ${d.unitNumber}` });
  ok(res, d, 'Disposal approved and stock updated');
});

export const reject = asyncHandler(async (req, res) => {
  const d = await Disposal.findOneAndUpdate({ _id: req.params.id, status: 'pending' }, { status: 'rejected', decidedBy: req.user._id, decidedAt: new Date(), decisionNote: req.body.note });
  if (!d) throw new AppError('Disposal report not found or already decided', 404);
  if (d.kind === 'blood') {
    const u = await BloodUnit.findById(d.bloodUnit);
    // a unit that is still suitable goes back on the shelf; anything else stays quarantined
    if (u && u.status === 'quarantined' && u.screening.status === 'passed' && u.expiryDate > new Date()) { u.status = 'available'; await u.save(); }
  }
  notify({ hospital: req.hospitalId, user: d.reportedBy, type: 'disposal', title: 'Disposal report rejected', message: req.body.note || 'The Hospital Admin did not approve the disposal.' });
  audit(req, 'disposal.reject', { entity: 'Disposal', id: d._id, summary: `Rejected disposal report (${d.kind})` });
  ok(res, d, 'Report rejected');
});
