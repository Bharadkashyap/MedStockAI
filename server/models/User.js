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
    // Personal information (optional at creation; staff can complete after first login)
    gender: { type: String, enum: ['Male', 'Female', 'Other', 'Prefer not to say'] },
    dateOfBirth: { type: Date },
    address: { type: String, trim: true, maxlength: [300, 'Address cannot exceed 300 characters'] },
    // Professional information (managed by Hospital Admin)
    employeeId: { type: String, trim: true, uppercase: true, maxlength: [40, 'Employee ID cannot exceed 40 characters'] },
    designation: { type: String, trim: true, maxlength: [80, 'Designation cannot exceed 80 characters'] },
    joiningDate: { type: Date },
    employmentStatus: { type: String, enum: ['Active', 'Inactive', 'On Leave'], default: 'Active' },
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
    twoFactor: {
      enabled: { type: Boolean, default: false },
      secretEnc: { type: String, select: false },
      pendingSecretEnc: { type: String, select: false },
      pendingExpiresAt: { type: Date, select: false },
      enabledAt: Date,
      disabledAt: Date,
      lastUsedTimeStep: { type: Number, select: false },
      backupCodes: {
        type: [
          {
            codeHash: { type: String, required: true },
            salt: { type: String, required: true },
            used: { type: Boolean, default: false },
            usedAt: { type: Date, default: null },
          },
        ],
        select: false,
        default: undefined,
      },
      challenge: {
        tokenHash: { type: String, select: false },
        expiresAt: { type: Date, select: false },
        attempts: { type: Number, default: 0, select: false },
      },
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
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.password;
        delete ret.loginOtp;
        delete ret.resetPasswordToken;
        delete ret.resetPasswordExpires;
        delete ret.passwordChangeOtp;
        delete ret.passwordChangeToken;
        if (ret.twoFactor) {
          ret.twoFactor = {
            enabled: Boolean(ret.twoFactor.enabled),
            enabledAt: ret.twoFactor.enabledAt || null,
            disabledAt: ret.twoFactor.disabledAt || null,
          };
        }
        return ret;
      },
    },
  }
);

// Employee ID must be unique within each hospital (ignores legacy/admin users without employeeId)
userSchema.index(
  { hospital: 1, employeeId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      hospital: { $exists: true, $type: 'objectId' },
      employeeId: { $exists: true, $type: 'string' },
    },
  }
);

userSchema.pre('save', async function () {
  if (this.isModified('password')) this.password = await bcrypt.hash(this.password, 10);
});

userSchema.methods.matchPassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

export default mongoose.model('User', userSchema);
