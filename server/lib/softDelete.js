// Soft delete plugin: adds `isDeleted`, `deletedAt`, and `deletionReason` fields and
// automatically excludes soft-deleted documents from normal queries and aggregations.
// Callers that intentionally need deleted records (e.g. cleanup job, issue reopen) can pass
// `.setOptions({ includeDeleted: true })` or query `isDeleted` explicitly.

const QUERY_OPS = [
  'find',
  'findOne',
  'findOneAndUpdate',
  'findOneAndDelete',
  'findOneAndReplace',
  'countDocuments',
  'distinct',
  'updateOne',
  'updateMany',
  'replaceOne',
  'deleteOne',
  'deleteMany',
];

export default function softDeletePlugin(schema) {
  schema.add({
    isDeleted: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null, index: true },
    deletionReason: { type: String, trim: true, default: null },
  });

  schema.index({ isDeleted: 1, deletedAt: 1 });

  schema.pre(QUERY_OPS, function () {
    if (this.getOptions()?.includeDeleted) return;
    const filter = this.getFilter();
    if (filter && Object.prototype.hasOwnProperty.call(filter, 'isDeleted')) return;
    this.where({ isDeleted: { $ne: true } });
  });

  schema.pre('aggregate', function () {
    if (this.options?.includeDeleted) return;
    const pipeline = this.pipeline();
    const first = pipeline[0];
    if (pipeline.some((stage) => stage?.$match && Object.prototype.hasOwnProperty.call(stage.$match, 'isDeleted'))) {
      return;
    }
    const matchStage = { $match: { isDeleted: { $ne: true } } };
    if (first?.$geoNear) {
      pipeline.splice(1, 0, matchStage);
    } else {
      pipeline.unshift(matchStage);
    }
  });
}
