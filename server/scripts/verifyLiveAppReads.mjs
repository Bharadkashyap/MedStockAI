import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import Medicine from '../models/Medicine.js';
import Category from '../models/Category.js';
import Batch from '../models/Batch.js';
import StockMovement from '../models/StockMovement.js';
import StockCount from '../models/StockCount.js';
import Disposal from '../models/Disposal.js';
import Sale from '../models/Sale.js';
import BloodUnit from '../models/BloodUnit.js';
import Supplier from '../models/Supplier.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import TransferRequest from '../models/TransferRequest.js';
import Notification from '../models/Notification.js';
import EmailLog from '../models/EmailLog.js';
import AuditLog from '../models/AuditLog.js';
import Task from '../models/Task.js';
import AIPredictionLog from '../models/AIPredictionLog.js';
import SystemError from '../models/SystemError.js';
import Counter from '../models/Counter.js';
import SystemSetting from '../models/SystemSetting.js';
import { runWithHospital, unscoped } from '../lib/tenant.js';
import { fefoBatches, getSettings, getStockSummaryMap, getSystemSettings } from '../utils/inventory.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

async function main() {
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    const allCols = (await db.listCollections().toArray()).map((c) => c.name).sort();
    const hospitals = await Hospital.find().select('name code status settings').lean();
    const sterling = hospitals.find((h) => h.code === 'STH-RJK');
    const sai = hospitals.find((h) => h.code === 'SAI-RJK');
    if (!sterling || !sai) throw new Error('Expected Sterling and Sai hospitals in test DB');

    // Verify all 23 Mongoose models query their 10 collections cleanly (unscoped)
    const unscopedCounts = await unscoped(async () => ({
      hospitals: await Hospital.countDocuments(),
      users: await User.countDocuments(),
      medicines: await Medicine.countDocuments(),
      categories: await Category.countDocuments(),
      batches: await Batch.countDocuments(),
      stockMovements: await StockMovement.countDocuments(),
      stockCounts: await StockCount.countDocuments(),
      disposals: await Disposal.countDocuments(),
      sales: await Sale.countDocuments(),
      bloodUnits: await BloodUnit.countDocuments(),
      suppliers: await Supplier.countDocuments(),
      purchaseOrders: await PurchaseOrder.countDocuments(),
      resourceListings: await ResourceListing.countDocuments(),
      resourceRequests: await ResourceRequest.countDocuments(),
      transferRequests: await TransferRequest.countDocuments(),
      notifications: await Notification.countDocuments(),
      emailLogs: await EmailLog.countDocuments(),
      auditLogs: await AuditLog.countDocuments(),
      tasks: await Task.countDocuments(),
      aiPredictionLogs: await AIPredictionLog.countDocuments(),
      systemErrors: await SystemError.countDocuments(),
      counters: await Counter.countDocuments(),
      systemSettings: await SystemSetting.countDocuments(),
    }));

    // Verify multi-hospital tenant isolation & cross-model populate / FEFO / settings on Sterling vs Sai
    const sterlingCheck = await runWithHospital(sterling._id, async () => {
      const settings = await getSettings();
      const meds = await Medicine.find().populate('category', 'name').lean();
      const sampleMed = meds[0];
      const fefo = sampleMed ? await fefoBatches(sampleMed._id).lean() : [];
      const summary = await getStockSummaryMap(settings);
      const batchSample = await Batch.findOne().populate('medicine', 'name').lean();
      const salesCount = await Sale.countDocuments();
      const bloodCount = await BloodUnit.countDocuments();
      const sys = await getSystemSettings(); // must read global SystemSetting even inside hospital ALS context!
      return {
        settingsPharmacyName: settings?.pharmacyName,
        medicineCount: meds.length,
        allBelongToSterling: meds.every((m) => String(m.hospital) === String(sterling._id)),
        firstCategoryName: sampleMed?.category?.name || null,
        fefoCountForSampleMed: fefo.length,
        fefoSorted: fefo.every((b, idx) => idx === 0 || new Date(fefo[idx - 1].expiryDate) <= new Date(b.expiryDate)),
        summaryEntries: summary.size,
        batchPopulateMedOk: Boolean(batchSample?.medicine?.name),
        salesCount,
        bloodCount,
        globalSysKey: sys?.key,
      };
    });

    const saiCheck = await runWithHospital(sai._id, async () => {
      const meds = await Medicine.find().select('hospital').lean();
      const batches = await Batch.find().select('hospital').lean();
      const sales = await Sale.find().select('hospital').lean();
      const blood = await BloodUnit.find().select('hospital').lean();
      return {
        medicineCount: meds.length,
        batchCount: batches.length,
        salesCount: sales.length,
        bloodCount: blood.length,
        zeroSterlingLeakage:
          meds.every((m) => String(m.hospital) === String(sai._id)) &&
          batches.every((b) => String(b.hospital) === String(sai._id)) &&
          sales.every((s) => String(s.hospital) === String(sai._id)) &&
          blood.every((u) => String(u.hospital) === String(sai._id)),
      };
    });

    // Verify embedded ResourceRequest (`XRQ-000001`) preserves reservations[] and transfer
    const xrq1 = await ResourceRequest.findOne({ requestNumber: 'XRQ-000001' }).lean();
    const xrqCheck = xrq1
      ? {
          requestNumber: xrq1.requestNumber,
          status: xrq1.status,
          reservationsCount: xrq1.reservations?.length || 0,
          hasTransfer: Boolean(xrq1.transfer?._id),
          transferStatus: xrq1.transfer?.status || null,
        }
      : null;

    console.log(
      JSON.stringify(
        {
          databaseName: mongoose.connection.name,
          totalLiveCollectionsIncludingUntouchedSources: allCols.length,
          unscopedCounts,
          sterlingCheck,
          saiCheck,
          xrqCheck,
        },
        null,
        2
      )
    );
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
