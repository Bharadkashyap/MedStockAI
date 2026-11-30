import Sale from '../models/Sale.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import { AppError, asyncHandler, escapeRegex, ok, round2, DAY } from '../utils/helpers.js';
import { deductBatch, formatNumber, nextSequence, recordMovements, restoreBatch, scanAlerts } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { ROLES } from '../config/roles.js';

// POST /api/sales
// Flow: validate -> allocate batches by FEFO -> atomically deduct -> save bill -> write movements.
// If anything fails after stock was deducted, the deductions are rolled back.
export const createSale = asyncHandler(async (req, res) => {
  const { items, customerName, customerPhone, paymentMethod = 'cash', idempotencyKey } = req.body;
  let discount = Number(req.body.discount) || 0;

  // Duplicate-submit protection: same key returns the already saved bill
  if (idempotencyKey) {
    const existing = await Sale.findOne({ idempotencyKey });
    if (existing) return res.status(200).json({ success: true, duplicate: true, message: 'This bill was already saved', data: existing });
  }
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Add at least one medicine to the bill', 400);
  if (!['cash', 'upi', 'card'].includes(paymentMethod)) throw new AppError('Invalid payment method', 400);

  // merge repeated medicines (and optional chosen batch)
  const wanted = new Map();
  for (const it of items) {
    const qty = Number(it.quantity);
    if (!it.medicineId || !Number.isInteger(qty) || qty <= 0) throw new AppError('Every item needs a medicine and a whole-number quantity above 0', 400);
    const key = `${it.medicineId}|${it.batchId || ''}`;
    wanted.set(key, (wanted.get(key) || 0) + qty);
  }

  // 1) allocate batches (FEFO)
  const allocations = [];
  for (const [key, qty] of wanted) {
    const [medicineId, batchId] = key.split('|');
    const med = await Medicine.findById(medicineId);
    if (!med || !med.isActive) throw new AppError('A medicine in this bill is not available', 404);
    const filter = { medicine: med._id, quantity: { $gt: 0 }, expiryDate: { $gt: new Date() }, status: 'active', isQuarantined: { $ne: true } }; // expired or quarantined stock never selectable
    if (batchId) filter._id = batchId;
    const batches = await Batch.find(filter).sort({ expiryDate: 1, createdAt: 1 });
    const available = batches.reduce((s, b) => s + b.quantity, 0);
    if (available < qty) throw new AppError(`Only ${available} ${med.unit}(s) of ${med.name} can be sold (expired stock is excluded)`, 400);
    let remaining = qty;
    for (const b of batches) {
      if (remaining <= 0) break;
      const take = Math.min(b.quantity, remaining);
      allocations.push({ med, batch: b, qty: take });
      remaining -= take;
    }
  }

  // 2) deduct atomically; undo everything if one deduction fails
  const done = [];
  const rollback = async () => { for (const d of done) await restoreBatch(d.batch._id, d.qty); };
  try {
    for (const a of allocations) {
      const updated = await deductBatch(a.batch._id, a.qty);
      if (!updated) throw new AppError(`Stock of ${a.med.name} (batch ${a.batch.batchNumber}) just changed. Please review the bill and try again.`, 409);
      done.push({ ...a, balanceAfter: updated.quantity });
    }

    // 3) build the bill
    const lines = done.map((d) => ({
      medicine: d.med._id, batch: d.batch._id, medicineName: `${d.med.name}${d.med.strength ? ' ' + d.med.strength : ''}`, batchNumber: d.batch.batchNumber, expiryDate: d.batch.expiryDate,
      quantity: d.qty, mrp: d.batch.mrp || d.med.mrp, gstPercent: d.med.gstPercent, costPrice: d.batch.purchasePrice, lineTotal: round2(d.qty * (d.batch.mrp || d.med.mrp)),
    }));
    const subtotal = round2(lines.reduce((s, l) => s + l.lineTotal, 0));
    discount = Math.min(Math.max(discount, 0), subtotal);
    const gstFull = lines.reduce((s, l) => s + (l.lineTotal * l.gstPercent) / (100 + l.gstPercent), 0); // MRP includes GST
    const gstAmount = round2(subtotal > 0 ? gstFull * (1 - discount / subtotal) : 0);
    const seq = await nextSequence('invoice');

    const sale = await Sale.create({
      invoiceNumber: formatNumber('INV', seq), customerName: customerName?.trim() || undefined, customerPhone, items: lines, subtotal, discount,
      gstAmount, total: round2(subtotal - discount), costTotal: round2(lines.reduce((s, l) => s + l.costPrice * l.quantity, 0)), paymentMethod, soldBy: req.user._id, idempotencyKey: idempotencyKey || undefined,
    });

    // 4) audit trail
    await recordMovements(done.map((d) => ({
      medicine: d.med._id, batch: d.batch._id, batchNumber: d.batch.batchNumber, type: 'sale_out', direction: 'out', quantity: d.qty, balanceAfter: d.balanceAfter,
      reference: { model: 'Sale', id: sale._id, number: sale.invoiceNumber }, performedBy: req.user._id,
    })));
    audit(req, 'sale.create', { entity: 'Sale', id: sale._id, summary: `Bill ${sale.invoiceNumber} saved (total ${sale.total})` });
    scanAlerts();
    ok(res, sale, `Bill ${sale.invoiceNumber} saved`, 201);
  } catch (err) {
    await rollback();
    // two identical requests racing: return the one that won
    if (err.code === 11000 && idempotencyKey) {
      const existing = await Sale.findOne({ idempotencyKey });
      if (existing) return res.status(200).json({ success: true, duplicate: true, message: 'This bill was already saved', data: existing });
    }
    throw err;
  }
});

