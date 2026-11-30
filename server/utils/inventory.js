// Core inventory business rules live here so controllers stay small and the logic
// can be explained in one place during the viva.
import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import Setting from '../models/Setting.js';
import Counter from '../models/Counter.js';
import Notification from '../models/Notification.js';
import StockMovement from '../models/StockMovement.js';
import BloodUnit, { BLOOD_GROUPS } from '../models/BloodUnit.js';
import Hospital from '../models/Hospital.js';
import SystemSetting from '../models/SystemSetting.js';
import { DAY, dayKey } from './helpers.js';
import { currentHospital, runWithHospital } from '../lib/tenant.js';
import { sendMedicineAlerts, sendBloodAlerts } from '../services/emailService.js';

// System-wide settings (Super Admin). Created on first use.
export async function getSystemSettings() {
  let s = await SystemSetting.findOne({ key: 'system' });
  if (!s) {
    try {
      s = await SystemSetting.create({ key: 'system' });
    } catch {
      s = await SystemSetting.findOne({ key: 'system' });
    }
  }
  return s;
}

// Settings of the CURRENT hospital (tenant plugin scopes the query). New hospitals start from the system defaults.
export async function getSettings() {
  let s = await Setting.findOne();
  if (!s) {
    const sys = await getSystemSettings();
    const h = await Hospital.findById(currentHospital()).lean();
    s = await Setting.create({
      pharmacyName: h ? `${h.name} Pharmacy` : undefined, address: h?.address, phone: h?.phone,
      nearExpiryDays: sys.defaultNearExpiryDays, criticalExpiryDays: sys.defaultCriticalExpiryDays,
    });
  }
  return s;
}

// Next number for invoices / purchase orders. findOneAndUpdate with $inc is atomic.
export async function nextSequence(key) {
  const c = await Counter.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { new: true, upsert: true });
  return c.seq;
}
export const formatNumber = (prefix, n) => `${prefix}-${String(n).padStart(6, '0')}`;

// Expiry classification for ONE batch. Timezone-aware (Asia/Kolkata) calendar day boundaries.
export function expiryInfo(expiryDate, settings, now = new Date()) {
  const expDay = dayKey(expiryDate);
  const nowDay = dayKey(now);
  const dExp = new Date(expDay + 'T00:00:00+05:30');
  const dNow = new Date(nowDay + 'T00:00:00+05:30');
  const daysLeft = Math.round((dExp - dNow) / DAY);

  let status = 'ok';
  if (daysLeft < 0) status = 'expired';
  else if (daysLeft <= settings.criticalExpiryDays) status = 'critical';
  else if (daysLeft <= settings.nearExpiryDays) status = 'near';
  return { daysLeft, status };
}

// Low stock uses ONLY sellable (non-expired) quantity vs the reorder level
export const stockStatus = (sellable, reorderLevel) => (sellable <= 0 ? 'out' : sellable <= reorderLevel ? 'low' : 'ok');

// One aggregation that gives the stock picture of every medicine: medicineId -> summary
export async function getStockSummaryMap(settings) {
  const now = new Date();
  const nearLimit = new Date(now.getTime() + settings.nearExpiryDays * DAY);
  const rows = await Batch.aggregate([
    { $match: { quantity: { $gt: 0 } } },
    {
      $group: {
        _id: '$medicine',
        sellable: { $sum: { $cond: [{ $gt: ['$expiryDate', now] }, '$quantity', 0] } },
        expired: { $sum: { $cond: [{ $lte: ['$expiryDate', now] }, '$quantity', 0] } },
        nearExpiry: {
          $sum: { $cond: [{ $and: [{ $gt: ['$expiryDate', now] }, { $lte: ['$expiryDate', nearLimit] }] }, '$quantity', 0] },
        },
        value: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } },
        batches: { $sum: 1 },
        nextExpiry: { $min: { $cond: [{ $gt: ['$expiryDate', now] }, '$expiryDate', null] } },
      },
    },
  ]);
  return new Map(rows.map((r) => [String(r._id), r]));
}
export const emptySummary = { sellable: 0, expired: 0, nearExpiry: 0, value: 0, batches: 0, nextExpiry: null };

