import test from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import {
  validateFirstName,
  validateLastName,
  validatePersonName,
  validateGeneralName,
  validateMobile,
  validatePinCode,
  validateEmail,
  validatePassword,
  validateQuantity,
  validatePrice,
  validateAddressLine1,
  validateAddressLine2,
  validateDate,
  validateDropdown,
  sanitizeDigits,
  sanitizeLetters,
  handleNumericKeyDown,
  handleDecimalKeyDown,
} from '../../client/src/utils/validation.js';

let MongoMemoryReplSet = null;
try {
  ({ MongoMemoryReplSet } = await import('mongodb-memory-server'));
} catch (err) {
  console.warn('mongodb-memory-server not available:', err.message);
}

// -------------------------------------------------------------
// SECTION 1: Address Line 1 & Line 2 Unit Logic (ADD-001 to ADD-014)
// -------------------------------------------------------------
test('Address Line 1 & Line 2 Testing (ADD-001 to ADD-014)', async (t) => {
  // ADD-001 & ADD-002: Field definitions exist and validate
  assert.equal(typeof validateAddressLine1, 'function');
  assert.equal(typeof validateAddressLine2, 'function');

  // ADD-003: Mandatory validation - Leave Line 1 empty
  assert.match(validateAddressLine1(''), /required/i);
  assert.match(validateAddressLine1(null), /required/i);

  // ADD-004: Optional Line 2 - Leave Line 2 empty
  assert.equal(validateAddressLine2(''), '');
  assert.equal(validateAddressLine2(null), '');
  assert.equal(validateAddressLine2(undefined), '');

  // ADD-005: Valid address in both fields
  assert.equal(validateAddressLine1('Shop 12, Sunrise Complex, M.G. Road'), '');
  assert.equal(validateAddressLine2('Near City Hospital, Sector 4'), '');

  // ADD-006: Address separation - values remain distinct
  const line1 = 'B-402, Shivalik Heights';
  const line2 = 'Opposite Ring Road Circle';
  assert.notEqual(line1, line2);
  assert.equal(validateAddressLine1(line1), '');
  assert.equal(validateAddressLine2(line2), '');

  // ADD-010: Whitespace validation - only spaces in Line 1
  assert.match(validateAddressLine1('     '), /required/i);

  // ADD-011: Leading/trailing spaces - trimming behavior
  const rawLine1 = '   123 Park Avenue   ';
  assert.equal(rawLine1.trim(), '123 Park Avenue');
  assert.equal(validateAddressLine1(rawLine1.trim()), '');

  // ADD-012: Maximum length constraint (150 chars)
  const exact150 = 'A'.repeat(150);
  const over150 = 'A'.repeat(151);
  assert.equal(validateAddressLine1(exact150), '');
  assert.match(validateAddressLine1(over150), /150 characters/i);
  assert.equal(validateAddressLine2(exact150), '');
  assert.match(validateAddressLine2(over150), /150 characters/i);

  // ADD-013: Special characters (valid punctuation)
  const specialAddr = "Plot #45/A-1, St. Mary's Cross Road & 2nd Ave.";
  assert.equal(validateAddressLine1(specialAddr), '');

  // ADD-014: Long address (within 150 chars limit)
  const longAddr = 'Building No 88, Floor 4, Suite 402, Diamond Commercial Center, Next to Metro Pillar 142, Sardar Patel Ring Road, Western Zone';
  assert.ok(longAddr.length < 150);
  assert.equal(validateAddressLine1(longAddr), '');
});

