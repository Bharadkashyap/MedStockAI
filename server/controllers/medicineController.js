import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import Sale from '../models/Sale.js';
import StockMovement from '../models/StockMovement.js';
import { AppError, asyncHandler, escapeRegex, ok, round2 } from '../utils/helpers.js';
import { emptySummary, getSettings, getStockSummaryMap, stockStatus } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import { normalizeBarcode } from '../utils/barcode.js';

const FIELDS = [
  'name', 'genericName', 'category', 'manufacturer', 'dosageForm', 'strength', 'unit',
  'mrp', 'gstPercent', 'reorderLevel', 'barcode', 'rack', 'prescriptionRequired', 'description', 'isActive',
  'allowLooseSale', 'baseUnit', 'unitsPerStrip', 'stripsPerBox', 'stripSellingPrice', 'tabletSellingPrice',
];
const pick = (body) => Object.fromEntries(FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f] === '' ? undefined : body[f]]));

function applyPackagingValidation(data, existing = null) {
  const allowLoose =
    data.allowLooseSale !== undefined ? Boolean(data.allowLooseSale) : Boolean(existing?.allowLooseSale);

  if (!allowLoose) {
    if (data.allowLooseSale === false) {
      data.unitsPerStrip = 1;
      data.stripSellingPrice = undefined;
      data.tabletSellingPrice = undefined;
      data.stripsPerBox = undefined;
    }
    return data;
  }

  data.allowLooseSale = true;
  const dosage = data.dosageForm || existing?.dosageForm || 'Tablet';
  data.baseUnit = data.baseUnit || existing?.baseUnit || (dosage === 'Capsule' ? 'Capsule' : 'Tablet');
  if (!['Tablet', 'Capsule'].includes(data.baseUnit)) {
    throw new AppError('Base unit for loose billing must be Tablet or Capsule', 400);
  }

  const rawUnits = data.unitsPerStrip !== undefined ? Number(data.unitsPerStrip) : Number(existing?.unitsPerStrip || 10);
  if (!Number.isInteger(rawUnits) || rawUnits < 1) {
    throw new AppError('Units per strip must be a whole number of at least 1', 400);
  }
  data.unitsPerStrip = rawUnits;

  if (data.stripsPerBox !== undefined) {
    const boxes = Number(data.stripsPerBox);
    if (!Number.isInteger(boxes) || boxes < 1) {
      throw new AppError('Strips per box must be a whole number of at least 1', 400);
    }
    data.stripsPerBox = boxes;
  }

  const rawStripPrice =
    data.stripSellingPrice !== undefined
      ? Number(data.stripSellingPrice)
      : data.mrp !== undefined
      ? Number(data.mrp)
      : Number(existing?.stripSellingPrice ?? existing?.mrp);

  if (Number.isNaN(rawStripPrice) || rawStripPrice < 0) {
    throw new AppError('Selling price per strip must be 0 or more', 400);
  }
  data.stripSellingPrice = round2(rawStripPrice);
  data.mrp = data.stripSellingPrice;

  const wasLoose = Boolean(existing?.allowLooseSale);
  const rawTabPrice =
    data.tabletSellingPrice !== undefined
      ? Number(data.tabletSellingPrice)
      : wasLoose &&
        existing?.tabletSellingPrice !== undefined &&
        existing?.tabletSellingPrice !== null &&
        data.stripSellingPrice === existing?.stripSellingPrice &&
        data.unitsPerStrip === existing?.unitsPerStrip
      ? Number(existing.tabletSellingPrice)
      : round2(data.stripSellingPrice / data.unitsPerStrip);

  if (Number.isNaN(rawTabPrice) || rawTabPrice < 0) {
    throw new AppError('Selling price per tablet must be 0 or more', 400);
  }
  data.tabletSellingPrice = round2(rawTabPrice);

  return data;
}

async function ensureUniqueMedicineBarcode(barcode, excludeMedId = null) {
  if (!barcode) return;
  const medFilter = { barcode };
  if (excludeMedId) medFilter._id = { $ne: excludeMedId };
  const existingMed = await Medicine.findOne(medFilter).select('name strength').lean();
  if (existingMed) {
    throw new AppError(
      `Barcode "${barcode}" is already registered to ${existingMed.name}${existingMed.strength ? ` (${existingMed.strength})` : ''}`,
      409
    );
  }
  const existingBatch = await Batch.findOne({ internalBarcode: barcode.toUpperCase() }).select('batchNumber').lean();
  if (existingBatch) {
    throw new AppError(
      `Barcode "${barcode}" conflicts with internal batch barcode of batch ${existingBatch.batchNumber}`,
      409
    );
  }
}

// GET /api/medicines?search=&category=&active=all&sellable=true
export const listMedicines = asyncHandler(async (req, res) => {
  const { search, category, active, sellable } = req.query;
  const filter = {};
  if (active !== 'all') filter.isActive = true;
  if (category) filter.category = category;
  if (search) {
    const rx = new RegExp(escapeRegex(search), 'i');
    filter.$or = [{ name: rx }, { genericName: rx }, { manufacturer: rx }, { barcode: rx }];
  }
  const settings = await getSettings();
  const [meds, map] = await Promise.all([Medicine.find(filter).populate('category', 'name').sort({ name: 1 }).lean(), getStockSummaryMap(settings)]);
  let rows = meds.map((m) => {
    const stock = map.get(String(m._id)) || emptySummary;
    return { ...m, stock, stockStatus: stockStatus(stock.sellable, m.reorderLevel) };
  });
  if (sellable === 'true') rows = rows.filter((m) => m.stock.sellable > 0);
  ok(res, rows);
});

