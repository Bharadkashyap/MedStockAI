import mongoose from 'mongoose';

// Shared base models for the 10-collection MongoDB architecture.
// Child models attach via Model.discriminator(...) so each domain shares one collection
// while preserving per-model validation, tenant isolation (tenantPlugin), and soft delete.

function makeBase(modelName, collection, discriminatorKey = 'recordType') {
  if (mongoose.models[modelName]) return mongoose.models[modelName];
  const schema = new mongoose.Schema({}, { discriminatorKey, collection, timestamps: true });
  return mongoose.model(modelName, schema);
}

export const MedicineCatalogBase = makeBase('MedicineCatalogRecord', 'medicines', 'recordType');
export const InventoryBase = makeBase('InventoryRecord', 'inventory', 'inventoryType');
export const SupplierBase = makeBase('SupplierRecord', 'suppliers', 'recordType');
export const ResourceExchangeBase = makeBase('ResourceExchangeRecord', 'resourceexchange', 'recordType');
export const NotificationBase = makeBase('NotificationRecord', 'notifications', 'recordType');
export const SystemRecordBase = makeBase('SystemRecord', 'systemrecords', 'recordType');
