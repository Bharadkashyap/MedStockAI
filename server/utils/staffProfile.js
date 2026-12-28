import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import { AppError } from './helpers.js';

export const GENDERS = ['Male', 'Female', 'Other', 'Prefer not to say'];
export const EMPLOYMENT_STATUSES = ['Active', 'Inactive', 'On Leave'];

// Fields that staff CANNOT alter through self-service PUT /api/auth/profile
export const RESTRICTED_SELF_FIELDS = [
  'role',
  'employeeId',
  'department',
  'customDepartment',
  'designation',
  'joiningDate',
  'employmentStatus',
  'isActive',
  'hospital',
  'password',
];

const NAME_RX = /^[a-zA-Z\s.'-]+$/;
const MOBILE_RX = /^[6-9]\d{9}$/;
const EMP_ID_RX = /^[A-Z0-9][A-Z0-9_-]*$/;

export function cleanTrim(val) {
  if (val === undefined || val === null) return undefined;
  return String(val).trim();
}

export function validateOptionalDate(value, label, { notInFuture = false, minYear = 1900 } = {}) {
  if (value === '' || value === null) return null; // explicit clear
  if (value === undefined) return undefined; // omitted
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) {
    throw new AppError(`${label} must be a valid date`, 400);
  }
  const year = d.getUTCFullYear();
  if (year < minYear || year > 2100) {
    throw new AppError(`${label} year must be between ${minYear} and 2100`, 400);
  }
  if (notInFuture) {
    const todayEnd = new Date();
    todayEnd.setHours(23, 59, 59, 999);
    if (d.getTime() > todayEnd.getTime()) {
      throw new AppError(`${label} cannot be in the future`, 400);
    }
  }
  return d;
}

/**
 * Validates personal profile fields on create/update.
 * Returns normalized patch object containing ONLY explicitly provided fields.
 */
export function validatePersonalFields(body = {}, { requireName = false, requirePhone = false } = {}) {
  const out = {};

  if (body.name !== undefined || requireName) {
    const name = cleanTrim(body.name);
    if (!name) throw new AppError('Full name is required', 400);
    if (name.length > 50) throw new AppError('Full name cannot exceed 50 characters', 400);
    if (!NAME_RX.test(name)) {
      throw new AppError('Full name can only contain letters, spaces, hyphens, apostrophes, and dots', 400);
    }
    out.name = name;
  }

  if (body.phone !== undefined || requirePhone) {
    const raw = cleanTrim(body.phone);
    if (!raw) {
      if (requirePhone) throw new AppError('Mobile number is required', 400);
      out.phone = undefined;
    } else {
      const digits = raw.replace(/[\s-]/g, '');
      if (!/^\d+$/.test(digits)) throw new AppError('Mobile number must contain digits only', 400);
      if (digits.length !== 10) throw new AppError('Mobile number must be exactly 10 digits', 400);
      if (!MOBILE_RX.test(digits)) throw new AppError('Mobile number must start with 6, 7, 8, or 9', 400);
      out.phone = digits;
    }
  }

  if (body.gender !== undefined) {
    const g = cleanTrim(body.gender);
    if (!g) {
      out.gender = undefined;
    } else if (!GENDERS.includes(g)) {
      throw new AppError(`Gender must be one of: ${GENDERS.join(', ')}`, 400);
    } else {
      out.gender = g;
    }
  }

  if (body.dateOfBirth !== undefined) {
    const dob = validateOptionalDate(body.dateOfBirth, 'Date of birth', {
      notInFuture: true,
      minYear: 1900,
    });
    out.dateOfBirth = dob === null ? undefined : dob;
  }

  if (body.address !== undefined) {
    const addr = cleanTrim(body.address);
    if (!addr) {
      out.address = undefined;
    } else if (addr.length > 300) {
      throw new AppError('Address cannot exceed 300 characters', 400);
    } else {
      out.address = addr;
    }
  }

  return out;
}

/**
 * Validates professional fields managed by Hospital Admin.
 * Does not touch department here (use resolveAndSyncDepartment for Hospital sync & dedup).
 */
