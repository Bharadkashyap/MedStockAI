import mongoose from "mongoose";
import tenantPlugin from "../lib/tenant.js";
import { SupplierBase } from "./_collections.js";

const supplierSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, "Supplier name is required"],
    trim: true,
  },
  contactPerson: { type: String, trim: true },
  phone: { type: String, required: [true, "Phone is required"], trim: true },
  email: { type: String, lowercase: true, trim: true },
  addressLine1: {
    type: String,
    trim: true,
    maxlength: [150, "Address Line 1 cannot exceed 150 characters"],
  },
  addressLine2: {
    type: String,
    trim: true,
    maxlength: [150, "Address Line 2 cannot exceed 150 characters"],
  },
  address: { type: String, trim: true },
  city: { type: String, trim: true },
  state: { type: String, trim: true },
  pincode: { type: String, trim: true },
  gstNumber: { type: String, trim: true, uppercase: true },
  drugLicense: { type: String, trim: true },
  paymentTerms: { type: String, default: "30 days credit" },
  leadTimeDays: { type: Number, default: 3, min: 0 }, // used by the AI reorder logic
  isActive: { type: Boolean, default: true },
});

supplierSchema.pre("save", function (next) {
  if (this.addressLine1 || this.addressLine2) {
    this.address = [this.addressLine1, this.addressLine2]
      .filter(Boolean)
      .join(", ");
  } else if (this.address && !this.addressLine1) {
    this.addressLine1 = this.address;
  }
  if (typeof next === "function") next();
});

supplierSchema.index(
  { hospital: 1, name: 1 },
  { unique: true, partialFilterExpression: { recordType: "supplier" } },
);

supplierSchema.plugin(tenantPlugin);

export default mongoose.models.Supplier ||
  SupplierBase.discriminator("Supplier", supplierSchema, "supplier");
