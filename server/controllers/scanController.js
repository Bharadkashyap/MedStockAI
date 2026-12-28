// QR / barcode lookup. A USB/Bluetooth scanner, phone/laptop camera, or manual typing all end up here.
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import { AppError, asyncHandler, ok, DAY } from '../utils/helpers.js';
import { emptySummary, expiryInfo, getSettings, getStockSummaryMap, stockStatus } from '../utils/inventory.js';
import { getSystemSettings } from '../utils/inventory.js';
import { ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';

function enrichBatch(b, settings, now = new Date()) {
  const exp = expiryInfo(b.expiryDate, settings, now);
  const totalQuantity = Number(b.quantity) || 0;
  const reservedQuantity = Number(b.reservedQuantity) || 0;
  const availableQuantity = Math.max(0, totalQuantity - reservedQuantity);
  const isExpired = exp.status === 'expired' || new Date(b.expiryDate) <= now;
  const isQuarantined = Boolean(b.isQuarantined) || (b.status && b.status !== 'active');
  const isSellable = !isExpired && !isQuarantined && availableQuantity > 0;

  let sellableReason = 'Available';
  if (totalQuantity <= 0) sellableReason = 'Out of stock';
  else if (isQuarantined) sellableReason = b.status === 'recalled' ? 'Recalled' : 'Quarantined';
  else if (isExpired) sellableReason = 'Expired';
  else if (availableQuantity <= 0) sellableReason = 'Reserved for transfer';

  return {
    ...b,
    ...exp,
    totalQuantity,
    reservedQuantity,
    availableQuantity,
    isExpired,
    isQuarantined,
    isSellable,
    sellableReason,
  };
}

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
    const now = new Date();
    let med = null;
    let batchHit = null;
    let matchedBy = null;

    // 1. Check unique internal batch barcode first (identifies exact batch, medicine, expiry, hospital)
    const internalBatch = await Batch.findOne({ internalBarcode: upper })
      .populate({ path: 'medicine', populate: { path: 'category', select: 'name' } })
      .populate('hospital', 'name code')
      .lean();
    if (internalBatch && internalBatch.medicine) {
      batchHit = internalBatch;
      med = internalBatch.medicine;
      matchedBy = 'internal_batch_barcode';
    }

    // 2. Check manufacturer / product barcode on Medicine (identifies medicine -> FEFO allocates batches)
    if (!med) {
      med = await Medicine.findOne({ barcode: code }).populate('category', 'name').lean();
      if (med) matchedBy = 'manufacturer_barcode';
    }

    // 3. Fallback: match by printed Batch Number
    if (!med) {
      const batchesByNum = await Batch.find({ batchNumber: upper })
        .populate({ path: 'medicine', populate: { path: 'category', select: 'name' } })
        .populate('hospital', 'name code')
        .sort({ expiryDate: 1 })
        .lean();
      if (batchesByNum.length && batchesByNum[0].medicine) {
        batchHit = batchesByNum[0];
        med = batchHit.medicine;
        matchedBy = 'batch_number';
      }
    }

    if (med) {
      const map = await getStockSummaryMap(settings);
      const stock = map.get(String(med._id)) || emptySummary;
      const rawBatches = await Batch.find({ medicine: med._id, quantity: { $gt: 0 } })
        .populate('hospital', 'name code')
        .sort({ expiryDate: 1, createdAt: 1 })
        .lean();

      const enriched = rawBatches.map((b) => enrichBatch(b, settings, now));
      let markedFirst = false;
      const allBatches = enriched.map((b) => {
        const sellFirst = Boolean(b.isSellable && med.isActive !== false && !markedFirst);
        if (sellFirst) markedFirst = true;
        return { ...b, sellFirst };
      });
      const sellableBatches = med.isActive === false ? [] : allBatches.filter((b) => b.isSellable);

      audit(req, 'scan.medicine', {
        entity: 'Medicine',
        id: med._id,
        summary: `Scanned ${med.name} (${matchedBy})`,
        details: { code, matchedBy, batchNumber: batchHit?.batchNumber || null },
      });

      return ok(res, {
        type: 'medicine',
        code,
        matchedBy,
        medicine: { ...med, stock, stockStatus: stockStatus(stock.sellable, med.reorderLevel) },
        matchedBatch: batchHit ? { ...enrichBatch(batchHit, settings, now), medicine: undefined } : null,
        batches: allBatches,
        sellableBatches,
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
