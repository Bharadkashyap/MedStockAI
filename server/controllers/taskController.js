import Task from '../models/Task.js';
import User from '../models/User.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { ROLES, STAFF_ROLES } from '../config/roles.js';
import { audit } from '../utils/audit.js';
import { notify } from './notificationController.js';

export const listTasks = asyncHandler(async (req, res) => {
  const filter = req.user.role === ROLES.HOSPITAL_ADMIN ? {} : { assignedTo: req.user._id };
  if (req.query.status) filter.status = req.query.status;
  ok(res, await Task.find(filter).populate('assignedTo', 'name role').populate('assignedBy', 'name').sort({ status: 1, dueDate: 1, createdAt: -1 }).limit(300).lean());
});

export const createTask = asyncHandler(async (req, res) => {
  const { title, description, kind, priority, dueDate, assignedTo } = req.body;
  const user = await User.findOne({ _id: assignedTo, hospital: req.hospitalId, role: { $in: STAFF_ROLES }, isActive: true });
  if (!user) throw new AppError('Choose an active staff member of your hospital', 400);
  const t = await Task.create({ title, description, kind, priority, dueDate: dueDate || undefined, assignedTo: user._id, assignedBy: req.user._id });
  notify({ hospital: req.hospitalId, user: user._id, type: 'task', title: `New task: ${title}`, message: dueDate ? `Due ${new Date(dueDate).toLocaleDateString('en-IN')}` : undefined, link: '/tasks' });
  audit(req, 'task.create', { entity: 'Task', id: t._id, summary: `Task "${title}" assigned to ${user.name}` });
  ok(res, t, 'Task assigned', 201);
});

export const setStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  if (!['open', 'in_progress', 'done'].includes(status)) throw new AppError('Invalid status', 400);
  const t = await Task.findById(req.params.id);
  if (!t) throw new AppError('Task not found', 404);
  if (req.user.role !== ROLES.HOSPITAL_ADMIN && String(t.assignedTo) !== String(req.user._id)) throw new AppError('This task is assigned to someone else', 403);
  t.status = status;
  t.completedAt = status === 'done' ? new Date() : undefined;
  if (status !== 'done') {
    t.isDeleted = false;
    t.deletedAt = null;
    t.deletionReason = null;
  }
  await t.save();
  if (status === 'done' && String(t.assignedBy) !== String(req.user._id)) notify({ hospital: req.hospitalId, user: t.assignedBy, type: 'task', title: `Task done: ${t.title}`, message: `Completed by ${req.user.name}`, link: '/tasks' });
  audit(req, 'task.status', { entity: 'Task', id: t._id, summary: `Task "${t.title}" marked ${status}` });
  ok(res, t, 'Task updated');
});

export const deleteTask = asyncHandler(async (req, res) => {
  const reason = req.body?.reason ? String(req.body.reason).trim() : 'Deleted by Hospital Admin';
  const t = await Task.findOneAndUpdate(
    { _id: req.params.id },
    { $set: { isDeleted: true, deletedAt: new Date(), deletionReason: reason } },
    { new: true }
  );
  if (!t) throw new AppError('Task not found', 404);
  audit(req, 'task.delete', { entity: 'Task', id: t._id, summary: `Task "${t.title}" soft-deleted` });
  ok(res, null, 'Task deleted');
});