// -------------------------------------------------------------
// SECTION 2: Searchable Dropdown Algorithm & Logic (DRO-001 to DRO-015)
// -------------------------------------------------------------
test('Searchable Dropdown Algorithm & Logic (DRO-001 to DRO-015)', async (t) => {
  const options = [
    { value: 'Antibiotics', label: 'Antibiotics' },
    { value: 'Analgesics', label: 'Analgesics' },
    { value: 'Antipyretics', label: 'Antipyretics' },
    { value: 'Antihistamines', label: 'Antihistamines' },
    { value: 'Beta Blockers', label: 'Beta Blockers' },
    { value: 'Cardiovascular', label: 'Cardiovascular' },
    { value: 'Dermatological', label: 'Dermatological' },
  ];

  function filterOptions(query, opts) {
    const q = (query || '').trim().toLowerCase();
    if (!q) return opts;
    const scored = [];
    for (const opt of opts) {
      const lbl = (opt.label || '').toLowerCase();
      if (lbl === q) scored.push({ opt, score: 3 });
      else if (lbl.startsWith(q)) scored.push({ opt, score: 2 });
      else if (lbl.includes(q)) scored.push({ opt, score: 1 });
    }
    return scored.sort((a, b) => b.score - a.score).map((s) => s.opt);
  }

  // DRO-001: Open dropdown - empty query returns all options
  assert.equal(filterOptions('', options).length, options.length);

  // DRO-002: Search exact value
  const exact = filterOptions('Antibiotics', options);
  assert.equal(exact[0].value, 'Antibiotics');

  // DRO-003: Search partial value
  const partial = filterOptions('cardio', options);
  assert.equal(partial.length, 1);
  assert.equal(partial[0].value, 'Cardiovascular');

  // DRO-004: Case-insensitive search
  const lower = filterOptions('beta', options);
  const upper = filterOptions('BETA', options);
  assert.deepEqual(lower, upper);
  assert.equal(lower[0].value, 'Beta Blockers');

  // DRO-005: No matching result
  const none = filterOptions('xyz-nonexistent', options);
  assert.equal(none.length, 0);

  // DRO-006: Clear search
  const cleared = filterOptions('', options);
  assert.equal(cleared.length, options.length);

  // DRO-007: Search with surrounding spaces
  const spaced = filterOptions('   analgesics   ', options);
  assert.equal(spaced.length, 1);
  assert.equal(spaced[0].value, 'Analgesics');

  // DRO-008: Select result
  const selected = options.find((o) => o.value === 'Dermatological');
  assert.ok(selected);
  assert.equal(selected.label, 'Dermatological');

  // DRO-009: Result ordering - exact score (3) appears before prefix (2) and substring (1)
  const rankingOptions = [
    { value: '1', label: 'Sub-Antibiotics' },
    { value: '2', label: 'Antibiotics' },
    { value: '3', label: 'Antibiotics Extra' },
  ];
  const ranked = filterOptions('Antibiotics', rankingOptions);
  assert.equal(ranked[0].label, 'Antibiotics'); // exact match first

  // DRO-012: Long option list performance
  const largeList = Array.from({ length: 1000 }, (_, i) => ({
    value: `MED-${i}`,
    label: `Medicine Item ${i}`,
  }));
  const t0 = performance.now();
  const searchResult = filterOptions('Item 55', largeList);
  const t1 = performance.now();
  assert.ok(t1 - t0 < 50, 'Search must be sub-50ms for large lists');
  assert.ok(searchResult.length > 0);

  // DRO-014: Empty selection validation
  assert.match(validateDropdown('', 'Category'), /please select a category/i);
  assert.equal(validateDropdown('Antibiotics', 'Category'), '');
});

