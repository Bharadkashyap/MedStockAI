import Sale from '../models/Sale.js';
import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import Disposal from '../models/Disposal.js';
import StockMovement from '../models/StockMovement.js';
import { DAY, TZ, asyncHandler, ok, round2 } from '../utils/helpers.js';
import { emptySummary, getSettings, getStockSummaryMap } from '../utils/inventory.js';

const range = (q) => {
  const to = q.to ? new Date(new Date(q.to).getTime() + DAY - 1) : new Date();
  const from = q.from ? new Date(q.from) : new Date(to.getTime() - 30 * DAY);
  return { from, to };
};

// GET /api/reports/sales?from=&to=
export const salesReport = asyncHandler(async (req, res) => {
  const { from, to } = range(req.query);
  const match = { status: { $ne: 'cancelled' }, createdAt: { $gte: from, $lte: to } };
  const [summary, byDay, byPayment, topMedicines, byStaff] = await Promise.all([
    Sale.aggregate([{ $match: match }, { $group: { _id: null, revenue: { $sum: '$total' }, discount: { $sum: '$discount' }, gst: { $sum: '$gstAmount' }, cost: { $sum: '$costTotal' }, bills: { $sum: 1 } } }]),
    Sale.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, revenue: { $sum: '$total' }, bills: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Sale.aggregate([{ $match: match }, { $group: { _id: '$paymentMethod', revenue: { $sum: '$total' }, bills: { $sum: 1 } } }]),
    Sale.aggregate([{ $match: match }, { $unwind: '$items' }, { $group: { _id: '$items.medicine', name: { $first: '$items.medicineName' }, units: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' }, cost: { $sum: { $multiply: ['$items.costPrice', '$items.quantity'] } } } }, { $sort: { revenue: -1 } }, { $limit: 15 }]),
    Sale.aggregate([{ $match: match }, { $group: { _id: '$soldBy', revenue: { $sum: '$total' }, bills: { $sum: 1 } } }, { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'u' } }, { $sort: { revenue: -1 } }]),
  ]);
  const s = summary[0] || { revenue: 0, discount: 0, gst: 0, cost: 0, bills: 0 };
  ok(res, {
    from, to,
    summary: { revenue: round2(s.revenue), discount: round2(s.discount), gst: round2(s.gst), cost: round2(s.cost), bills: s.bills, profit: round2(s.revenue - s.gst - s.cost), avgBill: s.bills ? round2(s.revenue / s.bills) : 0 },
    byDay: byDay.map((d) => ({ date: d._id, revenue: round2(d.revenue), bills: d.bills })),
    byPayment: byPayment.map((p) => ({ method: p._id, revenue: round2(p.revenue), bills: p.bills })),
    topMedicines: topMedicines.map((t) => ({ name: t.name, units: t.units, revenue: round2(t.revenue), profit: round2(t.revenue - t.cost) })),
    byStaff: byStaff.map((x) => ({ name: x.u[0]?.name || 'Unknown', revenue: round2(x.revenue), bills: x.bills })),
  });
});

// GET /api/reports/inventory
export const inventoryReport = asyncHandler(async (req, res) => {
  const settings = await getSettings();
  const [meds, map] = await Promise.all([Medicine.find().populate('category', 'name').lean(), getStockSummaryMap(settings)]);
  const rows = meds.map((m) => {
    const s = map.get(String(m._id)) || emptySummary;
    return { name: m.name, category: m.category?.name || 'Uncategorised', unit: m.unit, sellable: s.sellable, expired: s.expired, nearExpiry: s.nearExpiry, value: round2(s.value), reorderLevel: m.reorderLevel };
  });
  const cat = new Map();
  for (const r of rows) {
    const c = cat.get(r.category) || { category: r.category, units: 0, value: 0, medicines: 0 };
    c.units += r.sellable; c.value = round2(c.value + r.value); c.medicines += 1;
    cat.set(r.category, c);
  }
  const expiredValue = await Batch.aggregate([{ $match: { quantity: { $gt: 0 }, expiryDate: { $lte: new Date() } } }, { $group: { _id: null, value: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } }, units: { $sum: '$quantity' } } }]);
  ok(res, {
    summary: { totalValue: round2(rows.reduce((s, r) => s + r.value, 0)), totalUnits: rows.reduce((s, r) => s + r.sellable, 0), expiredValue: round2(expiredValue[0]?.value || 0), expiredUnits: expiredValue[0]?.units || 0 },
    byCategory: [...cat.values()].sort((a, b) => b.value - a.value),
    medicines: rows.sort((a, b) => b.value - a.value),
  });
});

// GET /api/reports/purchases?from=&to=
export const purchaseReport = asyncHandler(async (req, res) => {
  const { from, to } = range(req.query);
  const match = { status: { $ne: 'cancelled' }, createdAt: { $gte: from, $lte: to } };
  const [byStatus, bySupplier, byMonth] = await Promise.all([
    PurchaseOrder.aggregate([{ $match: match }, { $group: { _id: '$status', orders: { $sum: 1 }, amount: { $sum: '$totalAmount' } } }]),
    PurchaseOrder.aggregate([{ $match: { ...match, status: { $in: ['ordered', 'received'] } } }, { $group: { _id: '$supplier', orders: { $sum: 1 }, amount: { $sum: '$totalAmount' } } }, { $lookup: { from: 'suppliers', localField: '_id', foreignField: '_id', as: 's' } }, { $sort: { amount: -1 } }]),
    PurchaseOrder.aggregate([{ $match: { ...match, status: { $in: ['ordered', 'received'] } } }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt', timezone: TZ } }, amount: { $sum: '$totalAmount' }, orders: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
  ]);
  ok(res, {
    from, to,
    byStatus: byStatus.map((s) => ({ status: s._id, orders: s.orders, amount: round2(s.amount) })),
    bySupplier: bySupplier.map((s) => ({ supplier: s.s[0]?.name || 'Unknown', orders: s.orders, amount: round2(s.amount) })),
    byMonth: byMonth.map((m) => ({ month: m._id, orders: m.orders, amount: round2(m.amount) })),
  });
});

// GET /api/reports/wastage?from=&to=   expiry, damage and disposal (medicine + blood)
export const wastageReport = asyncHandler(async (req, res) => {
  const { from, to } = range(req.query);
  const match = { status: 'approved', decidedAt: { $gte: from, $lte: to } };
  const [medByReason, bloodByReason, topMeds, byMonth, atRisk, movements] = await Promise.all([
    Disposal.aggregate([{ $match: { ...match, kind: 'medicine' } }, { $group: { _id: '$reason', units: { $sum: '$quantity' }, value: { $sum: '$valueAtCost' }, reports: { $sum: 1 } } }]),
    Disposal.aggregate([{ $match: { ...match, kind: 'blood' } }, { $group: { _id: '$reason', units: { $sum: 1 } } }]),
    Disposal.aggregate([{ $match: { ...match, kind: 'medicine' } }, { $group: { _id: '$medicineName', units: { $sum: '$quantity' }, value: { $sum: '$valueAtCost' } } }, { $sort: { value: -1 } }, { $limit: 10 }]),
    Disposal.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$decidedAt', timezone: TZ } }, medicineValue: { $sum: '$valueAtCost' }, items: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    Batch.aggregate([{ $match: { quantity: { $gt: 0 }, expiryDate: { $lte: new Date() } } }, { $group: { _id: null, units: { $sum: '$quantity' }, value: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } } } }]),
    StockMovement.aggregate([{ $match: { createdAt: { $gte: from, $lte: to }, type: { $in: ['damage_out', 'expired_writeoff', 'adjustment_out', 'supplier_return'] } } }, { $group: { _id: '$type', units: { $sum: '$quantity' } } }]),
  ]);
  ok(res, {
    from, to,
    medicineByReason: medByReason.map((r) => ({ reason: r._id, units: r.units, value: round2(r.value), reports: r.reports })),
    bloodByReason: bloodByReason.map((r) => ({ reason: r._id, units: r.units })),
    topWasted: topMeds.map((t) => ({ name: t._id, units: t.units, value: round2(t.value) })),
    byMonth: byMonth.map((m) => ({ month: m._id, medicineValue: round2(m.medicineValue), items: m.items })),
    expiredStillInStock: { units: atRisk[0]?.units || 0, value: round2(atRisk[0]?.value || 0) },
    stockRemovals: movements.map((m) => ({ type: m._id, units: m.units })),
  });
});
