import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateFirstName,
  validateLastName,
  validatePersonName,
  validateGeneralName,
  validateMobile,
  validatePhone,
  validatePinCode,
  validateEmail,
  validatePassword,
  validateAge,
  validateQuantity,
  validatePrice,
  validateAddressLine1,
  validateAddressLine2,
  validateDate,
  validateDropdown,
  sanitizeDigits,
  sanitizeLetters,
} from '../client/src/utils/validation.js';

test('1. Valid and Invalid Person Names (First & Last Names)', () => {
  // Valid names <= 25 chars
  assert.equal(validateFirstName('John'), '');
  assert.equal(validateLastName('Doe'), '');
  assert.equal(validateFirstName("O'Connor"), '');
  assert.equal(validateLastName('Smith-Jones'), '');
  assert.equal(validateFirstName('Dr. Rajesh'), '');

  // Exceeding 25 characters
  const longName = 'A'.repeat(26);
  assert.ok(validateFirstName(longName).includes('cannot exceed 25 characters'));
  assert.ok(validateLastName(longName).includes('cannot exceed 25 characters'));

  // Invalid characters (numeric and special symbols)
  assert.ok(validateFirstName('John123').includes('can only contain letters'));
  assert.ok(validateLastName('Doe@Hospital').includes('can only contain letters'));
  assert.ok(validateFirstName('Admin#1').includes('can only contain letters'));

  // Empty required name
  assert.ok(validateFirstName('').includes('is required'));
  assert.ok(validateLastName('   ').includes('is required'));
});

test('2. Mobile Number Validation (Digits Only & Length)', () => {
  // Valid Indian 10-digit mobile numbers
  assert.equal(validateMobile('9876543210'), '');
  assert.equal(validateMobile('8123456789'), '');
  assert.equal(validateMobile('7000000000'), '');
  assert.equal(validateMobile('6999999999'), '');

  // Non-digit characters
  assert.ok(validateMobile('98765abcde').includes('must contain digits only'));

  // Invalid length (less or more than 10 digits)
  assert.ok(validateMobile('98765').includes('must be exactly 10 digits'));
  assert.ok(validateMobile('987654321000').includes('must be exactly 10 digits'));

  // Invalid starting digit (not 6, 7, 8, or 9)
  assert.ok(validateMobile('1234567890').includes('must start with 6, 7, 8, or 9'));

  // Empty required mobile
  assert.ok(validateMobile('').includes('is required'));
});

test('3. PIN Code Validation (6 Digits Only)', () => {
  // Valid 6-digit PIN code
  assert.equal(validatePinCode('360001'), '');
  assert.equal(validatePinCode('110001'), '');

  // Non-digit characters
  assert.ok(validatePinCode('36000A').includes('must contain digits only'));

  // Invalid length
  assert.ok(validatePinCode('3600').includes('must be exactly 6 digits'));
  assert.ok(validatePinCode('3600011').includes('must be exactly 6 digits'));

  // Empty required PIN code
  assert.ok(validatePinCode('').includes('is required'));
});

test('4. Email Address Validation', () => {
  // Valid emails
  assert.equal(validateEmail('doctor@hospital.org'), '');
  assert.equal(validateEmail('admin.user@medstock.ai'), '');
  assert.equal(validateEmail('staff_1@apex.co.in'), '');

  // Invalid emails
  assert.ok(validateEmail('plainaddress').includes('valid email'));
  assert.ok(validateEmail('@missingusername.com').includes('valid email'));
  assert.ok(validateEmail('username@.com').includes('valid email'));
  assert.ok(validateEmail('username@domain').includes('valid email'));

  // Empty required email
  assert.ok(validateEmail('').includes('is required'));
});

test('5. Password Validation', () => {
  // Valid password >= 6
  assert.equal(validatePassword('medstock2026'), '');
  assert.equal(validatePassword('123456'), '');

  // Too short
  assert.ok(validatePassword('12345').includes('at least 6 characters'));

  // Empty
  assert.ok(validatePassword('').includes('is required'));
});

