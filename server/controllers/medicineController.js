import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import Sale from '../models/Sale.js';
import { AppError, asyncHandler, escapeRegex, ok } from '../utils/helpers.js';
import { emptySummary, getSettings, getStockSummaryMap, stockStatus } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';

const FIELDS = ['name', 'genericName', 'category', 'manufacturer', 'dosageForm', 'strength', 'unit', 'mrp', 'gstPercent', 'reorderLevel', 'barcode', 'rack', 'prescriptionRequired', 'description', 'isActive'];
const pick = (body) => Object.fromEntries(FIELDS.filter((f) => body[f] !== undefined).map((f) => [f, body[f] === '' ? undefined : body[f]]));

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

export const getMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.findById(req.params.id).populate('category', 'name').lean();
  if (!med) throw new AppError('Medicine not found', 404);
  ok(res, med);
});

export const createMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.create(pick(req.body));
  audit(req, 'medicine.create', { entity: 'Medicine', id: med._id, summary: `Added medicine ${med.name}` });
  ok(res, med, 'Medicine added', 201);
});

export const updateMedicine = asyncHandler(async (req, res) => {
  const med = await Medicine.findById(req.params.id);
  if (!med) throw new AppError('Medicine not found', 404);
  med.set(pick(req.body));
  await med.save();
  audit(req, 'medicine.update', { entity: 'Medicine', id: med._id, summary: `Edited medicine ${med.name}` });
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
