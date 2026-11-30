import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import StockMovement from '../models/StockMovement.js';
import { AppError, DAY, asyncHandler, escapeRegex, ok, round2 } from '../utils/helpers.js';
import { deductBatch, emptySummary, expiryInfo, fefoBatches, getSettings, getStockSummaryMap, recordMovements, scanAlerts, stockStatus } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';

const withInfo = (b, settings) => ({ ...b, ...expiryInfo(b.expiryDate, settings) });

// GET /api/stock/batches?medicine=&status=ok|near|critical|expired|empty&search=
export const listBatches = asyncHandler(async (req, res) => {
  const { medicine, status, search } = req.query;
  const settings = await getSettings();
  const filter = {};
  if (medicine) filter.medicine = medicine;
  if (status === 'empty') filter.quantity = 0;
  else if (req.query.includeEmpty !== 'true') filter.quantity = { $gt: 0 };
  let batches = await Batch.find(filter).populate('medicine', 'name genericName strength unit dosageForm').populate('supplier', 'name').sort({ expiryDate: 1 }).lean();
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    batches = batches.filter((b) => rx.test(b.batchNumber) || rx.test(b.medicine?.name || ''));
  }
  let rows = batches.map((b) => withInfo(b, settings));
  if (status && status !== 'empty') rows = rows.filter((b) => b.status === status);
  ok(res, rows);
});

// GET /api/stock/fefo/:medicineId -> sellable batches, first one is "sell first"
export const fefo = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const batches = await fefoBatches(req.params.medicineId).lean();
  ok(res, batches.map((b, i) => ({ ...withInfo(b, settings), sellFirst: i === 0 })));
});

// POST /api/stock/in  -> manual stock-in (new batch or top-up of an existing batch)
export const stockIn = asyncHandler(async (req, res) => {
  const { medicineId, batchNumber, expiryDate, manufactureDate, quantity, purchasePrice, mrp, supplierId, note } = req.body;
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) throw new AppError('Quantity must be a whole number greater than 0', 400);
  const med = await Medicine.findById(medicineId);
  if (!med) throw new AppError('Medicine not found', 404);
  const expiry = new Date(expiryDate);
  if (expiry <= new Date()) throw new AppError('Cannot add stock that is already expired', 400);
  if (manufactureDate && new Date(manufactureDate) >= expiry) throw new AppError('Manufacture date must be before expiry date', 400);

  const code = String(batchNumber).trim().toUpperCase();
  let batch = await Batch.findOne({ medicine: med._id, batchNumber: code });
  if (batch) {
    if (batch.expiryDate.toISOString().slice(0, 10) !== expiry.toISOString().slice(0, 10))
      throw new AppError(`Batch ${code} already exists with a different expiry date (${batch.expiryDate.toISOString().slice(0, 10)})`, 400);
    batch = await Batch.findByIdAndUpdate(batch._id, { $inc: { quantity: qty, initialQuantity: qty } }, { new: true });
  } else {
    batch = await Batch.create({
      medicine: med._id, batchNumber: code, expiryDate: expiry, manufactureDate: manufactureDate || undefined,
      purchasePrice: Number(purchasePrice), mrp: Number(mrp) || med.mrp, quantity: qty, initialQuantity: qty, supplier: supplierId || undefined,
    });
  }
  await recordMovements([{ medicine: med._id, batch: batch._id, batchNumber: batch.batchNumber, type: 'manual_in', direction: 'in', quantity: qty, balanceAfter: batch.quantity, note, performedBy: req.user._id }]);
  audit(req, 'stock.in', { entity: 'Batch', id: batch._id, summary: `Stock in: ${qty} x ${med.name} (batch ${batch.batchNumber})`, details: { qty, batch: batch.batchNumber } });
  scanAlerts();
  ok(res, batch, `Added ${qty} ${med.unit}(s) of ${med.name} to batch ${batch.batchNumber}`, 201);
});

