import Category from '../models/Category.js';
import Medicine from '../models/Medicine.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';

export const listCategories = asyncHandler(async (req, res) => {
  const [cats, counts] = await Promise.all([
    Category.find().sort({ name: 1 }).lean(),
    Medicine.aggregate([{ $group: { _id: '$category', n: { $sum: 1 } } }]),
  ]);
  const map = new Map(counts.map((c) => [String(c._id), c.n]));
  ok(res, cats.map((c) => ({ ...c, medicineCount: map.get(String(c._id)) || 0 })));
});

export const createCategory = asyncHandler(async (req, res) => {
  const cat = await Category.create({ name: req.body.name, description: req.body.description });
  audit(req, 'category.create', { entity: 'Category', id: cat._id, summary: `Category ${cat.name} created` });
  ok(res, cat, 'Category created', 201);
});

export const updateCategory = asyncHandler(async (req, res) => {
  const cat = await Category.findByIdAndUpdate(req.params.id, { name: req.body.name, description: req.body.description }, { new: true, runValidators: true });
  if (!cat) throw new AppError('Category not found', 404);
  ok(res, cat, 'Category updated');
});

export const deleteCategory = asyncHandler(async (req, res) => {
  if (await Medicine.exists({ category: req.params.id })) throw new AppError('This category still has medicines. Move or remove them first.', 400);
  await Category.findByIdAndDelete(req.params.id);
  ok(res, null, 'Category deleted');
});
