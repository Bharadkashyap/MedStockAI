import mongoose from "mongoose";
import tenantPlugin from "../lib/tenant.js";
import { InventoryBase } from "./_collections.js";

// The audit trail: every change to stock is written here (stored in `inventory` via discriminator).
const movementSchema = new mongoose.Schema({
  medicine: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Medicine",
    required: true,
    index: true,
  },
  batch: { type: mongoose.Schema.Types.ObjectId, ref: "Batch", required: true },
  batchNumber: String,
  type: {
    type: String,
    enum: [
      "purchase_in",
      "manual_in",
      "sale_out",
      "sale_return",
      "damage_out",
      "expired_writeoff",
      "adjustment_out",
      "supplier_return",
      "transfer_out",
      "transfer_in",
    ],
    required: true,
  },
  direction: { type: String, enum: ["in", "out"], required: true },
  quantity: { type: Number, required: true, min: 1 },
  balanceAfter: { type: Number, default: 0 }, // batch stock after this movement
  reference: {
    model: String,
    id: mongoose.Schema.Types.ObjectId,
    number: String,
  },
  note: String,
  performedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
});

movementSchema.index({ inventoryType: 1, hospital: 1, createdAt: -1 });
movementSchema.index({ createdAt: -1 });

movementSchema.plugin(tenantPlugin);

export default mongoose.models.StockMovement ||
  InventoryBase.discriminator("StockMovement", movementSchema, "movement");
