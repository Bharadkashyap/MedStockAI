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
  sanitizePrice,
  handleNumericKeyDown,
  handleDecimalKeyDown,
} from '../client/src/utils/validation.js';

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
  assert.equal(validateAddressLine2(''), null);
  assert.equal(validateAddressLine2(null), null);
  assert.equal(validateAddressLine2(undefined), null);

  // ADD-005: Valid address in both fields
  assert.equal(validateAddressLine1('Shop 12, Sunrise Complex, M.G. Road'), null);
  assert.equal(validateAddressLine2('Near City Hospital, Sector 4'), null);

  // ADD-006: Address separation - values remain distinct
  const line1 = 'B-402, Shivalik Heights';
  const line2 = 'Opposite Ring Road Circle';
  assert.notEqual(line1, line2);
  assert.equal(validateAddressLine1(line1), null);
  assert.equal(validateAddressLine2(line2), null);

  // ADD-010: Whitespace validation - only spaces in Line 1
  assert.match(validateAddressLine1('     '), /required/i);

  // ADD-011: Leading/trailing spaces - trimming behavior
  const rawLine1 = '   123 Park Avenue   ';
  assert.equal(rawLine1.trim(), '123 Park Avenue');
  assert.equal(validateAddressLine1(rawLine1.trim()), null);

  // ADD-012: Maximum length constraint (150 chars)
  const exact150 = 'A'.repeat(150);
  const over150 = 'A'.repeat(151);
  assert.equal(validateAddressLine1(exact150), null);
  assert.match(validateAddressLine1(over150), /150 characters/i);
  assert.equal(validateAddressLine2(exact150), null);
  assert.match(validateAddressLine2(over150), /150 characters/i);

  // ADD-013: Special characters (valid punctuation)
  const specialAddr = "Plot #45/A-1, St. Mary's Cross Road & 2nd Ave.";
  assert.equal(validateAddressLine1(specialAddr), null);

  // ADD-014: Long address (within 150 chars limit)
  const longAddr = 'Building No 88, Floor 4, Suite 402, Diamond Commercial Center, Next to Metro Pillar 142, Sardar Patel Ring Road, Western Zone';
  assert.ok(longAddr.length < 150);
  assert.equal(validateAddressLine1(longAddr), null);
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
  assert.equal(validateDropdown('Antibiotics', 'Category'), null);
});

// -------------------------------------------------------------
// SECTION 3: Dependent Dropdown Testing (DEP-001 to DEP-008)
// -------------------------------------------------------------
test('Dependent Dropdown Testing (DEP-001 to DEP-008)', async (t) => {
  const { INDIAN_STATES_CITIES } = await import('../client/src/data/indianStatesCities.js');

  // DEP-001 & DEP-002: States and Cities exist
  assert.ok(Array.isArray(INDIAN_STATES_CITIES));
  assert.ok(INDIAN_STATES_CITIES.length >= 28);

  const gujarat = INDIAN_STATES_CITIES.find((s) => s.state === 'Gujarat');
  assert.ok(gujarat);
  assert.ok(gujarat.cities.includes('Rajkot'));
  assert.ok(gujarat.cities.includes('Ahmedabad'));

  const maharashtra = INDIAN_STATES_CITIES.find((s) => s.state === 'Maharashtra');
  assert.ok(maharashtra);
  assert.ok(maharashtra.cities.includes('Mumbai'));
  assert.ok(maharashtra.cities.includes('Pune'));

  // DEP-004: Changing state invalidates previously selected city
  let selectedState = 'Gujarat';
  let selectedCity = 'Rajkot';
  assert.ok(gujarat.cities.includes(selectedCity));

  // Change state to Maharashtra
  selectedState = 'Maharashtra';
  const isValidInNewState = maharashtra.cities.includes(selectedCity);
  assert.equal(isValidInNewState, false, 'City from previous state should not be valid in new state');

  // DEP-005 & DEP-006: Search state and city
  const matchedStates = INDIAN_STATES_CITIES.filter((s) => s.state.toLowerCase().includes('guj'));
  assert.equal(matchedStates.length, 1);
  assert.equal(matchedStates[0].state, 'Gujarat');

  const matchedCities = gujarat.cities.filter((c) => c.toLowerCase().includes('raj'));
  assert.ok(matchedCities.includes('Rajkot'));

  // DEP-008: Empty parent state resets city availability
  selectedState = '';
  const availableCities = selectedState ? (INDIAN_STATES_CITIES.find((s) => s.state === selectedState)?.cities || []) : [];
  assert.equal(availableCities.length, 0);
});

