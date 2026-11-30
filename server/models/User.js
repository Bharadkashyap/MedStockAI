import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import { ROLE_LIST, ROLES } from '../config/roles.js';

// NOT tenant-scoped by the plugin: users are filtered explicitly by hospital in the controllers.
const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: [true, 'Name is required'], trim: true },
    email: { type: String, required: [true, 'Email is required'], unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, minlength: [6, 'Password must be at least 6 characters'], select: false },
    role: { type: String, enum: ROLE_LIST, default: ROLES.PHARMACIST },
    // every role except super_admin belongs to exactly one hospital
    hospital: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Hospital',
      index: true,
      required: [function () { return this.role !== ROLES.SUPER_ADMIN; }, 'Hospital is required for this role'],
    },
    department: { type: String, trim: true },
    phone: { type: String, trim: true },
    isActive: { type: Boolean, default: true },
    isEmailVerified: { type: Boolean, default: true },
    passwordChangedAt: Date,
    lastLoginAt: Date,
    loginOtp: {
      codeHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
      attempts: { type: Number, default: 0, select: false },
      lastSentAt: { type: Date, select: false },
    },
    resetPasswordToken: { type: String, select: false },
    resetPasswordExpires: { type: Date, select: false },
    passwordChangeOtp: {
      codeHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
      attempts: { type: Number, default: 0, select: false },
      lastSentAt: { type: Date, select: false },
    },
    passwordChangeToken: {
      tokenHash: { type: String, select: false },
      expiresAt: { type: Date, select: false },
    },
    emailPreferences: {
      medicineAlerts: { type: Boolean, default: true },
      bloodAlerts: { type: Boolean, default: true },
      exchangeAlerts: { type: Boolean, default: true },
      procurementAlerts: { type: Boolean, default: true },
      securityAlerts: { type: Boolean, default: true },
      discrepancyAlerts: { type: Boolean, default: true },
      reports: { type: Boolean, default: true },
    },
  },
  { timestamps: true }
);

userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.matchPassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export default mongoose.model('User', userSchema);
