import Supplier from '../models/Supplier.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import Batch from '../models/Batch.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';

export const listSuppliers = asyncHandler(async (req, res) => {
  const [suppliers, poStats] = await Promise.all([
    Supplier.find().sort({ name: 1 }).lean(),
    PurchaseOrder.aggregate([{ $match: { status: { $ne: 'cancelled' } } }, { $group: { _id: '$supplier', orders: { $sum: 1 }, spent: { $sum: '$totalAmount' } } }]),
  ]);
  const map = new Map(poStats.map((p) => [String(p._id), p]));
  ok(res, suppliers.map((s) => ({ ...s, orders: map.get(String(s._id))?.orders || 0, totalSpent: map.get(String(s._id))?.spent || 0 })));
});

export const createSupplier = asyncHandler(async (req, res) => {
  const s = await Supplier.create(req.body);
  audit(req, 'supplier.create', { entity: 'Supplier', id: s._id, summary: `Supplier ${s.name} added` });
  ok(res, s, 'Supplier added', 201);
});

export const updateSupplier = asyncHandler(async (req, res) => {
  const s = await Supplier.findById(req.params.id);
  if (!s) throw new AppError('Supplier not found', 404);
  s.set(req.body);
  await s.save();
  ok(res, s, 'Supplier updated');
});

export const deleteSupplier = asyncHandler(async (req, res) => {
  const used = (await PurchaseOrder.exists({ supplier: req.params.id })) || (await Batch.exists({ supplier: req.params.id }));
  if (used) {
    await Supplier.findByIdAndUpdate(req.params.id, { isActive: false });
    return ok(res, null, 'Supplier has purchase history, so it was marked inactive instead of deleted');
  }
  await Supplier.findByIdAndDelete(req.params.id);
  ok(res, null, 'Supplier deleted');
});