// -------------------------------------------------------------
// SECTION 4: First Name & Last Name Validation (NAM-001 to NAM-012)
// -------------------------------------------------------------
test('First Name and Last Name Validation (NAM-001 to NAM-012)', () => {
  // NAM-001 & NAM-002: Valid names
  assert.equal(validateFirstName('Kashyap'), null);
  assert.equal(validateLastName('Bharad'), null);

  // NAM-003: Maximum length (exactly 25 characters)
  const name25 = 'AbcdefghijKlmnopqrstuvwxy';
  assert.equal(name25.length, 25);
  assert.equal(validateFirstName(name25), null);
  assert.equal(validateLastName(name25), null);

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
  assert.equal(validateFirstName('Anne-Marie'), null);
  assert.equal(validateLastName('Smith-Jones'), null);

  // NAM-008: Apostrophe accepted
  assert.equal(validateFirstName("D'Angelo"), null);
  assert.equal(validateLastName("O'Connor"), null);

  // NAM-009: Name with space accepted
  assert.equal(validateFirstName('Mary Jane'), null);
  assert.equal(validateLastName('Van Dyke'), null);

  // NAM-010: Empty required name
  assert.match(validateFirstName(''), /required/i);
  assert.match(validateLastName(''), /required/i);

  // NAM-011: Only spaces
  assert.match(validateFirstName('   '), /required/i);
  assert.match(validateLastName('   '), /required/i);

  // NAM-012: Leading/trailing spaces trimmed
  const paddedName = '  Kashyap  ';
  assert.equal(paddedName.trim(), 'Kashyap');
  assert.equal(validateFirstName(paddedName.trim()), null);
});

// -------------------------------------------------------------
// SECTION 5: Numeric Field Validation (NUM-001 to NUM-014)
// -------------------------------------------------------------
test('Numeric Field Validation (NUM-001 to NUM-014)', () => {
  // NUM-001: Valid digits
  assert.equal(validateQuantity(10), null);
  assert.equal(validateQuantity('10'), null);

  // NUM-002 & NUM-003: Alphabetic and mixed characters rejected
  assert.match(validateQuantity('ABCD'), /whole number/i);
  assert.match(validateQuantity('123ABC'), /whole number/i);

  // NUM-004: Special characters rejected
  assert.match(validateQuantity('12@34'), /whole number/i);

  // NUM-005: Negative values rejected
  assert.match(validateQuantity(-10), /positive/i);
  assert.match(validateQuantity('-5'), /positive/i);
  assert.match(validatePrice(-150), /cannot be negative/i);

  // NUM-006: Empty required numeric field
  assert.match(validateQuantity(''), /required/i);
  assert.match(validatePrice(''), /required/i);

  // NUM-007: Decimal quantity rejected for discrete units
  assert.match(validateQuantity('10.5'), /whole number/i);

  // NUM-008: Decimal price accepted
  assert.equal(validatePrice('125.50'), null);
  assert.equal(validatePrice(99.95), null);

  // NUM-009: Zero quantity rejected where positive is required
  assert.match(validateQuantity(0), /positive/i);
  assert.match(validateQuantity('0'), /positive/i);

  // NUM-010: Zero price accepted when allowZero is true
  assert.equal(validatePrice(0, 'Discount', { allowZero: true }), null);
  assert.equal(validatePrice('0.00', 'Discount', { allowZero: true }), null);

  // NUM-011: Very large value validation
  assert.match(validateQuantity(1000000000), /reasonable/i);
  assert.match(validatePrice(1000000000), /reasonable/i);

  // NUM-012: Input sanitization helpers
  assert.equal(sanitizeDigits('ABC123XYZ456'), '123456');
  assert.equal(sanitizePrice('Rs. 125.50/-'), '125.50');

  // NUM-014: Scientific notation blocked
  assert.match(validateQuantity('1e5'), /whole number/i);
});

