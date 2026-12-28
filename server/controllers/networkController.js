// Cross-hospital search: "who has this medicine / blood group right now?"
// Runs UNSCOPED on purpose (see lib/tenant.js) but only returns approved hospitals other than the caller's own.
import mongoose from 'mongoose';
import Hospital from '../models/Hospital.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import BloodUnit from '../models/BloodUnit.js';
import { asyncHandler, escapeRegex, ok, DAY } from '../utils/helpers.js';
import { unscoped } from '../lib/tenant.js';

const otherApproved = (req, extra = {}) => Hospital.find({ status: 'approved', _id: { $ne: req.hospitalId }, ...extra }).select('name code city phone hasBloodBank').lean();

export const listHospitals = asyncHandler(async (req, res) => ok(res, await otherApproved(req)));

// GET /api/network/medicines?search=paracetamol
export const searchMedicines = asyncHandler(async (req, res) => {
  const search = String(req.query.search || '').trim();
  if (search.length < 2) return ok(res, []);
  const rows = await unscoped(async () => {
    const hospitals = await otherApproved(req);
    const hMap = new Map(hospitals.map((h) => [String(h._id), h]));
    const rx = new RegExp(escapeRegex(search), 'i');
    const meds = await Medicine.find({ hospital: { $in: [...hMap.keys()].map((id) => new mongoose.Types.ObjectId(id)) }, isActive: true, $or: [{ name: rx }, { genericName: rx }] }).populate('category', 'name').limit(300).lean();
    if (!meds.length) return [];
    const stock = await Batch.aggregate([
      // keep only stock that still has a usable shelf life (at least 14 days) so a hospital is not asked for items about to expire
      { $match: { medicine: { $in: meds.map((m) => m._id) }, quantity: { $gt: 0 }, expiryDate: { $gt: new Date(Date.now() + 14 * DAY) } } },
      { $group: { _id: '$medicine', available: { $sum: '$quantity' }, nearestExpiry: { $min: '$expiryDate' } } },
    ]);
    const sMap = new Map(stock.map((s) => [String(s._id), s]));
    return meds.filter((m) => sMap.has(String(m._id))).map((m) => ({
      hospital: hMap.get(String(m.hospital)), medicineId: m._id, name: m.name, genericName: m.genericName, strength: m.strength, dosageForm: m.dosageForm, unit: m.unit,
      manufacturer: m.manufacturer, mrp: m.mrp, gstPercent: m.gstPercent, categoryName: m.category?.name, available: sMap.get(String(m._id)).available, nearestExpiry: sMap.get(String(m._id)).nearestExpiry,
    })).sort((a, b) => b.available - a.available);
  });
  ok(res, rows);
});

// GET /api/network/blood?bloodGroup=O+&component=Packed Red Cells
export const searchBlood = asyncHandler(async (req, res) => {
  const { bloodGroup, component } = req.query;
  const rows = await unscoped(async () => {
    const hospitals = await otherApproved(req, { hasBloodBank: true });
    const hMap = new Map(hospitals.map((h) => [String(h._id), h]));
    const match = { hospital: { $in: [...hMap.keys()].map((id) => new mongoose.Types.ObjectId(id)) }, status: 'available', 'screening.status': 'passed', expiryDate: { $gt: new Date(Date.now() + DAY) } };
    if (bloodGroup) match.bloodGroup = bloodGroup;
    if (component) match.component = component;
    const agg = await BloodUnit.aggregate([{ $match: match }, { $group: { _id: { h: '$hospital', g: '$bloodGroup', c: '$component' }, available: { $sum: 1 }, nearestExpiry: { $min: '$expiryDate' } } }]);
    return agg.map((a) => ({ hospital: hMap.get(String(a._id.h)), bloodGroup: a._id.g, component: a._id.c, available: a.available, nearestExpiry: a.nearestExpiry })).sort((a, b) => b.available - a.available);
  });
  ok(res, rows);
});