const OUT_REASONS = { damage: 'damage_out', adjustment: 'adjustment_out', expired: 'expired_writeoff', supplier_return: 'supplier_return' };

// POST /api/stock/out  -> remove stock from ONE batch (damage, write-off, correction, return)
export const stockOut = asyncHandler(async (req, res) => {
  const { batchId, quantity, reason, note } = req.body;
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) throw new AppError('Quantity must be a whole number greater than 0', 400);
  const type = OUT_REASONS[reason];
  if (!type) throw new AppError('Choose a valid reason', 400);
  const batch = await Batch.findById(batchId).populate('medicine', 'name unit');
  if (!batch) throw new AppError('Batch not found', 404);
  const updated = await deductBatch(batch._id, qty, { allowExpired: true });
  if (!updated) throw new AppError(`Only ${batch.quantity} unit(s) available in batch ${batch.batchNumber}`, 400);
  await recordMovements([{ medicine: batch.medicine._id, batch: batch._id, batchNumber: batch.batchNumber, type, direction: 'out', quantity: qty, balanceAfter: updated.quantity, note, performedBy: req.user._id }]);
  audit(req, 'stock.out', { entity: 'Batch', id: batch._id, summary: `Stock out (${reason}): ${qty} x ${batch.medicine.name} (batch ${batch.batchNumber})`, details: { qty, reason } });
  scanAlerts();
  ok(res, updated, `Removed ${qty} ${batch.medicine.unit}(s) from batch ${batch.batchNumber}`);
});

// GET /api/stock/movements?type=&medicine=&from=&to=&limit=
export const listMovements = asyncHandler(async (req, res) => {
  const { type, medicine, from, to, direction } = req.query;
  const filter = {};
  if (type) filter.type = type;
  if (direction) filter.direction = direction;
  if (medicine) filter.medicine = medicine;
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(new Date(to).getTime() + DAY - 1);
  }
  const limit = Math.min(Number(req.query.limit) || 500, 2000);
  const rows = await StockMovement.find(filter).populate('medicine', 'name unit').populate('performedBy', 'name').sort({ createdAt: -1 }).limit(limit).lean();
  ok(res, rows);
});

// GET /api/stock/expiry -> everything expired or inside the "near expiry" window
export const expiryReport = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const limit = new Date(Date.now() + settings.nearExpiryDays * DAY);
  const batches = await Batch.find({ quantity: { $gt: 0 }, expiryDate: { $lte: limit } }).populate('medicine', 'name unit strength dosageForm').populate('supplier', 'name').sort({ expiryDate: 1 }).lean();
  const rows = batches.map((b) => ({ ...withInfo(b, settings), valueAtRisk: round2(b.quantity * b.purchasePrice) }));
  const summary = { expired: { batches: 0, units: 0, value: 0 }, critical: { batches: 0, units: 0, value: 0 }, near: { batches: 0, units: 0, value: 0 } };
  for (const r of rows) {
    const s = summary[r.status];
    if (s) {
      s.batches += 1; s.units += r.quantity; s.value = round2(s.value + r.valueAtRisk);
    }
  }
  ok(res, { rows, summary, settings: { nearExpiryDays: settings.nearExpiryDays, criticalExpiryDays: settings.criticalExpiryDays } });
});

// GET /api/stock/low -> medicines at or below reorder level (using sellable stock only)
export const lowStock = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const [meds, map] = await Promise.all([Medicine.find({ isActive: true }).populate('category', 'name').lean(), getStockSummaryMap(settings)]);
  const rows = meds
    .map((m) => {
      const s = map.get(String(m._id)) || emptySummary;
      return { ...m, sellable: s.sellable, expiredStock: s.expired, status: stockStatus(s.sellable, m.reorderLevel), suggestedQty: Math.max(m.reorderLevel * 2 - s.sellable, 0) };
    })
    .filter((m) => m.status !== 'ok')
    .sort((a, b) => a.sellable - b.sellable);
  ok(res, rows);
});
