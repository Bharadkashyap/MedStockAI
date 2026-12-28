/**
 * Common field-by-field validation utilities for MedStock AI forms.
 */

// Basic regular expressions
export const REGEX = {
  // Letters and appropriate name characters (spaces, apostrophes, hyphens, periods)
  NAME: /^[a-zA-Z\s.'-]+$/,
  // Exactly 10 digits mobile number (Indian standard starting 6-9 preferred, or any 10-digit)
  MOBILE: /^[6-9]\d{9}$/,
  MOBILE_ANY10: /^\d{10}$/,
  // Exactly 6 digits PIN code
  PINCODE: /^\d{6}$/,
  // Standard valid email format
  EMAIL: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
  // Decimal number >= 0
  NON_NEGATIVE_DECIMAL: /^\d+(\.\d+)?$/,
  // Whole integer >= 0
  NON_NEGATIVE_INT: /^\d+$/,
  // Positive integer >= 1
  POSITIVE_INT: /^[1-9]\d*$/,
  // Alphanumeric + spaces/hyphens
  ALPHANUMERIC: /^[a-zA-Z0-9\s-]+$/,
};

/**
 * Validate Person Name (First Name, Last Name, Full Name).
 * Default max is 25 characters as specified in requirements.
 */
export function validatePersonName(value, label = 'Name', { required = true, max = 25 } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (v.length > max) {
    return `${label} cannot exceed ${max} characters (currently ${v.length})`;
  }
  if (!REGEX.NAME.test(v)) {
    return `${label} can only contain letters, spaces, hyphens, and dots`;
  }
  return '';
}

/**
 * Validate First Name specifically (max 25 chars, letters only).
 */
export function validateFirstName(value, { required = true, max = 25 } = {}) {
  return validatePersonName(value, 'First name', { required, max });
}

/**
 * Validate Last Name specifically (max 25 chars, letters only).
 */
export function validateLastName(value, { required = true, max = 25 } = {}) {
  return validatePersonName(value, 'Last name', { required, max });
}

/**
 * Validate General Name (Hospital Name, Supplier Name, Medicine Name, Category Name).
 */
export function validateGeneralName(value, label = 'Name', { required = true, min = 2, max = 100 } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (v.length < min) {
    return `${label} must be at least ${min} characters`;
  }
  if (v.length > max) {
    return `${label} cannot exceed ${max} characters`;
  }
  return '';
}

/**
 * Validate Mobile / Phone Number (10 digits).
 */
export function validateMobile(value, label = 'Mobile number', { required = true } = {}) {
  const v = String(value || '').replace(/[\s-]/g, '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (!/^\d+$/.test(v)) {
    return `${label} must contain digits only`;
  }
  if (v.length !== 10) {
    return `${label} must be exactly 10 digits`;
  }
  if (!REGEX.MOBILE.test(v)) {
    return `${label} must start with 6, 7, 8, or 9`;
  }
  return '';
}

/**
 * Validate General Phone (allows 7-15 digits, e.g. landline with STD code or international).
 */
export function validatePhone(value, label = 'Phone number', { required = false } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  const digitsOnly = v.replace(/[\s+()-]/g, '');
  if (!/^\d+$/.test(digitsOnly)) {
    return `${label} must contain digits only`;
  }
  if (digitsOnly.length < 7 || digitsOnly.length > 15) {
    return `${label} must be between 7 and 15 digits`;
  }
  return '';
}

/**
 * Validate PIN Code (6 digits).
 */
export function validatePinCode(value, label = 'PIN code', { required = true } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (!/^\d+$/.test(v)) {
    return `${label} must contain digits only`;
  }
  if (v.length !== 6) {
    return `${label} must be exactly 6 digits`;
  }
  return '';
}

/**
 * Validate Email Address.
 */
export function validateEmail(value, label = 'Email', { required = true } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (!REGEX.EMAIL.test(v)) {
    return 'Enter a valid email address';
  }
  return '';
}

/**
 * Validate Password.
 */
export function validatePassword(value, label = 'Password', { min = 6, required = true } = {}) {
  const v = String(value || '');
  if (!v) {
    return required ? `${label} is required` : '';
  }
  if (v.length < min) {
    return `${label} must be at least ${min} characters`;
  }
  return '';
}

/**
 * Validate Age (1 to 120).
 */
export function validateAge(value, label = 'Age', { min = 1, max = 120, required = true } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  const num = Number(v);
  if (Number.isNaN(num) || !Number.isInteger(num)) {
    return `${label} must be a whole number`;
  }
  if (num < min || num > max) {
    return `${label} must be between ${min} and ${max}`;
  }
  return '';
}

/**
 * Validate Quantity (Positive integer >= 1 or non-negative integer >= 0).
 */
export function validateQuantity(value, label = 'Quantity', { required = true, min = 1, integer = true } = {}) {
  const v = String(value === undefined || value === null ? '' : value).trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  const num = Number(v);
  if (Number.isNaN(num)) {
    return `${label} must be a number`;
  }
  if (integer && !Number.isInteger(num)) {
    return `${label} must be a whole number`;
  }
  if (num < min) {
    return `${label} must be at least ${min}`;
  }
  return '';
}

/**
 * Validate Price / MRP / Cost (Non-negative decimal number).
 */
export function validatePrice(value, label = 'Price', { required = true, min = 0, max } = {}) {
  const v = String(value === undefined || value === null ? '' : value).trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  const num = Number(v);
  if (Number.isNaN(num)) {
    return `${label} must be a valid number`;
  }
  if (num < min) {
    return `${label} cannot be negative`;
  }
  if (max !== undefined && num > max) {
    return `${label} cannot exceed ${max}`;
  }
  return '';
}

/**
 * Validate Address Line 1 (Required, max 150 chars).
 */
export function validateAddressLine1(value, label = 'Address Line 1', { required = true, max = 150 } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required (House/Building No., Street)` : '';
  }
  if (v.length > max) {
    return `${label} cannot exceed ${max} characters`;
  }
  return '';
}

/**
 * Validate Address Line 2 (Optional, max 150 chars).
 */
export function validateAddressLine2(value, label = 'Address Line 2', { max = 150 } = {}) {
  const v = String(value || '').trim();
  if (v && v.length > max) {
    return `${label} cannot exceed ${max} characters`;
  }
  return '';
}

/**
 * Validate Date with past/future restrictions.
 */
export function validateDate(value, label = 'Date', { required = true, notInFuture = false, notInPast = false } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `${label} is required` : '';
  }
  const d = new Date(v);
  if (Number.isNaN(d.getTime())) {
    return `${label} must be a valid date`;
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(d);
  target.setHours(0, 0, 0, 0);

  if (notInFuture && target > today) {
    return `${label} cannot be in the future`;
  }
  if (notInPast && target < today) {
    return `${label} cannot be in the past`;
  }
  return '';
}

/**
 * Validate Dropdown Selection.
 */
export function validateDropdown(value, label = 'Selection', { required = true } = {}) {
  const v = String(value || '').trim();
  if (!v) {
    return required ? `Please select a ${label}` : '';
  }
  return '';
}

// -----------------------------------------------------------------------------
// Interactive Keyboard & Input Sanitize Helpers
// -----------------------------------------------------------------------------

/**
 * Prevents typing characters that are not digits.
 * Allows control keys: Backspace, Tab, Enter, Escape, Arrow keys, Delete, Copy/Paste (Ctrl/Cmd + C/V/A).
 */
export function handleNumericKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const allowedControlKeys = ['Backspace', 'Tab', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Home', 'End'];
  if (allowedControlKeys.includes(e.key)) return;
  if (!/^\d$/.test(e.key)) {
    e.preventDefault();
  }
}

/**
 * Prevents typing characters that are not decimal numbers (digits and at most one decimal point).
 */
export function handleDecimalKeyDown(e) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const allowedControlKeys = ['Backspace', 'Tab', 'Enter', 'Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Home', 'End'];
  if (allowedControlKeys.includes(e.key)) return;
  if (e.key === '.') {
    if (e.target.value.includes('.')) {
      e.preventDefault();
    }
    return;
  }
  if (!/^\d$/.test(e.key)) {
    e.preventDefault();
  }
}

/**
 * Sanitizes input to digits only.
 */
export function sanitizeDigits(val) {
  return String(val || '').replace(/\D/g, '');
}

/**
 * Sanitizes input to letters and acceptable name characters.
 */
export function sanitizeLetters(val) {
  return String(val || '').replace(/[^a-zA-Z\s.'-]/g, '');
}
