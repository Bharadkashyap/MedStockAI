import Batch from '../models/Batch.js';
import Medicine from '../models/Medicine.js';
import Sale from '../models/Sale.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import StockMovement from '../models/StockMovement.js';
import Notification from '../models/Notification.js';
import { DAY, TZ, asyncHandler, dayKey, ok, round2, startOfToday } from '../utils/helpers.js';
import { emptySummary, expiryInfo, getSettings, getStockSummaryMap, stockStatus } from '../utils/inventory.js';
import { ROLES } from '../config/roles.js';
import TransferRequest from '../models/TransferRequest.js';
import Disposal from '../models/Disposal.js';
import StockCount from '../models/StockCount.js';
import Task from '../models/Task.js';
import BloodUnit from '../models/BloodUnit.js';
import { bloodDashboard } from './bloodController.js';

const dayTrend = async (match, days) => {
  const since = new Date(Date.now() - (days - 1) * DAY);
  since.setHours(0, 0, 0, 0);
  const rows = await Sale.aggregate([
    { $match: { ...match, status: { $ne: 'cancelled' }, createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } }, revenue: { $sum: '$total' }, bills: { $sum: 1 } } },
  ]);
  const map = new Map(rows.map((r) => [r._id, r]));
  return Array.from({ length: days }, (_, i) => {
    const k = dayKey(Date.now() - (days - 1 - i) * DAY);
    return { date: k, revenue: round2(map.get(k)?.revenue || 0), bills: map.get(k)?.bills || 0 };
  });
};

const totals = async (match) => {
  const r = await Sale.aggregate([{ $match: { ...match, status: { $ne: 'cancelled' } } }, { $group: { _id: null, revenue: { $sum: '$total' }, bills: { $sum: 1 } } }]);
  return { revenue: round2(r[0]?.revenue || 0), bills: r[0]?.bills || 0 };
};