export function validateProfessionalFields(body = {}, { requireDesignation = false } = {}) {
  const out = {};

  if (body.employeeId !== undefined) {
    const raw = cleanTrim(body.employeeId);
    if (!raw) {
      out.employeeId = undefined;
    } else {
      const normalized = raw.toUpperCase();
      if (normalized.length > 40) throw new AppError('Employee ID cannot exceed 40 characters', 400);
      if (!EMP_ID_RX.test(normalized)) {
        throw new AppError('Employee ID can only contain uppercase letters, numbers, hyphens, and underscores', 400);
      }
      out.employeeId = normalized;
    }
  }

  if (body.designation !== undefined || requireDesignation) {
    const des = cleanTrim(body.designation);
    if (!des) {
      if (requireDesignation) throw new AppError('Designation / Job Title is required', 400);
      out.designation = undefined;
    } else if (des.length < 2 || des.length > 80) {
      throw new AppError('Designation must be between 2 and 80 characters', 400);
    } else {
      out.designation = des;
    }
  }

  if (body.joiningDate !== undefined) {
    const jd = validateOptionalDate(body.joiningDate, 'Joining date', {
      notInFuture: false,
      minYear: 1950,
    });
    out.joiningDate = jd === null ? undefined : jd;
  }

  if (body.employmentStatus !== undefined) {
    const st = cleanTrim(body.employmentStatus);
    if (!EMPLOYMENT_STATUSES.includes(st)) {
      throw new AppError(`Employment status must be one of: ${EMPLOYMENT_STATUSES.join(', ')}`, 400);
    }
    out.employmentStatus = st;
  }

  return out;
}

/**
 * Resolves a staff member's department against the hospital's existing `departments` list.
 * - When `department === 'Other'`, requires `customDepartment`, reuses an existing match case-insensitively,
 *   or adds the new department to `hospital.departments` once (no duplicate records).
 * - When `department` is selected directly, matches case-insensitively against `hospital.departments`.
 *   If the hospital has no departments yet, records the legacy/first department without duplicating.
 */
export async function resolveAndSyncDepartment(hospitalId, { department, customDepartment }) {
  const deptRaw = cleanTrim(department);
  const customRaw = cleanTrim(customDepartment);

  if (deptRaw === undefined && customRaw === undefined) return { provided: false };
  if (!deptRaw) return { provided: true, department: undefined, addedDepartment: null };

  const hospital = await Hospital.findById(hospitalId);
  if (!hospital) throw new AppError('Hospital not found', 404);

  const existingList = hospital.departments || [];
  const findExisting = (name) =>
    existingList.find((d) => String(d.name || '').trim().toLowerCase() === name.toLowerCase());

  if (deptRaw.toLowerCase() === 'other') {
    if (!customRaw) {
      throw new AppError('Please enter the department name when selecting "Other"', 400);
    }
    if (customRaw.length < 2 || customRaw.length > 60) {
      throw new AppError('Department name must be between 2 and 60 characters', 400);
    }
    const existing = findExisting(customRaw);
    if (existing) {
      return { provided: true, department: existing.name, addedDepartment: null };
    }
    hospital.departments.push({ name: customRaw });
    await hospital.save();
    return { provided: true, department: customRaw, addedDepartment: customRaw };
  }

  if (deptRaw.length < 2 || deptRaw.length > 60) {
    throw new AppError('Department name must be between 2 and 60 characters', 400);
  }

  const matched = findExisting(deptRaw);
  if (matched) {
    return { provided: true, department: matched.name, addedDepartment: null };
  }

  if (existingList.length === 0) {
    // Backward compatibility: register first department on hospitals with an empty list (no duplicates)
    hospital.departments.push({ name: deptRaw });
    await hospital.save();
    return { provided: true, department: deptRaw, addedDepartment: deptRaw };
  }

  throw new AppError(
    `Department "${deptRaw}" is not in your hospital's department list. Select an existing department or choose "Other" to add it.`,
    400
  );
}

/**
 * Generates the next unique Employee ID within the given hospital: <HOSP_CODE>-EMP-001, -002, ...
 */
export async function generateEmployeeId(hospitalId) {
  const hospital = await Hospital.findById(hospitalId).select('code').lean();
  const prefixRaw = String(hospital?.code || 'HSP')
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  const prefix = `${prefixRaw || 'HSP'}-EMP-`;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const rx = new RegExp(`^${escaped}(\\d+)$`);

  const existing = await User.find({
    hospital: hospitalId,
    employeeId: { $regex: rx },
  })
    .select('employeeId')
    .lean();

  let maxNum = 0;
  for (const row of existing) {
    const m = String(row.employeeId || '').match(rx);
    if (m) {
      const n = Number.parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(3, '0')}`;
}

export async function assertEmployeeIdUnique(hospitalId, employeeId, excludeUserId = null) {
  if (!employeeId) return;
  const query = { hospital: hospitalId, employeeId };
  if (excludeUserId) query._id = { $ne: excludeUserId };
  const exists = await User.exists(query);
  if (exists) {
    throw new AppError(`Employee ID "${employeeId}" is already assigned within this hospital`, 409);
  }
}

export function formatAuditVal(v) {
  if (v === undefined || v === null || v === '') return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return v;
}

export function diffFields(before, after, keys) {
  const changes = {};
  for (const k of keys) {
    const b = formatAuditVal(before[k]);
    const a = formatAuditVal(after[k]);
    if (String(b ?? '') !== String(a ?? '')) {
      changes[k] = { from: b, to: a };
    }
  }
  return changes;
}