// GET /api/medicines/barcode/:code -> instant check for barcode registration
export const lookupByBarcode = asyncHandler(async (req, res) => {
  const code = normalizeBarcode(req.params.code);
  if (!code) throw new AppError('Barcode is required', 400);
  const med = await Medicine.findOne({ barcode: code }).populate('category', 'name').lean();
  if (!med) {
    return ok(res, { found: false, barcode: code, medicine: null });
  }
  const settings = await getSettings();
  const map = await getStockSummaryMap(settings);
  const stock = map.get(String(med._id)) || emptySummary;
  ok(res, {
    found: true,
    barcode: code,
    medicine: { ...med, stock, stockStatus: stockStatus(stock.sellable, med.reorderLevel) },
  });
});

export const getMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.findById(req.params.id).populate('category', 'name').lean();
  if (!med) throw new AppError('Medicine not found', 404);
  ok(res, med);
});

export const createMedicine = asyncHandler(async (req, res) => {
  const data = applyPackagingValidation(pick(req.body));
  if (data.barcode !== undefined) {
    data.barcode = normalizeBarcode(data.barcode) || undefined;
  }
  await ensureUniqueMedicineBarcode(data.barcode);

  const med = await Medicine.create(data);
  audit(req, 'medicine.create', {
    entity: 'Medicine',
    id: med._id,
    summary: `Added medicine ${med.name}${med.barcode ? ` (barcode ${med.barcode})` : ''}`,
    details: med.barcode ? { barcode: med.barcode } : undefined,
  });
  ok(res, med, 'Medicine added', 201);
});

export const updateMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.findById(req.params.id);
  if (!med) throw new AppError('Medicine not found', 404);

  const previousBarcode = med.barcode || '';
  const hasBarcodeField = Object.prototype.hasOwnProperty.call(req.body, 'barcode');
  const nextBarcode = hasBarcodeField ? normalizeBarcode(req.body.barcode) : previousBarcode;

  if (hasBarcodeField && previousBarcode && !nextBarcode) {
    const hasRefs =
      (await Sale.exists({ 'items.medicine': med._id })) ||
      (await StockMovement.exists({ medicine: med._id })) ||
      (await Batch.exists({ medicine: med._id }));
    if (hasRefs) {
      throw new AppError(
        `Cannot delete barcode "${previousBarcode}" because ${med.name} has existing batch or transaction references`,
        400
      );
    }
  }

  if (hasBarcodeField && nextBarcode && nextBarcode !== previousBarcode) {
    await ensureUniqueMedicineBarcode(nextBarcode, med._id);
  }

  const data = applyPackagingValidation(pick(req.body), med);
  if (hasBarcodeField) {
    data.barcode = nextBarcode || undefined;
  }

  med.set(data);
  if (hasBarcodeField && !nextBarcode) {
    med.barcode = undefined;
  }
  if (data.allowLooseSale === false) {
    med.stripSellingPrice = undefined;
    med.tabletSellingPrice = undefined;
    med.stripsPerBox = undefined;
  }
  await med.save();

  audit(req, 'medicine.update', { entity: 'Medicine', id: med._id, summary: `Edited medicine ${med.name}` });
  if (hasBarcodeField && nextBarcode !== previousBarcode) {
    audit(req, 'medicine.barcode_update', {
      entity: 'Medicine',
      id: med._id,
      summary: `Updated barcode of ${med.name}: ${previousBarcode || '(none)'} -> ${nextBarcode || '(cleared)'}`,
      details: { previousBarcode: previousBarcode || null, newBarcode: nextBarcode || null },
    });
  }

  ok(res, med, 'Medicine updated');
});

// Medicines that already have stock history are deactivated instead of deleted, so old bills stay valid.
export const deleteMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.findById(req.params.id);
  if (!med) throw new AppError('Medicine not found', 404);
  const stock = await Batch.aggregate([{ $match: { medicine: med._id } }, { $group: { _id: null, q: { $sum: '$quantity' }, n: { $sum: 1 } } }]);
  if (stock[0]?.q > 0) throw new AppError(`Cannot remove: ${stock[0].q} units are still in stock. Sell or write them off first.`, 400);
  const used = stock[0]?.n > 0 || (await Sale.exists({ 'items.medicine': med._id }));
  if (used) {
    med.isActive = false;
    await med.save();
    audit(req, 'medicine.deactivate', { entity: 'Medicine', id: med._id, summary: `Deactivated medicine ${med.name}` });
    return ok(res, med, 'Medicine has stock history, so it was deactivated instead of deleted');
  }
  await med.deleteOne();
  audit(req, 'medicine.delete', { entity: 'Medicine', id: med._id, summary: `Deleted medicine ${med.name}` });
  ok(res, null, 'Medicine deleted');
});