// FEFO: sellable batches of a medicine, earliest expiry first (excludes expired & quarantined)
export const fefoBatches = (medicineId, extra = {}) =>
  Batch.find({ medicine: medicineId, quantity: { $gt: 0 }, expiryDate: { $gt: new Date() }, status: 'active', isQuarantined: { $ne: true }, ...extra }).sort({ expiryDate: 1, createdAt: 1 });

// Atomic deduction: the filter itself guarantees stock can never go below zero,
// even if two cashiers sell the last strip at the same moment.
export function deductBatch(batchId, qty, { allowExpired = false } = {}) {
  // Units reserved for an Emergency Resource Exchange request (Batch.reservedQuantity) are not free to sell or write off.
  const filter = { _id: batchId, $expr: { $gte: [{ $subtract: ['$quantity', { $ifNull: ['$reservedQuantity', 0] }] }, qty] } };
  if (!allowExpired) {
    filter.expiryDate = { $gt: new Date() };
    filter.status = 'active';
    filter.isQuarantined = { $ne: true };
  }
  return Batch.findOneAndUpdate(filter, { $inc: { quantity: -qty } }, { new: true });
}

export const restoreBatch = (batchId, qty) => Batch.updateOne({ _id: batchId }, { $inc: { quantity: qty } });

export const recordMovements = (docs) => (docs.length ? StockMovement.insertMany(docs) : Promise.resolve([]));

const weekKey = () => Math.floor(Date.now() / (7 * DAY));

// Looks at current stock and creates notifications (once per condition thanks to dedupeKey).
// Called with no argument from a request  -> scans the logged-in user's hospital.
// Called with no hospital context (timer)  -> scans every approved hospital.
export async function scanAlerts({ sendEmails = true } = {}) {
  try {
    const h = currentHospital();
    if (h) {
      await scanHospital(h, { sendEmails });
    } else {
      const hospitals = await Hospital.find({ status: 'approved' }).select('_id').lean();
      for (const hosp of hospitals) await runWithHospital(hosp._id, () => scanHospital(hosp._id, { sendEmails }));
      await SystemSetting.updateOne({ key: 'system' }, { lastAlertScanAt: new Date() }, { upsert: true });
    }
  } catch (err) {
    console.error('Alert scan failed:', err.message);
  }
}

const MED_AUDIENCE = ['hospital_admin', 'pharmacist'];
const BLOOD_AUDIENCE = ['hospital_admin', 'blood_bank_staff'];

