import Notification from '../models/Notification.js';
import { asyncHandler, ok, AppError } from '../utils/helpers.js';
import { scanAlerts } from '../utils/inventory.js';

// A user sees: personal notifications + hospital-wide ones addressed to their role (or to everyone)
const visible = (u) => ({ $or: [{ user: u._id }, { user: null, $or: [{ audience: { $size: 0 } }, { audience: u.role }] }] });

export const listNotifications = asyncHandler(async (req, res) => {
  const base = visible(req.user);
  const filter = req.query.unread === 'true' ? { $and: [base, { isRead: false }] } : base;
  const [items, unread] = await Promise.all([
    Notification.find(filter)
      .populate('medicine', 'name genericName dosageForm strength unit barcode')
      .populate('hospital', 'name code city state')
      .sort({ createdAt: -1 })
      .limit(200)
      .lean(),
    Notification.countDocuments({ $and: [base, { isRead: false }] }),
  ]);
  ok(res, { items, unread });
});

export const getNotification = asyncHandler(async (req, res) => {
  const item = await Notification.findOne({ $and: [{ _id: req.params.id }, visible(req.user)] })
    .populate('medicine', 'name genericName dosageForm strength unit barcode category')
    .populate('hospital', 'name code city state phone')
    .lean();
  if (!item) throw new AppError('Notification not found', 404);
  ok(res, item);
});

export const getHighPriorityAlerts = asyncHandler(async (req, res) => {
  const base = visible(req.user);
  const filter = {
    $and: [
      base,
      { isRead: false },
      {
        $or: [
          { severity: 'critical' },
          { severity: 'warning', type: { $in: ['blood_low', 'out_of_stock', 'request', 'exchange'] } },
        ],
      },
    ],
  };
  const alerts = await Notification.find(filter)
    .populate('medicine', 'name genericName dosageForm strength unit')
    .populate('hospital', 'name code city state')
    .sort({ createdAt: -1 })
    .limit(20)
    .lean();
  ok(res, alerts);
});

export const unreadCount = asyncHandler(async (req, res) => ok(res, { unread: await Notification.countDocuments({ $and: [visible(req.user), { isRead: false }] }) }));

// Hospital-wide notifications are shared by the role, personal ones belong to one user.
export const markRead = asyncHandler(async (req, res) => {
  await Notification.updateOne({ $and: [{ _id: req.params.id }, visible(req.user)] }, { isRead: true });
  ok(res, null, 'Marked as read');
});

export const markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ $and: [visible(req.user), { isRead: false }] }, { isRead: true });
  ok(res, null, 'All notifications marked as read');
});

export const clearRead = asyncHandler(async (req, res) => {
  const r = await Notification.updateMany(
    { $and: [visible(req.user), { isRead: true }, { isDeleted: { $ne: true } }] },
    { $set: { isDeleted: true, deletedAt: new Date(), deletionReason: 'Read notifications cleared by user' } }
  );
  ok(res, { deleted: r.modifiedCount }, 'Read notifications cleared');
});

export const scanNow = asyncHandler(async (req, res) => {
  await scanAlerts();
  ok(res, null, 'Stock and expiry check completed');
});

// Used by other controllers to notify people (never throws)
export async function notify({ hospital, audience = [], user = null, type = 'system', severity = 'info', title, message, link }) {
  try { await Notification.create({ hospital, audience, user, type, severity, title, message, link }); } catch (e) { console.error('Notify failed:', e.message); }
}