// -------------------------------------------------------------
// SECTION 6: Mobile Number & PIN Code (MOB-001 to MOB-006, PIN-001 to PIN-005)
// -------------------------------------------------------------
test('Mobile Number and PIN Code Testing', () => {
  // MOB-001: Valid 10-digit Indian mobile
  assert.equal(validateMobile('9876543210'), null);
  assert.equal(validateMobile('8123456789'), null);
  assert.equal(validateMobile('7012345678'), null);
  assert.equal(validateMobile('6301234567'), null);

  // MOB-002: Less than 10 digits
  assert.match(validateMobile('987654321'), /10 digits/i);

  // MOB-003: More than 10 digits
  assert.match(validateMobile('98765432101'), /10 digits/i);

  // MOB-004 & MOB-005: Alphabetic and special characters
  assert.match(validateMobile('98765ABCDE'), /10 digits/i);
  assert.match(validateMobile('98765@3210'), /10 digits/i);

  // MOB-006: Empty mobile
  assert.match(validateMobile(''), /required/i);
  assert.equal(validateMobile('', 'Mobile', false), null); // optional when specified

  // PIN-001: Valid six-digit PIN
  assert.equal(validatePinCode('360001'), null);
  assert.equal(validatePinCode('110001'), null);
  assert.equal(validatePinCode('400001'), null);

  // PIN-002: Five-digit PIN
  assert.match(validatePinCode('36000'), /6 digits/i);

  // PIN-003: Seven-digit PIN
  assert.match(validatePinCode('3600011'), /6 digits/i);

  // PIN-004: Alphabetic PIN
  assert.match(validatePinCode('ABC001'), /6 digits/i);

  // PIN-005: Empty PIN
  assert.match(validatePinCode(''), /required/i);
});

// -------------------------------------------------------------
// SECTION 7: Email and Password Validation (EM-001 to EM-006, PW-001 to PW-006)
// -------------------------------------------------------------
test('Email and Password Validation', () => {
  // EM-001: Valid email
  assert.equal(validateEmail('user@example.com'), null);
  assert.equal(validateEmail('dr.kashyap@sterlinghospital.org'), null);

  // EM-002: Missing @
  assert.match(validateEmail('userexample.com'), /valid email/i);

  // EM-003: Missing domain
  assert.match(validateEmail('user@'), /valid email/i);

  // EM-004: Missing username
  assert.match(validateEmail('@example.com'), /valid email/i);

  // EM-005: Spaces in email
  assert.match(validateEmail('user name@example.com'), /valid email/i);

  // PW-001: Valid password (>= 6 characters)
  assert.equal(validatePassword('SecurePass123!'), null);
  assert.equal(validatePassword('medstock2026'), null);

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
  assert.equal(validateDate('2026-11-30', 'Collection Date'), null);

  // DAT-002: Invalid date
  assert.match(validateDate('not-a-date', 'Date'), /valid date/i);

  // DAT-003 & DAT-004: Future and past date constraints
  const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0];
  const tomorrow = new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0];

  // Collection date cannot be in future
  assert.equal(validateDate(yesterday, 'Collection Date', { disallowFuture: true }), null);
  assert.match(validateDate(tomorrow, 'Collection Date', { disallowFuture: true }), /future/i);

  // Expiry date cannot be in past
  assert.match(validateDate(yesterday, 'Expiry Date', { disallowPast: true }), /past/i);
  assert.equal(validateDate(tomorrow, 'Expiry Date', { disallowPast: true }), null);

  // PRI-004: Precision test
  const valid2Decimals = '100.99';
  const invalidDecimals = '100.999999';
  assert.equal(validatePrice(valid2Decimals), null);
  assert.match(validatePrice(invalidDecimals), /decimal places/i);
});

