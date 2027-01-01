import mongoose from "mongoose";
import tenantPlugin from "../lib/tenant.js";
import { InventoryBase } from "../models/_collections.js";

// A physical stock count submitted by staff and reviewed by the Hospital Admin (stored in `inventory`).
const stockCountSchema = new mongoose.Schema({
  kind: { type: String, enum: ["medicine", "blood"], required: true },
  note: String,
  status: {
    type: String,
    enum: ["submitted", "reviewed"],
    default: "submitted",
  },
  // medicine count: one line per counted batch
  lines: [
    {
      batch: { type: mongoose.Schema.Types.ObjectId, ref: "Batch" },
      medicineName: String,
      batchNumber: String,
      systemQty: Number,
      countedQty: Number,
      variance: Number,
    },
  ],
  // blood count: expected units that were not found / scanned codes that are not in the system
  blood: {
    expected: Number,
    found: Number,
    missing: [{ unitNumber: String, bloodGroup: String, component: String }],
    unknown: [String],
  },
  totals: {
    systemQty: Number,
    countedQty: Number,
    variance: Number,
    linesWithVariance: Number,
  },
  countedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  reviewedAt: Date,
  reviewNote: String,
});

stockCountSchema.index({ createdAt: -1 });
stockCountSchema.plugin(tenantPlugin);

export default mongoose.models.StockCount ||
  InventoryBase.discriminator("StockCount", stockCountSchema, "count");