async function scanHospital(hospital, { sendEmails = true } = {}) {
  const sys = await getSystemSettings();
  const settings = await getSettings();
  const ops = [];
  const opsMeta = [];
  // bulkWrite skips Mongoose hooks, so hospital is added to the filter and the document by hand
  const add = (dedupeKey, doc, audience, category) => {
    ops.push({ updateOne: { filter: { hospital, dedupeKey }, update: { $setOnInsert: { ...doc, hospital, audience, dedupeKey, isRead: false, user: null } }, upsert: true } });
    opsMeta.push({ dedupeKey, doc, category });
  };

  // ---------- medicines ----------
  const [medicines, summary] = await Promise.all([Medicine.find({ isActive: true }).lean(), getStockSummaryMap(settings)]);
  if (sys.notifyOnLowStock) {
    for (const m of medicines) {
      const s = summary.get(String(m._id)) || emptySummary;
      const st = stockStatus(s.sellable, m.reorderLevel);
      if (st === 'out') {
        add(`out:${m._id}:${weekKey()}`, { type: 'out_of_stock', severity: 'critical', medicine: m._id, title: `${m.name} is out of stock`, message: 'No sellable stock available. Consider reordering or requesting from another hospital.', link: '/network' }, MED_AUDIENCE, 'medicine');
      } else if (st === 'low') {
        add(`low:${m._id}:${weekKey()}`, { type: 'low_stock', severity: 'warning', medicine: m._id, title: `Low stock: ${m.name}`, message: `Only ${s.sellable} ${m.unit}(s) left. Reorder level is ${m.reorderLevel}.`, link: '/low-stock' }, MED_AUDIENCE, 'medicine');
      }
    }
  }
  if (sys.notifyOnExpiry) {
    const medMap = new Map(medicines.map((m) => [String(m._id), m]));
    const limit = new Date(Date.now() + settings.nearExpiryDays * DAY);
    const risky = await Batch.find({ quantity: { $gt: 0 }, expiryDate: { $lte: limit } }).lean();
    for (const b of risky) {
      const m = medMap.get(String(b.medicine));
      if (!m) continue;
      const { status, daysLeft } = expiryInfo(b.expiryDate, settings);
      if (status === 'expired') {
        add(`exp:${b._id}:expired`, { type: 'expired', severity: 'critical', medicine: m._id, title: `Expired: ${m.name} (batch ${b.batchNumber})`, message: `${b.quantity} ${m.unit}(s) expired and blocked from sale. Report it for disposal.`, link: '/expiry' }, MED_AUDIENCE, 'medicine');
      } else {
        add(`exp:${b._id}:${status}`, { type: 'near_expiry', severity: status === 'critical' ? 'critical' : 'warning', medicine: m._id, title: `Expiring in ${daysLeft} days: ${m.name}`, message: `Batch ${b.batchNumber} has ${b.quantity} ${m.unit}(s) left. Issue it first (FEFO).`, link: '/expiry' }, MED_AUDIENCE, 'medicine');
      }
    }
  }

  // ---------- blood ----------
  if (await BloodUnit.exists({})) {
    const now = new Date();
    if (sys.notifyOnBloodShortage) {
      const rows = await BloodUnit.aggregate([{ $match: { status: 'available', expiryDate: { $gt: now } } }, { $group: { _id: '$bloodGroup', n: { $sum: 1 } } }]);
      const have = new Map(rows.map((r) => [r._id, r.n]));
      for (const g of BLOOD_GROUPS) {
        const n = have.get(g) || 0;
        if (n <= sys.bloodLowStockThreshold) {
          add(`bloodlow:${g}:${weekKey()}`, { type: 'blood_low', severity: n === 0 ? 'critical' : 'warning', title: n === 0 ? `No ${g} blood available` : `Low ${g} blood: ${n} unit(s)`, message: `Threshold is ${sys.bloodLowStockThreshold} unit(s) per blood group. Collect or request ${g} units.`, link: '/blood/network' }, BLOOD_AUDIENCE, 'blood');
        }
      }
    }
    if (sys.notifyOnExpiry) {
      const limit = new Date(now.getTime() + sys.bloodNearExpiryDays * DAY);
      const risky = await BloodUnit.find({ status: { $in: ['available', 'reserved', 'quarantined'] }, expiryDate: { $lte: limit } }).lean();
      for (const u of risky) {
        if (u.expiryDate <= now) add(`bexp:${u._id}:expired`, { type: 'blood_expired', severity: 'critical', title: `Expired blood unit ${u.unitNumber}`, message: `${u.bloodGroup} ${u.component} expired. Quarantine it and report it for disposal.`, link: '/blood' }, BLOOD_AUDIENCE, 'blood');
        else add(`bexp:${u._id}:near`, { type: 'blood_near_expiry', severity: 'warning', title: `Blood unit ${u.unitNumber} expires soon`, message: `${u.bloodGroup} ${u.component} expires on ${u.expiryDate.toISOString().slice(0, 10)}. Use it first or transfer it.`, link: '/blood' }, BLOOD_AUDIENCE, 'blood');
      }
    }
  }

  if (ops.length) {
    const res = await Notification.bulkWrite(ops, { ordered: false });
    // Check if new alerts were upserted to prevent spamming duplicate alert emails
    const upsertedKeys = Object.keys(res.upsertedIds || {});
    if (upsertedKeys.length > 0) {
      const hosp = await Hospital.findById(hospital).select('name').lean();
      const hospName = hosp?.name || 'MedStock Hospital';
      const newMeds = [];
      const newBloods = [];

      for (const idx of upsertedKeys) {
        const item = opsMeta[idx];
        if (!item) continue;
        if (item.category === 'medicine') {
          newMeds.push(item.doc);
        } else if (item.category === 'blood') {
          newBloods.push(item.doc);
        }
      }

      if (sendEmails) {
        const alertPromises = [];
        if (newMeds.length > 0) {
          alertPromises.push(sendMedicineAlerts({ hospitalId: hospital, hospitalName: hospName, alerts: newMeds }));
        }
        if (newBloods.length > 0) {
          alertPromises.push(sendBloodAlerts({ hospitalId: hospital, hospitalName: hospName, alerts: newBloods }));
        }
        if (alertPromises.length > 0) {
          await Promise.allSettled(alertPromises);
        }
      }
    }
  }
}