// GET /api/sales?from=&to=&search=&paymentMethod=   (a Pharmacist only sees own bills, the Hospital Admin sees all)
export const listSales = asyncHandler(async (req, res) => {
  const { from, to, search, paymentMethod } = req.query;
  const filter = {};
  if (req.user.role !== ROLES.HOSPITAL_ADMIN) filter.soldBy = req.user._id;
  else if (req.query.soldBy) filter.soldBy = req.query.soldBy;
  if (paymentMethod) filter.paymentMethod = paymentMethod;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(new Date(to).getTime() + DAY - 1);
  }
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ invoiceNumber: rx }, { customerName: rx }, { customerPhone: rx }];
  }
  const sales = await Sale.find(filter).populate('soldBy', 'name').sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 500, 1000)).lean();
  ok(res, sales);
});

export const getSale = asyncHandler(async (req, res) => {
  const sale = await Sale.findById(req.params.id).populate('soldBy', 'name').lean();
  if (!sale) throw new AppError('Bill not found', 404);
  if (req.user.role !== ROLES.HOSPITAL_ADMIN && String(sale.soldBy._id) !== String(req.user._id)) throw new AppError('You can only open your own bills', 403);
  ok(res, sale);
});

// POST /api/sales/:id/cancel
// Cancels a sale and atomically restores deducted inventory to original batches
export const cancelSale = asyncHandler(async (req, res) => {
  const sale = await Sale.findById(req.params.id);
  if (!sale) throw new AppError('Bill not found', 404);
  if (sale.status === 'cancelled') throw new AppError('This bill has already been cancelled', 400);

  // Pharmacist who sold it or Hospital Admin can cancel
  if (req.user.role !== ROLES.HOSPITAL_ADMIN && String(sale.soldBy) !== String(req.user._id)) {
    throw new AppError('You are not authorized to cancel this bill', 403);
  }

  // Atomically restore quantity back to each batch
  const movements = [];
  for (const item of sale.items) {
    if (item.batch && item.quantity > 0) {
      await restoreBatch(item.batch, item.quantity);
      const batchDoc = await Batch.findById(item.batch).select('quantity').lean();
      movements.push({
        medicine: item.medicine,
        batch: item.batch,
        batchNumber: item.batchNumber,
        type: 'sale_return',
        direction: 'in',
        quantity: item.quantity,
        balanceAfter: batchDoc?.quantity ?? item.quantity,
        reference: { model: 'Sale', id: sale._id, number: sale.invoiceNumber },
        note: req.body?.reason ? `Bill cancellation: ${req.body.reason}` : 'Bill cancellation and stock restored',
        performedBy: req.user._id,
      });
    }
  }

  if (movements.length > 0) {
    await recordMovements(movements);
  }

  sale.status = 'cancelled';
  sale.cancelledAt = new Date();
  sale.cancelledBy = req.user._id;
  sale.cancelReason = req.body?.reason?.trim() || 'Cancelled by staff';
  await sale.save();

  audit(req, 'sale.cancel', {
    entity: 'Sale',
    id: sale._id,
    summary: `Bill ${sale.invoiceNumber} cancelled (refund ₹${sale.total}) and stock restored`,
  });

  scanAlerts();
  ok(res, sale, `Bill ${sale.invoiceNumber} cancelled and stock restored successfully`);
});