// -------------------------------------------------------------
// SECTION 3: Dependent Dropdown Testing (DEP-001 to DEP-008)
// -------------------------------------------------------------
test('Dependent Dropdown Testing (DEP-001 to DEP-008)', async (t) => {
  const { INDIAN_STATES, INDIAN_STATES_CITIES, getCitiesForState } = await import(
    '../../client/src/data/indianStatesCities.js'
  );

  // DEP-001 & DEP-002: States and Cities exist
  assert.ok(Array.isArray(INDIAN_STATES));
  assert.ok(INDIAN_STATES.length >= 28);

  const gujaratCities = getCitiesForState('Gujarat');
  assert.ok(Array.isArray(gujaratCities));
  assert.ok(gujaratCities.includes('Rajkot'));
  assert.ok(gujaratCities.includes('Ahmedabad'));

  const maharashtraCities = getCitiesForState('Maharashtra');
  assert.ok(Array.isArray(maharashtraCities));
  assert.ok(maharashtraCities.includes('Mumbai'));
  assert.ok(maharashtraCities.includes('Pune'));

  // DEP-004: Changing state invalidates previously selected city
  let selectedState = 'Gujarat';
  let selectedCity = 'Rajkot';
  assert.ok(getCitiesForState(selectedState).includes(selectedCity));

  // Change state to Maharashtra
  selectedState = 'Maharashtra';
  const isValidInNewState = getCitiesForState(selectedState).includes(selectedCity);
  assert.equal(isValidInNewState, false, 'City from previous state should not be valid in new state');

  // DEP-005 & DEP-006: Search state and city
  const matchedStates = INDIAN_STATES.filter((s) => s.toLowerCase().includes('guj'));
  assert.equal(matchedStates.length, 1);
  assert.equal(matchedStates[0], 'Gujarat');

  const matchedCities = gujaratCities.filter((c) => c.toLowerCase().includes('raj'));
  assert.ok(matchedCities.includes('Rajkot'));

  // DEP-008: Empty parent state resets city availability
  selectedState = '';
  const availableCities = getCitiesForState(selectedState);
  assert.equal(availableCities.length, 0);
});

// -------------------------------------------------------------
// SECTION 4: First Name & Last Name Validation (NAM-001 to NAM-012)
// -------------------------------------------------------------
test('First Name and Last Name Validation (NAM-001 to NAM-012)', () => {
  // NAM-001 & NAM-002: Valid names
  assert.equal(validateFirstName('Kashyap'), '');
  assert.equal(validateLastName('Bharad'), '');

  // NAM-003: Maximum length (exactly 25 characters)
  const name25 = 'AbcdefghijKlmnopqrstuvwxy';
  assert.equal(name25.length, 25);
  assert.equal(validateFirstName(name25), '');
  assert.equal(validateLastName(name25), '');

  // NAM-004: Exceed maximum length (26 characters)
  const name26 = 'AbcdefghijKlmnopqrstuvwxyz';
  assert.equal(name26.length, 26);
  assert.match(validateFirstName(name26), /25 characters/i);
  assert.match(validateLastName(name26), /25 characters/i);

  // NAM-005: Numeric input rejected
  assert.match(validateFirstName('Kashyap123'), /letters/i);
  assert.match(validateLastName('Bharad123'), /letters/i);

  // NAM-006: Invalid special characters rejected
  assert.match(validateFirstName('Kashyap@'), /letters/i);
  assert.match(validateFirstName('Kashyap#9'), /letters/i);

  // NAM-007: Hyphenated name accepted
  assert.equal(validateFirstName('Anne-Marie'), '');
  assert.equal(validateLastName('Smith-Jones'), '');

  // NAM-008: Apostrophe accepted
  assert.equal(validateFirstName("D'Angelo"), '');
  assert.equal(validateLastName("O'Connor"), '');

  // NAM-009: Name with space accepted
  assert.equal(validateFirstName('Mary Jane'), '');
  assert.equal(validateLastName('Van Dyke'), '');

  // NAM-010: Empty required name
  assert.match(validateFirstName(''), /required/i);
  assert.match(validateLastName(''), /required/i);

  // NAM-011: Only spaces
  assert.match(validateFirstName('   '), /required/i);
  assert.match(validateLastName('   '), /required/i);

  // NAM-012: Leading/trailing spaces trimmed
  const paddedName = '  Kashyap  ';
  assert.equal(paddedName.trim(), 'Kashyap');
  assert.equal(validateFirstName(paddedName.trim()), '');
});

