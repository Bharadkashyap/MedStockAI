import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import Hospital from '../models/Hospital.js';
import Sale from '../models/Sale.js';
import StockMovement from '../models/StockMovement.js';
import { AppError, DAY, asyncHandler, escapeRegex, ok, round2 } from '../utils/helpers.js';
import { deductBatch, emptySummary, expiryInfo, fefoBatches, getSettings, getStockSummaryMap, recordMovements, scanAlerts, stockStatus } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { generateUniqueBatchBarcode } from '../utils/barcode.js';
import { getPackagingConfig } from '../utils/packaging.js';

const withInfo = (b, settings) => {
  const exp = expiryInfo(b.expiryDate, settings);
  const totalQuantity = Number(b.quantity) || 0;
  const reservedQuantity = Number(b.reservedQuantity) || 0;
  const availableQuantity = Math.max(0, totalQuantity - reservedQuantity);
  let batchStockStatus = exp.status;
  if (totalQuantity <= 0) {
    batchStockStatus = 'empty';
  } else if (availableQuantity <= 0) {
    batchStockStatus = 'reserved';
  }
  return {
    ...b,
    ...exp,
    totalQuantity,
    reservedQuantity,
    availableQuantity,
    stockStatus: batchStockStatus,
  };
};

// GET /api/stock/batches?medicine=&status=ok|near|critical|expired|empty&search=
export const listBatches = asyncHandler(async (req, res) => {
  const { medicine, status, search } = req.query;
  const settings = await getSettings();
  const filter = {};
  if (medicine) filter.medicine = medicine;
  if (status === 'empty') filter.quantity = 0;
  else if (req.query.includeEmpty !== 'true') filter.quantity = { $gt: 0 };
  let batches = await Batch.find(filter).populate('medicine', 'name genericName strength unit dosageForm barcode allowLooseSale baseUnit unitsPerStrip stripSellingPrice tabletSellingPrice').populate('supplier', 'name').sort({ expiryDate: 1 }).lean();
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    batches = batches.filter((b) => rx.test(b.batchNumber) || rx.test(b.internalBarcode || '') || rx.test(b.medicine?.name || ''));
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
  const { medicineId, batchNumber, expiryDate, manufactureDate, quantity, purchasePrice, mrp, supplierId, note, entryUnit = 'unit' } = req.body;
  const rawQty = Number(quantity);
  if (!Number.isInteger(rawQty) || rawQty <= 0) throw new AppError('Quantity must be a whole number greater than 0', 400);
  const med = await Medicine.findById(medicineId);
  if (!med) throw new AppError('Medicine not found', 404);
  const expiry = new Date(expiryDate);
  if (expiry <= new Date()) throw new AppError('Cannot add stock that is already expired', 400);
  if (manufactureDate && new Date(manufactureDate) >= expiry) throw new AppError('Manufacture date must be before expiry date', 400);

  const pkg = getPackagingConfig(med);
  let qty = rawQty;
  let basePurchasePrice = Number(purchasePrice);
  let baseMrp = mrp !== undefined && mrp !== '' ? Number(mrp) : pkg.allowLooseSale ? pkg.tabletPrice : med.mrp;

  if (entryUnit === 'strip' && pkg.allowLooseSale) {
    qty = rawQty * pkg.unitsPerStrip;
    basePurchasePrice = Math.round((basePurchasePrice / pkg.unitsPerStrip) * 10000) / 10000;
    if (mrp !== undefined && mrp !== '') {
      baseMrp = round2(Number(mrp) / pkg.unitsPerStrip);
    }
  }

  const code = String(batchNumber).trim().toUpperCase();
  const hosp = req.hospitalId ? await Hospital.findById(req.hospitalId).select('code').lean() : null;
  let batch = await Batch.findOne({ medicine: med._id, batchNumber: code });
  if (batch) {
    if (batch.expiryDate.toISOString().slice(0, 10) !== expiry.toISOString().slice(0, 10))
      throw new AppError(`Batch ${code} already exists with a different expiry date (${batch.expiryDate.toISOString().slice(0, 10)})`, 400);
    const update = { $inc: { quantity: qty, initialQuantity: qty } };
    if (!batch.internalBarcode) {
      const generatedBarcode = await generateUniqueBatchBarcode({
        hospitalId: req.hospitalId,
        hospitalCode: hosp?.code,
        batchNumber: code,
      });
      update.$set = { internalBarcode: generatedBarcode, barcodeGeneratedAt: new Date() };
    }
    batch = await Batch.findByIdAndUpdate(batch._id, update, { new: true });
  } else {
    const internalBarcode = await generateUniqueBatchBarcode({
      hospitalId: req.hospitalId,
      hospitalCode: hosp?.code,
      batchNumber: code,
    });
    batch = await Batch.create({
      medicine: med._id,
      batchNumber: code,
      internalBarcode,
      barcodeGeneratedAt: new Date(),
      expiryDate: expiry,
      manufactureDate: manufactureDate || undefined,
      purchasePrice: basePurchasePrice,
      mrp: baseMrp,
      quantity: qty,
      initialQuantity: qty,
      supplier: supplierId || undefined,
    });
  }
  await recordMovements([{ medicine: med._id, batch: batch._id, batchNumber: batch.batchNumber, type: 'manual_in', direction: 'in', quantity: qty, balanceAfter: batch.quantity, note, performedBy: req.user._id }]);
  audit(req, 'stock.in', { entity: 'Batch', id: batch._id, summary: `Stock in: ${qty} x ${med.name} (batch ${batch.batchNumber})`, details: { qty, entryUnit, batch: batch.batchNumber, internalBarcode: batch.internalBarcode } });
  scanAlerts();
  const displayUnit = pkg.allowLooseSale ? pkg.baseUnit.toLowerCase() : med.unit;
  ok(res, batch, `Added ${qty} ${displayUnit}(s) of ${med.name} to batch ${batch.batchNumber}`, 201);
});

