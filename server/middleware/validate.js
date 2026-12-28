import { AppError } from '../utils/helpers.js';

// Tiny validator. Usage: validate({ name: { required: true, label: 'Name' }, qty: { type: 'number', min: 1 } })
export const validate = (rules) => (req, res, next) => {
  const errors = [];
  for (const [field, r] of Object.entries(rules)) {
    const label = r.label || field;
    let v = req.body[field];
    if (typeof v === 'string' && r.trim !== false) v = v.trim();
    const empty = v === undefined || v === null || v === '';
    if (empty) {
      if (r.required) errors.push(`${label} is required`);
      continue;
    }
    if (r.type === 'number' || r.type === 'positiveNumber') {
      if (Number.isNaN(Number(v))) { errors.push(`${label} must be a number`); continue; }
      if (r.type === 'positiveNumber' && Number(v) < 0) errors.push(`${label} must be a positive number`);
      if (r.min !== undefined && Number(v) < r.min) errors.push(`${label} must be at least ${r.min}`);
      if (r.max !== undefined && Number(v) > r.max) errors.push(`${label} must be at most ${r.max}`);
      if (r.integer && !Number.isInteger(Number(v))) errors.push(`${label} must be a whole number`);
    }
    if (r.type === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) errors.push(`${label} must be a valid email`);
    if (r.type === 'mobile' && !/^\d{10}$/.test(String(v).replace(/[\s-]/g, ''))) errors.push(`${label} must be a valid 10-digit mobile number`);
    if (r.type === 'pincode' && !/^\d{6}$/.test(String(v).trim())) errors.push(`${label} must be a valid 6-digit PIN code`);
    if (r.type === 'name' && !/^[a-zA-Z\s.'-]+$/.test(v)) errors.push(`${label} can only contain letters and appropriate name characters`);
    if (r.type === 'date' && Number.isNaN(new Date(v).getTime())) errors.push(`${label} must be a valid date`);
    if (r.minLength && String(v).length < r.minLength) errors.push(`${label} must be at least ${r.minLength} characters`);
    if (r.maxLength && String(v).length > r.maxLength) errors.push(`${label} cannot exceed ${r.maxLength} characters`);
    if (r.enum && !r.enum.includes(v)) errors.push(`${label} must be one of: ${r.enum.join(', ')}`);
  }
  if (errors.length) return next(new AppError(errors.join('. '), 400));
  next();
};
