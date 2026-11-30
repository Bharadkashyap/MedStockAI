import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';

// Inventory tasks that a Hospital Admin assigns to Pharmacists / Blood Bank Staff.
const taskSchema = new mongoose.Schema(
  {
    title: { type: String, required: [true, 'Title is required'], trim: true },
    description: String,
    kind: { type: String, enum: ['general', 'stock_count', 'expiry_check', 'restock', 'verification'], default: 'general' },
    priority: { type: String, enum: ['low', 'normal', 'high'], default: 'normal' },
    status: { type: String, enum: ['open', 'in_progress', 'done'], default: 'open', index: true },
    dueDate: Date,
    assignedTo: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    assignedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    completedAt: Date,
  },
  { timestamps: true }
);

taskSchema.plugin(tenantPlugin);

export default mongoose.model('Task', taskSchema);
