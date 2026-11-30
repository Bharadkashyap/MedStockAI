// QR / barcode lookup. A USB scanner (types the code + Enter), the phone camera, or manual typing all end up here.
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import { AppError, asyncHandler, ok, DAY } from '../utils/helpers.js';
import { emptySummary, expiryInfo, getSettings, getStockSummaryMap, stockStatus } from '../utils/inventory.js';
import { getSystemSettings } from '../utils/inventory.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';

// GET /api/scan/:code
export const scan = asyncHandler(async (req, res) => {
  const code = String(req.params.code || '').trim();
  if (!code) throw new AppError('Empty code', 400);
  const role = req.user.role;
  const canMed = role !== ROLES.BLOOD_BANK;
  const canBlood = role !== ROLES.PHARMACIST;
  const upper = code.toUpperCase();

  if (canMed) {
    const settings = await getSettings();
    let med = await Medicine.findOne({ barcode: code }).populate('category', 'name').lean();
    let batchHit = null;
    if (!med) {
      const batches = await Batch.find({ batchNumber: upper }).populate({ path: 'medicine', populate: { path: 'category', select: 'name' } }).lean();
      if (batches.length) { batchHit = batches[0]; med = batchHit.medicine; }
    }
    if (med) {
      const map = await getStockSummaryMap(settings);
      const stock = map.get(String(med._id)) || emptySummary;
      const batches = await Batch.find({ medicine: med._id, quantity: { $gt: 0 } }).sort({ expiryDate: 1 }).lean();
      audit(req, 'scan.medicine', { entity: 'Medicine', id: med._id, summary: `Scanned ${med.name}` });
      return ok(res, {
        type: 'medicine', code,
        medicine: { ...med, stock, stockStatus: stockStatus(stock.sellable, med.reorderLevel) },
        matchedBatch: batchHit ? { ...batchHit, medicine: undefined, ...expiryInfo(batchHit.expiryDate, settings) } : null,
        batches: batches.map((b, i) => ({ ...b, ...expiryInfo(b.expiryDate, settings), sellFirst: i === 0 })),
      });
    }
  }
  if (canBlood) {
    const unit = await BloodUnit.findOne({ unitNumber: upper }).populate('screening.verifiedBy', 'name').lean();
    if (unit) {
      const sys = await getSystemSettings();
      const daysLeft = Math.ceil((new Date(unit.expiryDate) - new Date()) / DAY);
      audit(req, 'scan.blood', { entity: 'BloodUnit', id: unit._id, summary: `Scanned blood unit ${unit.unitNumber}` });
      return ok(res, { type: 'blood', code, unit: { ...unit, daysLeft, expired: daysLeft <= 0, nearExpiry: daysLeft > 0 && daysLeft <= sys.bloodNearExpiryDays } });
    }
  }
  throw new AppError(`No ${canMed && canBlood ? 'medicine or blood unit' : canMed ? 'medicine' : 'blood unit'} found for code "${code}"`, 404);
});