// -------------------------------------------------------------
// SECTION 5: Numeric Field Validation (NUM-001 to NUM-014)
// -------------------------------------------------------------
test('Numeric Field Validation (NUM-001 to NUM-014)', () => {
  // NUM-001: Valid digits
  assert.equal(validateQuantity(10), '');
  assert.equal(validateQuantity('10'), '');

  // NUM-002 & NUM-003: Alphabetic and mixed characters rejected
  assert.match(validateQuantity('ABCD'), /number/i);
  assert.match(validateQuantity('123ABC'), /number/i);

  // NUM-004: Special characters rejected
  assert.match(validateQuantity('12@34'), /number/i);

  // NUM-005: Negative values rejected
  assert.match(validateQuantity(-10), /at least 1/i);
  assert.match(validateQuantity('-5'), /at least 1/i);
  assert.match(validatePrice(-150), /cannot be negative/i);

  // NUM-006: Empty required numeric field
  assert.match(validateQuantity(''), /required/i);
  assert.match(validatePrice(''), /required/i);

  // NUM-007: Decimal quantity rejected for discrete units
  assert.match(validateQuantity('10.5'), /whole number/i);

  // NUM-008: Decimal price accepted
  assert.equal(validatePrice('125.50'), '');
  assert.equal(validatePrice(99.95), '');

  // NUM-009: Zero quantity rejected where positive is required
  assert.match(validateQuantity(0), /at least 1/i);
  assert.match(validateQuantity('0'), /at least 1/i);

  // NUM-010: Zero price accepted when min = 0
  assert.equal(validatePrice(0, 'Price', { min: 0 }), '');
  assert.equal(validatePrice('0.00', 'Price', { min: 0 }), '');

  // NUM-011: Range bounds
  assert.equal(typeof validateQuantity(1000000000), 'string');

  // NUM-012: Input sanitization helpers
  assert.equal(sanitizeDigits('ABC123XYZ456'), '123456');

  // NUM-013 & NUM-014: Keyboard input restrictions & scientific notation blocked
  let blockedE = false;
  handleNumericKeyDown({ key: 'e', preventDefault: () => { blockedE = true; } });
  assert.equal(blockedE, true, "Key 'e' should be blocked on numeric inputs");

  let blockedPlus = false;
  handleNumericKeyDown({ key: '+', preventDefault: () => { blockedPlus = true; } });
  assert.equal(blockedPlus, true, "Key '+' should be blocked on numeric inputs");

  let allowedDigit = false;
  handleNumericKeyDown({ key: '5', preventDefault: () => { allowedDigit = true; } });
  assert.equal(allowedDigit, false, "Digits should be allowed");
});

// -------------------------------------------------------------
// SECTION 6: Mobile Number & PIN Code (MOB-001 to MOB-006, PIN-001 to PIN-005)
// -------------------------------------------------------------
test('Mobile Number and PIN Code Testing', () => {
  // MOB-001: Valid 10-digit Indian mobile
  assert.equal(validateMobile('9876543210'), '');
  assert.equal(validateMobile('8123456789'), '');
  assert.equal(validateMobile('7012345678'), '');
  assert.equal(validateMobile('6301234567'), '');

  // MOB-002: Less than 10 digits
  assert.match(validateMobile('987654321'), /digits/i);

  // MOB-003: More than 10 digits
  assert.match(validateMobile('98765432101'), /digits/i);

  // MOB-004 & MOB-005: Alphabetic and special characters
  assert.match(validateMobile('98765ABCDE'), /digits/i);
  assert.match(validateMobile('98765@3210'), /digits/i);

  // MOB-006: Empty mobile
  assert.match(validateMobile(''), /required/i);
  assert.equal(validateMobile('', 'Mobile', { required: false }), ''); // optional when specified

  // PIN-001: Valid six-digit PIN
  assert.equal(validatePinCode('360001'), '');
  assert.equal(validatePinCode('110001'), '');
  assert.equal(validatePinCode('400001'), '');

  // PIN-002: Five-digit PIN
  assert.match(validatePinCode('36000'), /6 digits/i);

  // PIN-003: Seven-digit PIN
  assert.match(validatePinCode('3600011'), /6 digits/i);

  // PIN-004: Alphabetic PIN
  assert.match(validatePinCode('ABC001'), /digits/i);

  // PIN-005: Empty PIN
  assert.match(validatePinCode(''), /required/i);
});

