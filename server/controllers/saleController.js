import Sale from '../models/Sale.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import { AppError, asyncHandler, escapeRegex, ok, round2, DAY } from '../utils/helpers.js';
import { deductBatch, formatNumber, nextSequence, recordMovements, restoreBatch, scanAlerts } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { ROLES } from '../config/roles.js';
import { resolveBillingLineSpec, splitPaiseAcrossChunks } from '../utils/packaging.js';

// POST /api/sales
// Flow: validate -> allocate batches by FEFO -> atomically deduct -> save bill -> write movements.
// If anything fails after stock was deducted, the deductions are rolled back.
export const createSale = asyncHandler(async (req, res) => {
  const { items, customerName, customerPhone, paymentMethod = 'cash', idempotencyKey } = req.body;
  const rawDisc = req.body.discount;
  if (rawDisc !== undefined && rawDisc !== '' && rawDisc !== null && (typeof rawDisc === 'boolean' || !Number.isFinite(Number(rawDisc)) || Number(rawDisc) < 0)) {
    throw new AppError('Discount must be a valid non-negative number', 400);
  }
  let discount = Number(rawDisc) || 0;

  // Duplicate-submit protection: same key returns the already saved bill
  if (idempotencyKey) {
    const existing = await Sale.findOne({ idempotencyKey });
    if (existing) return res.status(200).json({ success: true, duplicate: true, message: 'This bill was already saved', data: existing });
  }
  if (!Array.isArray(items) || items.length === 0) throw new AppError('Add at least one medicine to the bill', 400);
  if (!['cash', 'upi', 'card'].includes(paymentMethod)) throw new AppError('Invalid payment method', 400);

  // Merge repeated items that share the same (medicineId, batchId, billingUnit),
  // while keeping mixed units (e.g. 1 strip + 5 loose tablets) as separate priced lines.
  const mergedLines = new Map();
  for (const it of items) {
    const qty = Number(it.quantity);
    if (!it.medicineId || typeof it.quantity === 'boolean' || it.quantity === '' || it.quantity === null || !Number.isInteger(qty) || qty <= 0) {
      throw new AppError('Every item needs a medicine and a whole-number quantity above 0', 400);
    }
    const unitKey = it.billingUnit ? String(it.billingUnit).toLowerCase().trim() : 'unit';
    const key = `${it.medicineId}|${it.batchId || ''}|${unitKey}`;
    const prev = mergedLines.get(key);
    mergedLines.set(key, {
      medicineId: it.medicineId,
      batchId: it.batchId || '',
      billingUnit: unitKey,
      quantity: (prev?.quantity || 0) + qty,
    });
  }

  // Load distinct medicines & eligible FEFO batches once per pool (medicineId|batchId)
  const medIds = [...new Set([...mergedLines.values()].map((x) => String(x.medicineId)))];
  const meds = await Medicine.find({ _id: { $in: medIds } });
  const medMap = new Map(meds.map((m) => [String(m._id), m]));

  // Validate line specs & calculate total base units required per (medicineId|batchId) pool
  const poolRequests = new Map();
  const resolvedItems = [];

  for (const reqItem of mergedLines.values()) {
    const med = medMap.get(String(reqItem.medicineId));
    if (!med || !med.isActive) throw new AppError('A medicine in this bill is not available', 404);

    // Load batches for the pool once
    const poolKey = `${reqItem.medicineId}|${reqItem.batchId || ''}`;
    let pool = poolRequests.get(poolKey);
    if (!pool) {
      const filter = {
        medicine: med._id,
        quantity: { $gt: 0 },
        expiryDate: { $gt: new Date() },
        status: 'active',
        isQuarantined: { $ne: true },
      };
      if (reqItem.batchId) filter._id = reqItem.batchId;
      const batches = await Batch.find(filter).sort({ expiryDate: 1, createdAt: 1 });
      const available = batches.reduce(
        (s, b) => s + Math.max(0, (b.quantity || 0) - (b.reservedQuantity || 0)),
        0
      );
      pool = {
        med,
        batches,
        available,
        remainingPerBatch: batches.map((b) => Math.max(0, (b.quantity || 0) - (b.reservedQuantity || 0))),
        totalRequestedBaseQty: 0,
      };
      poolRequests.set(poolKey, pool);
    }

    let spec;
    try {
      spec = resolveBillingLineSpec(med, reqItem, pool.batches[0] || null);
    } catch (err) {
      throw new AppError(err.message, err.statusCode || 400);
    }

    pool.totalRequestedBaseQty += spec.baseQuantity;
    resolvedItems.push({ poolKey, med, spec });
  }

  // Validate total pool stock availability (catches mixed 1 strip + 5 loose tablets vs total tablets)
  for (const pool of poolRequests.values()) {
    if (pool.available < pool.totalRequestedBaseQty) {
      const unitLabel = pool.med.allowLooseSale
        ? (pool.med.baseUnit || 'tablet').toLowerCase()
        : pool.med.unit;
      throw new AppError(
        `Only ${pool.available} ${unitLabel}(s) of ${pool.med.name} can be sold (expired or exchange-reserved stock is excluded)`,
        400
      );
    }
  }

  // 1) Allocate each requested line across FEFO batch remaining balances
  const batchTotals = new Map(); // batchId -> { batch, totalDeduct }
  const allocatedLines = []; // { med, spec, chunks: [{ batch, qty }] }

  for (const entry of resolvedItems) {
    const pool = poolRequests.get(entry.poolKey);
    let remaining = entry.spec.baseQuantity;
    const chunks = [];

    for (let i = 0; i < pool.batches.length && remaining > 0; i++) {
      const batchAvail = pool.remainingPerBatch[i];
      if (batchAvail <= 0) continue;
      const take = Math.min(batchAvail, remaining);
      pool.remainingPerBatch[i] -= take;
      remaining -= take;

      const batch = pool.batches[i];
      chunks.push({ batch, qty: take });

      const prevBatch = batchTotals.get(String(batch._id));
      batchTotals.set(String(batch._id), {
        med: entry.med,
        batch,
        totalDeduct: (prevBatch?.totalDeduct || 0) + take,
      });
    }

    // Recompute exact pricing for non-loose items if a specific batch override has a custom MRP
    let totalPaise = entry.spec.totalPaise;
    let unitPrice = entry.spec.unitPrice;
    if (!entry.med.allowLooseSale && chunks.length > 0) {
      const chunkPaiseSum = chunks.reduce(
        (s, ch) => s + Math.round((ch.batch.mrp || entry.med.mrp) * 100) * ch.qty,
        0
      );
      totalPaise = chunkPaiseSum;
      unitPrice = round2(chunks[0].batch.mrp || entry.med.mrp);
    }

    const chunkPaiseList =
      !entry.med.allowLooseSale && chunks.length > 0
        ? chunks.map((ch) => Math.round((ch.batch.mrp || entry.med.mrp) * 100) * ch.qty)
        : splitPaiseAcrossChunks(totalPaise, chunks.map((c) => c.qty));

    allocatedLines.push({
      med: entry.med,
      spec: { ...entry.spec, unitPrice, totalPaise },
      chunks: chunks.map((ch, idx) => ({
        ...ch,
        lineTotal: round2(chunkPaiseList[idx] / 100),
      })),
    });
  }

  // 2) Deduct atomically per batch; undo everything if one deduction fails
  const doneBatches = [];
  const balanceByBatch = new Map();
  const rollback = async () => {
    for (const d of doneBatches) await restoreBatch(d.batch._id, d.totalDeduct);
  };
  try {
    for (const entry of batchTotals.values()) {
      const updated = await deductBatch(entry.batch._id, entry.totalDeduct);
      if (!updated) {
        throw new AppError(
          `Stock of ${entry.med.name} (batch ${entry.batch.batchNumber}) just changed. Please review the bill and try again.`,
          409
        );
      }
      doneBatches.push(entry);
      balanceByBatch.set(String(entry.batch._id), updated.quantity);
    }

    // 3) Build invoice lines & movements preserving billed unit + base-unit quantities
    const lines = [];
    const movementDocs = [];

    for (const alloc of allocatedLines) {
      for (let idx = 0; idx < alloc.chunks.length; idx++) {
        const ch = alloc.chunks[idx];
        const isSplitStrip = alloc.chunks.length > 1 && alloc.spec.billingUnit === 'strip';
        const baseName = (alloc.med.baseUnit || 'tablet').toLowerCase();
        const chunkBilledQty =
          alloc.chunks.length === 1
            ? alloc.spec.billedQuantity
            : ch.qty;
        const chunkUnitLabel = isSplitStrip ? `${baseName} (strip split)` : alloc.spec.unitLabel;
        const chunkUnitPrice = isSplitStrip
          ? round2(alloc.spec.unitPrice / Math.max(1, alloc.spec.unitsPerStrip))
          : alloc.spec.unitPrice;

        lines.push({
          medicine: alloc.med._id,
          batch: ch.batch._id,
          medicineName: `${alloc.med.name}${alloc.med.strength ? ' ' + alloc.med.strength : ''}`,
          batchNumber: ch.batch.batchNumber,
          expiryDate: ch.batch.expiryDate,
          quantity: ch.qty, // base inventory units deducted
          billingUnit: alloc.spec.billingUnit,
          billedQuantity: chunkBilledQty,
          unitLabel: chunkUnitLabel,
          unitPrice: chunkUnitPrice,
          unitsPerStrip: alloc.spec.unitsPerStrip,
          mrp: chunkUnitPrice,
          gstPercent: alloc.med.gstPercent,
          costPrice: ch.batch.purchasePrice,
          lineTotal: ch.lineTotal,
        });

        movementDocs.push({
          medicine: alloc.med._id,
          batch: ch.batch._id,
          batchNumber: ch.batch.batchNumber,
          type: 'sale_out',
          direction: 'out',
          quantity: ch.qty,
          balanceAfter: balanceByBatch.get(String(ch.batch._id)) ?? 0,
          note:
            alloc.spec.billingUnit !== 'unit'
              ? `Billed ${alloc.spec.billedQuantity} ${alloc.spec.unitLabel}(s) (${ch.qty} base unit(s))`
              : undefined,
          performedBy: req.user._id,
        });
      }
    }

    const subtotalPaise = Math.round(lines.reduce((s, l) => s + Math.round(l.lineTotal * 100), 0));
    const subtotal = round2(subtotalPaise / 100);
    discount = Math.min(Math.max(round2(discount), 0), subtotal);
    const gstFull = lines.reduce((s, l) => s + (l.lineTotal * l.gstPercent) / (100 + l.gstPercent), 0); // MRP includes GST
    const gstAmount = round2(subtotal > 0 ? gstFull * (1 - discount / subtotal) : 0);
    const seq = await nextSequence('invoice');

    const sale = await Sale.create({
      invoiceNumber: formatNumber('INV', seq),
      customerName: customerName?.trim() || undefined,
      customerPhone,
      items: lines,
      subtotal,
      discount,
      gstAmount,
      total: round2(subtotal - discount),
      costTotal: round2(lines.reduce((s, l) => s + l.costPrice * l.quantity, 0)),
      paymentMethod,
      soldBy: req.user._id,
      idempotencyKey: idempotencyKey || undefined,
    });

    // 4) Audit trail
    await recordMovements(
      movementDocs.map((m) => ({
        ...m,
        reference: { model: 'Sale', id: sale._id, number: sale.invoiceNumber },
      }))
    );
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

