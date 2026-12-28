import mongoose from 'mongoose';
import tenantPlugin from '../lib/tenant.js';
import { MedicineCatalogBase } from './_collections.js';

const categorySchema = new mongoose.Schema({
  name: { type: String, required: [true, 'Category name is required'], trim: true },
  description: { type: String, trim: true },
});

categorySchema.index(
  { hospital: 1, name: 1 },
  { unique: true, partialFilterExpression: { recordType: 'category' } }
);

categorySchema.plugin(tenantPlugin);

export default mongoose.models.Category || MedicineCatalogBase.discriminator('Category', categorySchema, 'category');