// POST /api/stock/batches/:id/barcode -> ensure / generate unique internal batch barcode for label printing
export const generateBatchBarcode = asyncHandler(async (req, res) => {
  const batch = await Batch.findById(req.params.id).populate('medicine', 'name genericName strength unit dosageForm barcode');
  if (!batch) throw new AppError('Batch not found', 404);

  const settings = await getSettings();
  if (batch.internalBarcode) {
    return ok(res, withInfo(batch.toObject(), settings), 'Batch barcode retrieved');
  }

  const hosp = req.hospitalId ? await Hospital.findById(req.hospitalId).select('code').lean() : null;
  const internalBarcode = await generateUniqueBatchBarcode({
    hospitalId: req.hospitalId,
    hospitalCode: hosp?.code,
    batchNumber: batch.batchNumber,
  });

  // Never allow duplicate internal barcode collision
  const dup = await Batch.exists({ internalBarcode, _id: { $ne: batch._id } });
  if (dup) throw new AppError('Internal batch barcode collision occurred. Please retry.', 409);

  batch.internalBarcode = internalBarcode;
  batch.barcodeGeneratedAt = new Date();
  await batch.save();

  audit(req, 'batch.barcode_generate', {
    entity: 'Batch',
    id: batch._id,
    summary: `Generated internal barcode ${internalBarcode} for ${batch.medicine?.name || 'medicine'} batch ${batch.batchNumber}`,
    details: { batchNumber: batch.batchNumber, internalBarcode },
  });

  ok(res, withInfo(batch.toObject(), settings), 'Batch barcode generated', 201);
});

const OUT_REASONS = { damage: 'damage_out', adjustment: 'adjustment_out', expired: 'expired_writeoff', supplier_return: 'supplier_return' };

// POST /api/stock/out  -> remove stock from ONE batch (damage, write-off, correction, return)
export const stockOut = asyncHandler(async (req, res) => {
  const { batchId, quantity, reason, note } = req.body;
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) {
    throw new AppError('Quantity must be a whole number greater than 0', 400);
  }
  const type = OUT_REASONS[reason];
  if (!type) throw new AppError('Choose a valid reason', 400);

  const batch = await Batch.findById(batchId).populate('medicine', 'name unit allowLooseSale baseUnit');
  if (!batch) throw new AppError('Batch not found', 404);

  const totalQty = Number(batch.quantity) || 0;
  const reservedQty = Number(batch.reservedQuantity) || 0;
  const availableQty = Math.max(0, totalQty - reservedQty);

  if (availableQty <= 0) {
    throw new AppError(
      `No available units in batch ${batch.batchNumber} to remove. ` +
      (reservedQty > 0 ? `All ${reservedQty} unit(s) are reserved for emergency transfer.` : 'Current quantity is 0.'),
      400
    );
  }

  if (qty > availableQty) {
    throw new AppError(
      `Cannot remove ${qty} unit(s). Only ${availableQty} unit(s) available in batch ${batch.batchNumber}` +
      (reservedQty > 0 ? ` (${reservedQty} unit(s) are reserved).` : '.'),
      400
    );
  }

  const updated = await deductBatch(batch._id, qty, { allowExpired: true });
  if (!updated) {
    throw new AppError(
      `Insufficient available stock in batch ${batch.batchNumber}. The stock may have been modified by another user or request.`,
      409
    );
  }

  const updatedAvail = Math.max(0, (updated.quantity || 0) - (updated.reservedQuantity || 0));

  await recordMovements([
    {
      medicine: batch.medicine._id,
      batch: batch._id,
      batchNumber: batch.batchNumber,
      type,
      direction: 'out',
      quantity: qty,
      balanceAfter: updated.quantity,
      note,
      performedBy: req.user._id,
    },
  ]);

  audit(req, 'stock.out', {
    entity: 'Batch',
    id: batch._id,
    summary: `Stock out (${reason}): ${qty} x ${batch.medicine.name} (batch ${batch.batchNumber})`,
    details: { qty, reason, previousAvailable: availableQty, remainingAvailable: updatedAvail },
  });

  scanAlerts();
  const displayUnit = batch.medicine?.allowLooseSale
    ? (batch.medicine.baseUnit || 'tablet').toLowerCase()
    : batch.medicine.unit;
  ok(
    res,
    {
      ...updated.toObject(),
      totalQuantity: updated.quantity,
      reservedQuantity: updated.reservedQuantity || 0,
      availableQuantity: updatedAvail,
    },
    `Removed ${qty} ${displayUnit}(s) from batch ${batch.batchNumber}. Remaining available: ${updatedAvail}`
  );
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