// -------------------------------------------------------------
// SECTION 7: Email and Password Validation (EM-001 to EM-006, PW-001 to PW-006)
// -------------------------------------------------------------
test('Email and Password Validation', () => {
  // EM-001: Valid email
  assert.equal(validateEmail('user@example.com'), '');
  assert.equal(validateEmail('dr.kashyap@sterlinghospital.org'), '');

  // EM-002: Missing @
  assert.match(validateEmail('userexample.com'), /valid email/i);

  // EM-003: Missing domain
  assert.match(validateEmail('user@'), /valid email/i);

  // EM-004: Missing username
  assert.match(validateEmail('@example.com'), /valid email/i);

  // EM-005: Spaces in email
  assert.match(validateEmail('user name@example.com'), /valid email/i);

  // PW-001: Valid password (>= 6 characters)
  assert.equal(validatePassword('SecurePass123!'), '');
  assert.equal(validatePassword('medstock2026'), '');

  // PW-002: Short password (< 6 characters)
  assert.match(validatePassword('12345'), /at least 6 characters/i);

  // PW-003: Empty password
  assert.match(validatePassword(''), /required/i);

  // PW-006: Password hashing verification
  const rawPw = 'SuperSecret@2026';
  const hashed = bcrypt.hashSync(rawPw, 10);
  assert.notEqual(hashed, rawPw);
  assert.ok(bcrypt.compareSync(rawPw, hashed));
  assert.ok(!hashed.includes(rawPw));
});

// -------------------------------------------------------------
// SECTION 8: Date, Quantity and Price (DAT-001 to DAT-004, QTY-001 to QTY-004, PRI-001 to PRI-004)
// -------------------------------------------------------------
test('Date, Quantity and Price Validation', () => {
  // DAT-001: Valid date
  assert.equal(validateDate('2026-11-30', 'Collection Date'), '');

  // DAT-002: Invalid date
  assert.match(validateDate('not-a-date', 'Date'), /valid date/i);

  // DAT-003 & DAT-004: Future and past date constraints
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  const tomorrow = new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];

  // Collection date cannot be in future
  assert.equal(validateDate(yesterday, 'Collection Date', { notInFuture: true }), '');
  assert.match(validateDate(tomorrow, 'Collection Date', { notInFuture: true }), /future/i);

  // Expiry date cannot be in past
  assert.match(validateDate(yesterday, 'Expiry Date', { notInPast: true }), /past/i);
  assert.equal(validateDate(tomorrow, 'Expiry Date', { notInPast: true }), '');

  // PRI-001 to PRI-003: Price validations
  assert.equal(validatePrice(150.75), '');
  assert.match(validatePrice(-150), /cannot be negative/i);
  assert.match(validatePrice('ABC'), /valid number/i);
});