// GET /api/dashboard  (shape depends on role)
export const dashboard = asyncHandler(async (req, res) => {
  if (req.user.role === ROLES.BLOOD_BANK) return bloodDashboard(req, res);
  const isAdmin = req.user.role === ROLES.HOSPITAL_ADMIN;
  const settings = await getSettings();
  const mine = isAdmin ? {} : { soldBy: req.user._id };
  const today = startOfToday();
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);

  const [medicines, summary, todayTotals, monthTotals, trend, unread, batches] = await Promise.all([
    Medicine.find({ isActive: true }).select('name reorderLevel unit').lean(),
    getStockSummaryMap(settings),
    totals({ ...mine, createdAt: { $gte: today } }),
    totals({ ...mine, createdAt: { $gte: monthStart } }),
    dayTrend(mine, 14),
    Notification.countDocuments({ isRead: false }),
    Batch.find({ quantity: { $gt: 0 } }).populate('medicine', 'name unit').lean(),
  ]);

  let lowCount = 0, outCount = 0, units = 0, stockValue = 0;
  const lowList = [];
  for (const m of medicines) {
    const s = summary.get(String(m._id)) || emptySummary;
    units += s.sellable;
    stockValue += s.value;
    const st = stockStatus(s.sellable, m.reorderLevel);
    if (st === 'out') outCount++;
    if (st === 'low') lowCount++;
    if (st !== 'ok') lowList.push({ _id: m._id, name: m.name, unit: m.unit, sellable: s.sellable, reorderLevel: m.reorderLevel, status: st });
  }
  lowList.sort((a, b) => a.sellable - b.sellable);

  const buckets = [
    { label: 'Expired', units: 0, value: 0 }, { label: '0-30 days', units: 0, value: 0 }, { label: '31-60 days', units: 0, value: 0 },
    { label: '61-90 days', units: 0, value: 0 }, { label: '91-180 days', units: 0, value: 0 }, { label: '180+ days', units: 0, value: 0 },
  ];
  const expiringList = [];
  let expiredBatches = 0, nearBatches = 0;
  for (const b of batches) {
    const { daysLeft, status } = expiryInfo(b.expiryDate, settings);
    const i = status === 'expired' ? 0 : daysLeft <= 30 ? 1 : daysLeft <= 60 ? 2 : daysLeft <= 90 ? 3 : daysLeft <= 180 ? 4 : 5;
    buckets[i].units += b.quantity;
    buckets[i].value = round2(buckets[i].value + b.quantity * b.purchasePrice);
    if (status === 'expired') expiredBatches++;
    else if (status !== 'ok') nearBatches++;
    if (status !== 'ok') expiringList.push({ _id: b._id, name: b.medicine?.name, unit: b.medicine?.unit, batchNumber: b.batchNumber, quantity: b.quantity, expiryDate: b.expiryDate, daysLeft, status });
  }
  expiringList.sort((a, b) => a.daysLeft - b.daysLeft);

  const base = {
    role: req.user.role,
    hospital: req.user.hospital || null,
    cards: { todayRevenue: todayTotals.revenue, todayBills: todayTotals.bills, monthRevenue: monthTotals.revenue, monthBills: monthTotals.bills, lowStock: lowCount, outOfStock: outCount, nearExpiryBatches: nearBatches, expiredBatches, unreadNotifications: unread, totalMedicines: medicines.length, stockUnits: units },
    trend, lowList: lowList.slice(0, 6), expiringList: expiringList.slice(0, 6), expiryBuckets: buckets,
    settings: { nearExpiryDays: settings.nearExpiryDays },
  };

  // work waiting for this user (requests, approvals, tasks)
  const incomingFilter = { toHospital: req.hospitalId, status: 'pending', ...(isAdmin ? {} : { type: 'medicine' }) };
  const [incoming, myTasks] = await Promise.all([
    TransferRequest.countDocuments(incomingFilter),
    Task.countDocuments({ assignedTo: req.user._id, status: { $ne: 'done' } }),
  ]);
  base.cards.incomingRequests = incoming;
  base.cards.openTasks = myTasks;
  if (isAdmin) {
    const [acceptedWaiting, disposals, counts, bloodAvail] = await Promise.all([
      TransferRequest.countDocuments({ toHospital: req.hospitalId, status: 'accepted' }),
      Disposal.countDocuments({ status: 'pending' }),
      StockCount.countDocuments({ status: 'submitted' }),
      BloodUnit.countDocuments({ status: 'available', expiryDate: { $gt: new Date() } }),
    ]);
    Object.assign(base.cards, { pendingDisposals: disposals, countsToReview: counts, awaitingDispatch: acceptedWaiting, bloodUnitsAvailable: bloodAvail });
  }

  if (!isAdmin) {
    base.recentSales = await Sale.find(mine).sort({ createdAt: -1 }).limit(6).select('invoiceNumber customerName total createdAt paymentMethod items').lean();
    return ok(res, base);
  }

  const since30 = new Date(Date.now() - 30 * DAY);
  const [topSellers, categoryValue, pendingPO, recentMovements, profit] = await Promise.all([
    Sale.aggregate([{ $match: { createdAt: { $gte: since30 } } }, { $unwind: '$items' }, { $group: { _id: '$items.medicine', name: { $first: '$items.medicineName' }, units: { $sum: '$items.quantity' }, revenue: { $sum: '$items.lineTotal' } } }, { $sort: { units: -1 } }, { $limit: 6 }]),
    Batch.aggregate([
      { $match: { quantity: { $gt: 0 } } },
      { $lookup: { from: 'medicines', localField: 'medicine', foreignField: '_id', as: 'm' } }, { $unwind: '$m' },
      { $lookup: { from: 'categories', localField: 'm.category', foreignField: '_id', as: 'c' } }, { $unwind: { path: '$c', preserveNullAndEmptyArrays: true } },
      { $group: { _id: '$c.name', value: { $sum: { $multiply: ['$quantity', '$purchasePrice'] } }, units: { $sum: '$quantity' } } }, { $sort: { value: -1 } },
    ]),
    PurchaseOrder.countDocuments({ status: 'ordered' }),
    StockMovement.find().populate('medicine', 'name unit').populate('performedBy', 'name').sort({ createdAt: -1 }).limit(7).lean(),
    Sale.aggregate([{ $match: { createdAt: { $gte: monthStart } } }, { $group: { _id: null, revenue: { $sum: '$total' }, gst: { $sum: '$gstAmount' }, cost: { $sum: '$costTotal' } } }]),
  ]);
  base.cards.stockValue = round2(stockValue);
  base.cards.pendingOrders = pendingPO;
  base.cards.monthProfit = round2((profit[0]?.revenue || 0) - (profit[0]?.gst || 0) - (profit[0]?.cost || 0));
  base.topSellers = topSellers;
  base.categoryValue = categoryValue.map((c) => ({ name: c._id || 'Uncategorised', value: round2(c.value), units: c.units }));
  base.recentMovements = recentMovements;
  ok(res, base);
});