test('6. Quantity and Price Validation (Numeric Constraints)', () => {
  // Quantity (Positive integer >= 1)
  assert.equal(validateQuantity(10), '');
  assert.equal(validateQuantity('50'), '');
  assert.ok(validateQuantity(0).includes('at least 1'));
  assert.ok(validateQuantity(-5).includes('at least 1'));
  assert.ok(validateQuantity('abc').includes('must be a number'));
  assert.ok(validateQuantity(10.5).includes('must be a whole number'));

  // Price (Non-negative decimal >= 0)
  assert.equal(validatePrice(0), '');
  assert.equal(validatePrice(150.75), '');
  assert.equal(validatePrice('25.50'), '');
  assert.ok(validatePrice(-10).includes('cannot be negative'));
  assert.ok(validatePrice('xyz').includes('must be a valid number'));
});

test('7. Address Line 1 and Address Line 2 Validation', () => {
  // Address Line 1 (Required, max 150)
  assert.equal(validateAddressLine1('Plot 42, Green Park Avenue'), '');
  assert.ok(validateAddressLine1('').includes('is required'));
  assert.ok(validateAddressLine1('   ').includes('is required'));
  assert.ok(validateAddressLine1('A'.repeat(151)).includes('cannot exceed 150 characters'));

  // Address Line 2 (Optional, max 150)
  assert.equal(validateAddressLine2(''), '');
  assert.equal(validateAddressLine2('Near City Mall, Opposite Metro Gate 2'), '');
  assert.ok(validateAddressLine2('B'.repeat(151)).includes('cannot exceed 150 characters'));
});

test('8. Date and Dropdown Validation', () => {
  // Date validation
  assert.equal(validateDate('2026-05-15'), '');
  assert.ok(validateDate('not-a-date').includes('must be a valid date'));
  assert.ok(validateDate('').includes('is required'));

  // Future restriction (e.g. collection date)
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 2);
  assert.ok(validateDate(tomorrow.toISOString().slice(0, 10), 'Collection date', { notInFuture: true }).includes('cannot be in the future'));

  // Dropdown validation
  assert.equal(validateDropdown('Private', 'Hospital Type'), '');
  assert.ok(validateDropdown('', 'Hospital Type').includes('Please select a Hospital Type'));
});

test('9. Input Sanitizer Helpers (Rejection of Alphabets in Numeric Fields)', () => {
  // Digits only sanitizer
  assert.equal(sanitizeDigits('987abc65xyz43'), '9876543');
  assert.equal(sanitizeDigits('360 001 - PIN'), '360001');

  // Letters only sanitizer
  assert.equal(sanitizeLetters('Dr. John Doe #123'), 'Dr. John Doe ');
});

test('10. Searchable Filtering Algorithm Verification', () => {
  const options = [
    { value: 'Antibiotics', label: 'Antibiotics' },
    { value: 'Analgesics', label: 'Analgesics' },
    { value: 'Antipyretics', label: 'Antipyretics' },
    { value: 'Antihistamines', label: 'Antihistamines' },
    { value: 'Beta Blockers', label: 'Beta Blockers' },
  ];

  function filterOptions(query, opts) {
    const q = query.trim().toLowerCase();
    if (!q) return opts;
    const scored = [];
    for (const opt of opts) {
      const lbl = opt.label.toLowerCase();
      if (lbl === q) scored.push({ opt, score: 3 });
      else if (lbl.startsWith(q)) scored.push({ opt, score: 2 });
      else if (lbl.includes(q)) scored.push({ opt, score: 1 });
    }
    return scored.sort((a, b) => b.score - a.score).map((s) => s.opt);
  }

  // Exact match first
  const exact = filterOptions('antibiotics', options);
  assert.equal(exact[0].label, 'Antibiotics');

  // Starts with match next
  const starts = filterOptions('anti', options);
  assert.equal(starts.length, 3);
  assert.ok(starts.every((s) => s.label.startsWith('Anti')));

  // Partial substring match
  const partial = filterOptions('block', options);
  assert.equal(partial.length, 1);
  assert.equal(partial[0].label, 'Beta Blockers');

  // No match
  const none = filterOptions('nonexistent', options);
  assert.equal(none.length, 0);
});