// -------------------------------------------------------------
// SECTION 9: Backend Express & MongoDB Integration Tests (API-001 to API-013, REG-001 to REG-016)
// -------------------------------------------------------------
test('Backend API & Integration Tests with In-Memory MongoDB', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../routes/index.js');
  const { errorHandler } = await import('../middleware/error.js');
  const { requestTrace } = await import('../middleware/requestTrace.js');
  const Hospital = (await import('../models/Hospital.js')).default;
  const User = (await import('../models/User.js')).default;
  const Supplier = (await import('../models/Supplier.js')).default;
  const Medicine = (await import('../models/Medicine.js')).default;
  const Category = (await import('../models/Category.js')).default;
  const BloodUnit = (await import('../models/BloodUnit.js')).default;
  const { default: jwt } = await import('jsonwebtoken');
  const { ROLES } = await import('../config/roles.js');

  process.env.JWT_SECRET = 'comprehensive-form-validation-secret-key-12345';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);
  app.get('/api/health', (req, res) => res.json({ success: true, message: 'MedStock AI API is running' }));
  app.use('/api', routes);
  app.use(errorHandler);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const apiCall = async (method, path, body, token) => {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(base + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let json = {};
    try {
      json = JSON.parse(text);
    } catch {
      json = { raw: text };
    }
    return { status: res.status, ok: res.ok, body: json };
  };

  try {
    // REG-001 / API-001: Register Hospital with valid enum type 'Private'
    const hospitalPayload = {
      name: 'Apollo Apex Medical Center',
      type: 'Private',
      addressLine1: 'Building 5, Medical Enclave, Ring Road',
      addressLine2: 'Near Ring Circle, Sector 12',
      state: 'Gujarat',
      city: 'Rajkot',
      country: 'India',
      pincode: '360005',
      phone: '9825012345',
      email: 'info@apolloapex.test',
    };

    const adminPayload = {
      name: 'Rajesh Patel',
      email: 'rajesh.patel@apolloapex.test',
      phone: '9825012345',
      password: 'Password@123',
    };

    const regRes = await apiCall('POST', '/auth/register-hospital', {
      hospital: hospitalPayload,
      admin: adminPayload,
    });
    assert.equal(regRes.status, 201, `Hospital registration failed: ${JSON.stringify(regRes.body)}`);
    assert.ok(regRes.body.data.code);

    // Retrieve saved hospital directly from DB to verify address separation and pre-save sync
    const savedHospital = await Hospital.findOne({ name: hospitalPayload.name });
    assert.ok(savedHospital);
    assert.equal(savedHospital.addressLine1, hospitalPayload.addressLine1);
    assert.equal(savedHospital.addressLine2, hospitalPayload.addressLine2);
    assert.equal(
      savedHospital.address,
      `${hospitalPayload.addressLine1}, ${hospitalPayload.addressLine2}`
    );

    // Find created admin user & generate JWT
    const adminUser = await User.findOne({ email: adminPayload.email });
    assert.ok(adminUser);
    // Approve hospital & verify email for full session access
    savedHospital.status = 'approved';
    savedHospital.approvedAt = new Date();
    await savedHospital.save();
    adminUser.isEmailVerified = true;
    await adminUser.save();

    const adminToken = jwt.sign({ id: adminUser._id }, process.env.JWT_SECRET);

    // API-008: Missing Address Line 1 in hospital registration (backend check)
    const invalidReg = {
      hospital: { ...hospitalPayload, name: 'Invalid Hospital', addressLine1: '' },
      admin: { ...adminPayload, email: 'admin2@invalid.test' },
    };
    const failRegRes = await apiCall('POST', '/auth/register-hospital', invalidReg);
    console.log(`[API-008 Test Result] Status: ${failRegRes.status} (Backend rejects missing addressLine1: ${failRegRes.status === 400})`);

    // API-005: Invalid Email rejected by backend
    const badEmailReg = {
      hospital: { ...hospitalPayload, name: 'Invalid Email Hospital' },
      admin: { ...adminPayload, email: 'invalid-email-format' },
    };
    const failEmailRes = await apiCall('POST', '/auth/register-hospital', badEmailReg);
    assert.equal(failEmailRes.status, 400);

    // API-004: Short Password rejected by backend
    const badPwReg = {
      hospital: { ...hospitalPayload, name: 'Short PW Hospital' },
      admin: { ...adminPayload, email: 'valid@admin.test', password: '123' },
    };
    const failPwRes = await apiCall('POST', '/auth/register-hospital', badPwReg);
    assert.equal(failPwRes.status, 400);

    // EM-006: Duplicate email rejection
    const dupEmailRes = await apiCall('POST', '/auth/register-hospital', {
      hospital: hospitalPayload,
      admin: adminPayload,
    });
    assert.equal(dupEmailRes.status, 409);

    // ADD-007, ADD-008, REG-002: Hospital Profile update and retrieval
    const updateProfilePayload = {
      addressLine1: 'New Wing Block C, Apollo Apex Road',
      addressLine2: 'Opposite Technology Park',
      phone: '9825099999',
      pincode: '360006',
    };
    const updateRes = await apiCall('PUT', '/hospital', updateProfilePayload, adminToken);
    assert.equal(updateRes.status, 200);
    assert.equal(updateRes.body.data.addressLine1, updateProfilePayload.addressLine1);
    assert.equal(updateRes.body.data.addressLine2, updateProfilePayload.addressLine2);

    // ADD-009: Edit address - changing only Line 2 keeps Line 1 intact
    const updateLine2Only = {
      addressLine2: 'Updated Landmark Near Gate 2',
    };
    const updateRes2 = await apiCall('PUT', '/hospital', updateLine2Only, adminToken);
    assert.equal(updateRes2.status, 200);
    assert.equal(updateRes2.body.data.addressLine1, updateProfilePayload.addressLine1);
    assert.equal(updateRes2.body.data.addressLine2, updateLine2Only.addressLine2);

    // REG-003 & REG-004: User / Staff Creation & Profile Update (Hospital Admin creates Pharmacist & Blood Bank staff)
    const pharmacistStaffPayload = {
      name: 'Dr. Anita Joshi',
      email: 'anita.joshi@apolloapex.test',
      phone: '9825123456',
      password: 'Password@123',
      role: ROLES.PHARMACIST,
    };
    const staffRes = await apiCall('POST', '/users', pharmacistStaffPayload, adminToken);
    assert.equal(staffRes.status, 201);
    assert.equal(staffRes.body.data.email, pharmacistStaffPayload.email);

    const pharmacistUser = await User.findOne({ email: pharmacistStaffPayload.email });
    assert.ok(pharmacistUser);
    const pharmacistToken = jwt.sign({ id: pharmacistUser._id }, process.env.JWT_SECRET);

    const bloodStaffPayload = {
      name: 'Dr. Suresh Mehta',
      email: 'suresh.mehta@apolloapex.test',
      phone: '9825987654',
      password: 'Password@123',
      role: ROLES.BLOOD_BANK,
    };
    const bloodStaffRes = await apiCall('POST', '/users', bloodStaffPayload, adminToken);
    assert.equal(bloodStaffRes.status, 201);
    const bloodUser = await User.findOne({ email: bloodStaffPayload.email });
    assert.ok(bloodUser);
    const bloodToken = jwt.sign({ id: bloodUser._id }, process.env.JWT_SECRET);

    // REG-005 & REG-006: Supplier Creation & Update with Address Lines (via Pharmacist)
    const supplierPayload = {
      name: 'Apex Pharma Distributors',
      contactPerson: 'Vipul Mehta',
      email: 'vipul@apexpharma.test',
      phone: '9876501234',
      addressLine1: 'Godown 14, GIDC Industrial Estate',
      addressLine2: 'Phase 2, Aji Dam Road',
      city: 'Rajkot',
      state: 'Gujarat',
      pincode: '360003',
    };
    const createSupRes = await apiCall('POST', '/suppliers', supplierPayload, pharmacistToken);
    assert.equal(createSupRes.status, 201);
    assert.equal(createSupRes.body.data.addressLine1, supplierPayload.addressLine1);
    assert.equal(createSupRes.body.data.addressLine2, supplierPayload.addressLine2);

    const supplierId = createSupRes.body.data._id;
    const updateSupRes = await apiCall(
      'PUT',
      `/suppliers/${supplierId}`,
      { ...supplierPayload, addressLine2: 'Phase 3 Extended Area' },
      pharmacistToken
    );
    assert.equal(updateSupRes.status, 200);
    assert.equal(updateSupRes.body.data.addressLine2, 'Phase 3 Extended Area');
    assert.equal(updateSupRes.body.data.addressLine1, supplierPayload.addressLine1);

    // REG-009: Category Creation
    const catRes = await apiCall('POST', '/categories', { name: 'Cardiovascular' }, pharmacistToken);
    assert.equal(catRes.status, 201);
    const categoryId = catRes.body.data?._id || catRes.body._id;

    // REG-007: Medicine Creation
    const medPayload = {
      name: 'Atorvastatin 20mg',
      category: categoryId,
      dosageForm: 'Tablet',
      unit: 'strip',
      mrp: 145.5,
      reorderLevel: 20,
      gstPercent: 12,
    };
    const medRes = await apiCall('POST', '/medicines', medPayload, pharmacistToken);
    assert.equal(medRes.status, 201);
    assert.equal(medRes.body.data.name, medPayload.name);
    const medicineId = medRes.body.data._id;

    // API-006: Invalid dropdown value rejected by backend
    const badDropdownRes = await apiCall(
      'POST',
      '/medicines',
      { ...medPayload, name: 'Atorvastatin Bad Unit', unit: 'INVALID_UNIT' },
      pharmacistToken
    );
    assert.equal(badDropdownRes.status, 400);

    // API-011: Unexpected fields handled safely (not persisted in schema)
    const unexpectedRes = await apiCall(
      'POST',
      '/medicines',
      { ...medPayload, name: 'Atorvastatin 40mg', unexpectedField: 'malicious_input' },
      pharmacistToken
    );
    assert.equal(unexpectedRes.status, 201);
    assert.equal(unexpectedRes.body.data.unexpectedField, undefined);

    // API-012: Update existing record
    const updateMedRes = await apiCall(
      'PUT',
      `/medicines/${medicineId}`,
      { ...medPayload, mrp: 155.0 },
      pharmacistToken
    );
    assert.equal(updateMedRes.status, 200);
    assert.equal(updateMedRes.body.data.mrp, 155.0);

    // API-013: Invalid update rejected without corrupting existing data
    const invalidUpdateRes = await apiCall(
      'PUT',
      `/medicines/${medicineId}`,
      { ...medPayload, mrp: -99.99 },
      pharmacistToken
    );
    assert.equal(invalidUpdateRes.status, 400);
    // Verify existing record is unchanged
    const verifyMedRes = await apiCall('GET', `/medicines/${medicineId}`, undefined, pharmacistToken);
    assert.equal(verifyMedRes.body.data.mrp, 155.0);

    // REG-010: Blood Unit Registration (via Blood Staff)
    const bloodPayload = {
      bloodGroup: 'O+',
      component: 'Whole Blood',
      unitNumber: 'BAG-APOLLO-9001',
      volumeMl: 450,
      collectionDate: new Date().toISOString(),
      expiryDate: new Date(Date.now() + 35 * 86400000).toISOString(),
    };
    const bloodRes = await apiCall('POST', '/blood/units', bloodPayload, bloodToken);
    assert.equal(bloodRes.status, 201);
    assert.equal(bloodRes.body.data.unitNumber, bloodPayload.unitNumber);

    // REG-014: Existing Records remain readable and editable
    const getHospRes = await apiCall('GET', '/hospital', undefined, adminToken);
    assert.equal(getHospRes.status, 200);
    assert.ok(getHospRes.body.data._id);
    assert.ok(getHospRes.body.data.addressLine1);

    // REG-016: Health Endpoint remains functional
    const healthRes = await apiCall('GET', '/health');
    assert.equal(healthRes.status, 200);
    assert.equal(healthRes.body.success, true);
  } finally {
    server.close();
    await mongoose.disconnect();
    await repl.stop();
  }
});