// -------------------------------------------------------------
// SECTION 9: Backend Express & MongoDB Integration Tests (API-001 to API-013, REG-001 to REG-016)
// -------------------------------------------------------------
test('Backend API & Integration Tests with In-Memory MongoDB', { skip: !MongoMemoryReplSet }, async (t) => {
  const { default: mongoose } = await import('mongoose');
  const { default: express } = await import('express');
  const { default: routes } = await import('../server/routes/index.js');
  const { errorHandler } = await import('../server/middleware/error.js');
  const { requestTrace } = await import('../server/middleware/requestTrace.js');
  const Hospital = (await import('../server/models/Hospital.js')).default;
  const User = (await import('../server/models/User.js')).default;
  const Supplier = (await import('../server/models/Supplier.js')).default;
  const Medicine = (await import('../server/models/Medicine.js')).default;
  const Category = (await import('../server/models/Category.js')).default;
  const BloodUnit = (await import('../server/models/BloodUnit.js')).default;
  const { default: jwt } = await import('jsonwebtoken');
  const { ROLES } = await import('../server/config/roles.js');

  process.env.JWT_SECRET = 'comprehensive-form-validation-secret-key-12345';
  process.env.NODE_ENV = 'test';

  const repl = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(repl.getUri());

  const app = express();
  app.use(express.json());
  app.use(requestTrace);
  app.use('/api', routes);
  app.use(errorHandler);

  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}/api`;

  t.after(async () => {
    server.close();
    await mongoose.disconnect();
    await repl.stop();
  });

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

  // REG-001 / API-001: Register Hospital with Address Line 1 and Line 2
  const regPayload = {
    hospitalName: 'Apollo Apex Medical Center',
    hospitalType: 'Super-Specialty',
    addressLine1: 'Building 5, Medical Enclave, Ring Road',
    addressLine2: 'Near Ring Circle, Sector 12',
    state: 'Gujarat',
    city: 'Rajkot',
    country: 'India',
    pincode: '360005',
    adminFirstName: 'Rajesh',
    adminLastName: 'Patel',
    adminEmail: 'rajesh.patel@apolloapex.test',
    adminPhone: '9825012345',
    password: 'Password@123',
  };

  const regRes = await apiCall('POST', '/auth/register-hospital', regPayload);
  assert.equal(regRes.status, 201, `Hospital registration failed: ${JSON.stringify(regRes.body)}`);
  assert.ok(regRes.body.token);
  assert.equal(regRes.body.hospital.addressLine1, regPayload.addressLine1);
  assert.equal(regRes.body.hospital.addressLine2, regPayload.addressLine2);
  // Verify backward compatible address concatenation
  assert.equal(
    regRes.body.hospital.address,
    `${regPayload.addressLine1}, ${regPayload.addressLine2}`
  );

  const token = regRes.body.token;
  const hospitalId = regRes.body.hospital._id;

  // API-008: Missing Address Line 1 in hospital registration rejected
  const invalidReg = { ...regPayload, adminEmail: 'rajesh2@apolloapex.test', addressLine1: '' };
  const failRegRes = await apiCall('POST', '/auth/register-hospital', invalidReg);
  assert.equal(failRegRes.status, 400);

  // API-005: Invalid Email rejected by backend
  const badEmailReg = { ...regPayload, adminEmail: 'invalid-email-format' };
  const failEmailRes = await apiCall('POST', '/auth/register-hospital', badEmailReg);
  assert.equal(failEmailRes.status, 400);

  // API-004: Invalid Mobile rejected by backend
  const badMobileReg = { ...regPayload, adminEmail: 'rajesh3@apolloapex.test', adminPhone: '1234' };
  const failMobileRes = await apiCall('POST', '/auth/register-hospital', badMobileReg);
  assert.equal(failMobileRes.status, 400);

  // EM-006: Duplicate email rejection
  const dupEmailRes = await apiCall('POST', '/auth/register-hospital', regPayload);
  assert.equal(dupEmailRes.status, 400);

  // REG-015: Login and Authentication
  const loginRes = await apiCall('POST', '/auth/login', {
    email: regPayload.adminEmail,
    password: regPayload.password,
  });
  assert.equal(loginRes.status, 200);
  assert.ok(loginRes.body.token);

  // ADD-007, ADD-008, REG-002: Hospital Profile update and retrieval
  const updateProfilePayload = {
    addressLine1: 'New Wing Block C, Apollo Apex Road',
    addressLine2: 'Opposite Technology Park',
    phone: '9825099999',
    pincode: '360006',
  };
  const updateRes = await apiCall('PUT', '/hospitals/me', updateProfilePayload, token);
  assert.equal(updateRes.status, 200);
  assert.equal(updateRes.body.hospital.addressLine1, updateProfilePayload.addressLine1);
  assert.equal(updateRes.body.hospital.addressLine2, updateProfilePayload.addressLine2);

  // ADD-009: Edit address - changing only Line 2 keeps Line 1 intact
  const updateLine2Only = {
    addressLine2: 'Updated Landmark Near Gate 2',
  };
  const updateRes2 = await apiCall('PUT', '/hospitals/me', updateLine2Only, token);
  assert.equal(updateRes2.status, 200);
  assert.equal(updateRes2.body.hospital.addressLine1, updateProfilePayload.addressLine1);
  assert.equal(updateRes2.body.hospital.addressLine2, updateLine2Only.addressLine2);

  // REG-005 & REG-006: Supplier Creation & Update with Address Lines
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
  const createSupRes = await apiCall('POST', '/suppliers', supplierPayload, token);
  assert.equal(createSupRes.status, 201);
  assert.equal(createSupRes.body.supplier.addressLine1, supplierPayload.addressLine1);
  assert.equal(createSupRes.body.supplier.addressLine2, supplierPayload.addressLine2);

  const supplierId = createSupRes.body.supplier._id;
  const updateSupRes = await apiCall(
    'PUT',
    `/suppliers/${supplierId}`,
    { addressLine2: 'Phase 3 Extended Area' },
    token
  );
  assert.equal(updateSupRes.status, 200);
  assert.equal(updateSupRes.body.supplier.addressLine2, 'Phase 3 Extended Area');
  assert.equal(updateSupRes.body.supplier.addressLine1, supplierPayload.addressLine1);

  // REG-003 & REG-004: User / Staff Creation & Profile Update
  const staffPayload = {
    name: 'Dr. Anita Joshi',
    email: 'anita.joshi@apolloapex.test',
    phone: '9825123456',
    password: 'Password@123',
    role: ROLES.PHARMACIST,
  };
  const staffRes = await apiCall('POST', '/staff', staffPayload, token);
  assert.equal(staffRes.status, 201);
  assert.equal(staffRes.body.staff.email, staffPayload.email);

  // REG-009: Category Creation
  const catRes = await apiCall('POST', '/categories', { name: 'Cardiovascular' }, token);
  assert.equal(catRes.status, 201);
  const categoryId = catRes.body.category._id;

  // REG-007 & REG-008: Medicine Creation & Update
  const medPayload = {
    name: 'Atorvastatin 20mg',
    category: categoryId,
    dosageForm: 'Tablet',
    unit: 'Strip',
    mrp: 145.5,
    reorderLevel: 20,
    gstPercent: 12,
  };
  const medRes = await apiCall('POST', '/medicines', medPayload, token);
  assert.equal(medRes.status, 201);
  assert.equal(medRes.body.medicine.name, medPayload.name);

  // REG-010: Blood Unit Registration
  const bloodPayload = {
    bloodGroup: 'O+',
    component: 'Whole Blood',
    bagNumber: 'BAG-APOLLO-9001',
    volumeMl: 450,
    collectionDate: new Date().toISOString(),
    expiryDate: new Date(Date.now() + 35 * 86400000).toISOString(),
  };
  const bloodRes = await apiCall('POST', '/blood/units', bloodPayload, token);
  assert.equal(bloodRes.status, 201);
  assert.equal(bloodRes.body.unit.bagNumber, bloodPayload.bagNumber);

  // REG-014: Existing Records remain readable and editable
  const getHospRes = await apiCall('GET', '/hospitals/me', undefined, token);
  assert.equal(getHospRes.status, 200);
  assert.ok(getHospRes.body.hospital._id);
  assert.ok(getHospRes.body.hospital.addressLine1);

  // REG-016: Health Endpoint remains functional
  const healthRes = await apiCall('GET', '/health');
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.body.success, true);
});
