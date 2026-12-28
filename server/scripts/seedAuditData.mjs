import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const STERLING_HOSPITAL_ID = new mongoose.Types.ObjectId('6ae450acc645121cc4977220');
const SAI_HOSPITAL_ID = new mongoose.Types.ObjectId('6ae450a9c645121cc49771f2');
const CITYCARE_HOSPITAL_ID = new mongoose.Types.ObjectId('6ae450aac645121cc4977200');
const LIFELINE_HOSPITAL_ID = new mongoose.Types.ObjectId('6ae450abc645121cc497720c');

const STERLING_ADMIN_ID = new mongoose.Types.ObjectId('6ae450acc645121cc4977226');
const STERLING_PHARMACIST_ID = new mongoose.Types.ObjectId('6ae450acc645121cc4977228');
const STERLING_BLOOD_ID = new mongoose.Types.ObjectId('6ae450acc645121cc497722a');

const CATEGORY_ANTIBIOTIC_ID = new mongoose.Types.ObjectId('6ae450c0c645121cc497cddc');
const CATEGORY_EMERGENCY_ID = new mongoose.Types.ObjectId('6ae450c1c645121cc497cdeb');

const SUPPLIER_STERLING_ID = new mongoose.Types.ObjectId('6ae450c1c645121cc497ce00');
const SUPPLIER_SAURASHTRA_ID = new mongoose.Types.ObjectId('6ae450c2c645121cc497ce03');
const SUPPLIER_APEX_ID = new mongoose.Types.ObjectId('6ae450c2c645121cc497ce06');

async function seed() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;

  console.log(`Connected to: ${mongoose.connection.host}/${mongoose.connection.name}`);
  console.log(`Target: Sterling Hospital (${STERLING_HOSPITAL_ID})`);

  let createdCount = 0;
  let reusedCount = 0;
  let skippedCount = 0;
  const auditReport = [];

  // Base date: 2026-11-03
  const now = new Date('2026-11-03T11:44:06.000Z');

  // 1. Medicines (3 planned)
  const targetMedicines = [
    {
      _id: new mongoose.Types.ObjectId('6ae99001c645121cc497d001'),
      name: 'Amoxicillin 500mg Capsules',
      genericName: 'Amoxicillin',
      category: CATEGORY_ANTIBIOTIC_ID,
      dosageForm: 'Capsule',
      strength: '500 mg',
      unit: 'strip',
      mrp: 120,
      reorderLevel: 50,
      barcode: 'AUDIT-BC-001',
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
      manufacturer: 'Sterling Health Ltd',
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99001c645121cc497d002'),
      name: 'Azithromycin Oral Suspension',
      genericName: 'Azithromycin',
      category: CATEGORY_ANTIBIOTIC_ID,
      dosageForm: 'Syrup',
      strength: '200 mg/5ml',
      unit: 'bottle',
      mrp: 95,
      reorderLevel: 30,
      barcode: 'AUDIT-BC-002',
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
      manufacturer: 'Apex Pharma',
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99001c645121cc497d003'),
      name: 'Remdesivir 100mg Injection',
      genericName: 'Remdesivir',
      category: CATEGORY_EMERGENCY_ID,
      dosageForm: 'Injection',
      strength: '100 mg',
      unit: 'vial',
      mrp: 1800,
      reorderLevel: 10,
      barcode: 'AUDIT-BC-003',
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
      manufacturer: 'LifeCare Critical Supplies',
    },
  ];

  for (const m of targetMedicines) {
    const existing = await db.collection('medicines').findOne({
      $or: [{ _id: m._id }, { hospital: STERLING_HOSPITAL_ID, barcode: m.barcode }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'medicines', action: 'REUSED', identifier: m.name });
    } else {
      await db.collection('medicines').insertOne(m);
      createdCount++;
      auditReport.push({ collection: 'medicines', action: 'CREATED', identifier: m.name });
    }
  }

  // 2. Batches (8 planned covering expiry horizons)
  const targetBatches = [
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d011'),
      medicine: targetMedicines[0]._id,
      batchNumber: 'AUDIT-EXP-01',
      expiryDate: new Date('2026-10-29T00:00:00.000Z'), // Expired 5 days ago
      purchasePrice: 70,
      mrp: 120,
      initialQuantity: 50,
      quantity: 15,
      reservedQuantity: 0,
      supplier: SUPPLIER_STERLING_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d012'),
      medicine: targetMedicines[0]._id,
      batchNumber: 'AUDIT-TOD-02',
      expiryDate: new Date('2026-11-03T18:29:59.000Z'), // Expiring Today
      purchasePrice: 70,
      mrp: 120,
      initialQuantity: 50,
      quantity: 20,
      reservedQuantity: 0,
      supplier: SUPPLIER_STERLING_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d013'),
      medicine: targetMedicines[0]._id,
      batchNumber: 'AUDIT-TOM-03',
      expiryDate: new Date('2026-11-04T18:29:59.000Z'), // Expiring Tomorrow
      purchasePrice: 70,
      mrp: 120,
      initialQuantity: 50,
      quantity: 25,
      reservedQuantity: 0,
      supplier: SUPPLIER_STERLING_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d014'),
      medicine: targetMedicines[1]._id,
      batchNumber: 'AUDIT-3D-04',
      expiryDate: new Date('2026-11-06T18:29:59.000Z'), // Expiring in 3 Days
      purchasePrice: 55,
      mrp: 95,
      initialQuantity: 40,
      quantity: 12,
      reservedQuantity: 0,
      supplier: SUPPLIER_APEX_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d015'),
      medicine: targetMedicines[1]._id,
      batchNumber: 'AUDIT-7D-05',
      expiryDate: new Date('2026-11-10T18:29:59.000Z'), // Expiring in 7 Days
      purchasePrice: 55,
      mrp: 95,
      initialQuantity: 40,
      quantity: 18,
      reservedQuantity: 0,
      supplier: SUPPLIER_APEX_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d016'),
      medicine: targetMedicines[2]._id,
      batchNumber: 'AUDIT-30D-06',
      expiryDate: new Date('2026-11-23T18:29:59.000Z'), // Expiring in 20 days (<= 30 days)
      purchasePrice: 1100,
      mrp: 1800,
      initialQuantity: 20,
      quantity: 8,
      reservedQuantity: 0,
      supplier: SUPPLIER_SAURASHTRA_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d017'),
      medicine: targetMedicines[2]._id,
      batchNumber: 'AUDIT-LNG-07',
      expiryDate: new Date('2027-11-01T00:00:00.000Z'), // Long validity (1 year)
      purchasePrice: 1100,
      mrp: 1800,
      initialQuantity: 100,
      quantity: 85,
      reservedQuantity: 0,
      supplier: SUPPLIER_SAURASHTRA_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99002c645121cc497d018'),
      medicine: targetMedicines[0]._id,
      batchNumber: 'AUDIT-CRT-08',
      expiryDate: new Date('2027-08-15T00:00:00.000Z'), // Critical stock batch
      purchasePrice: 70,
      mrp: 120,
      initialQuantity: 10,
      quantity: 4,
      reservedQuantity: 0,
      supplier: SUPPLIER_STERLING_ID,
      hospital: STERLING_HOSPITAL_ID,
      isAuditDemo: true,
    },
  ];

  for (const b of targetBatches) {
    const existing = await db.collection('batches').findOne({
      $or: [{ _id: b._id }, { hospital: STERLING_HOSPITAL_ID, batchNumber: b.batchNumber }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'batches', action: 'REUSED', identifier: b.batchNumber });
    } else {
      await db.collection('batches').insertOne(b);
      createdCount++;
      auditReport.push({ collection: 'batches', action: 'CREATED', identifier: b.batchNumber });
    }
  }

  // 3. Purchase Orders (3 planned)
  const targetPOs = [
    {
      _id: new mongoose.Types.ObjectId('6ae99003c645121cc497d021'),
      poNumber: 'PO-AUDIT-2026-001',
      supplier: SUPPLIER_SAURASHTRA_ID,
      hospital: STERLING_HOSPITAL_ID,
      status: 'ordered',
      totalAmount: 7000,
      items: [
        {
          medicine: targetMedicines[0]._id,
          quantity: 100,
          unitPrice: 70,
          receivedQuantity: 0,
        },
      ],
      createdBy: STERLING_ADMIN_ID,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99003c645121cc497d022'),
      poNumber: 'PO-AUDIT-2026-002',
      supplier: SUPPLIER_STERLING_ID,
      hospital: STERLING_HOSPITAL_ID,
      status: 'received',
      totalAmount: 11000,
      items: [
        {
          medicine: targetMedicines[2]._id,
          quantity: 10,
          unitPrice: 1100,
          receivedQuantity: 10,
          batchNumber: 'AUDIT-LNG-07',
          expiryDate: new Date('2027-11-01T00:00:00.000Z'),
        },
      ],
      createdBy: STERLING_ADMIN_ID,
      receivedBy: STERLING_PHARMACIST_ID,
      receivedAt: now,
      isAuditDemo: true,
      createdAt: new Date('2026-10-25T00:00:00.000Z'),
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99003c645121cc497d023'),
      poNumber: 'PO-AUDIT-2026-003',
      supplier: SUPPLIER_APEX_ID,
      hospital: STERLING_HOSPITAL_ID,
      status: 'cancelled',
      totalAmount: 2200,
      items: [
        {
          medicine: targetMedicines[1]._id,
          quantity: 40,
          unitPrice: 55,
          receivedQuantity: 0,
        },
      ],
      createdBy: STERLING_ADMIN_ID,
      isAuditDemo: true,
      createdAt: new Date('2026-10-28T00:00:00.000Z'),
    },
  ];

  for (const po of targetPOs) {
    const existing = await db.collection('purchaseorders').findOne({
      $or: [{ _id: po._id }, { hospital: STERLING_HOSPITAL_ID, poNumber: po.poNumber }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'purchaseorders', action: 'REUSED', identifier: po.poNumber });
    } else {
      await db.collection('purchaseorders').insertOne(po);
      createdCount++;
      auditReport.push({ collection: 'purchaseorders', action: 'CREATED', identifier: po.poNumber });
    }
  }

  // 4. Sales (3 planned)
  const targetSales = [
    {
      _id: new mongoose.Types.ObjectId('6ae99004c645121cc497d031'),
      invoiceNumber: 'INV-AUDIT-001',
      customerName: 'Ramesh Patel (Audit Walk-in)',
      customerPhone: '9876543210',
      hospital: STERLING_HOSPITAL_ID,
      soldBy: STERLING_PHARMACIST_ID,
      paymentMethod: 'cash',
      items: [
        {
          medicine: targetMedicines[0]._id,
          batch: targetBatches[2]._id,
          medicineName: 'Amoxicillin 500mg Capsules',
          batchNumber: 'AUDIT-TOM-03',
          expiryDate: targetBatches[2].expiryDate,
          quantity: 2,
          mrp: 120,
          lineTotal: 240,
        },
        {
          medicine: targetMedicines[1]._id,
          batch: targetBatches[4]._id,
          medicineName: 'Azithromycin Oral Suspension',
          batchNumber: 'AUDIT-7D-05',
          expiryDate: targetBatches[4].expiryDate,
          quantity: 1,
          mrp: 95,
          lineTotal: 95,
        },
      ],
      subtotal: 335,
      total: 335,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99004c645121cc497d032'),
      invoiceNumber: 'INV-AUDIT-002',
      customerName: 'Suresh Shah (Audit Walk-in)',
      customerPhone: '9876543211',
      hospital: STERLING_HOSPITAL_ID,
      soldBy: STERLING_PHARMACIST_ID,
      paymentMethod: 'upi',
      items: [
        {
          medicine: targetMedicines[0]._id,
          batch: targetBatches[1]._id,
          medicineName: 'Amoxicillin 500mg Capsules',
          batchNumber: 'AUDIT-TOD-02',
          expiryDate: targetBatches[1].expiryDate,
          quantity: 1,
          mrp: 120,
          lineTotal: 120,
        },
      ],
      subtotal: 120,
      total: 120,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99004c645121cc497d033'),
      invoiceNumber: 'INV-AUDIT-003-CAN',
      customerName: 'Mahesh Vyas (Audit Walk-in)',
      customerPhone: '9876543212',
      hospital: STERLING_HOSPITAL_ID,
      soldBy: STERLING_PHARMACIST_ID,
      paymentMethod: 'card',
      items: [
        {
          medicine: targetMedicines[2]._id,
          batch: targetBatches[6]._id,
          medicineName: 'Remdesivir 100mg Injection',
          batchNumber: 'AUDIT-LNG-07',
          expiryDate: targetBatches[6].expiryDate,
          quantity: 1,
          mrp: 1800,
          lineTotal: 1800,
        },
      ],
      subtotal: 1800,
      total: 1800,
      isAuditDemo: true,
      createdAt: now,
    },
  ];

  for (const s of targetSales) {
    const existing = await db.collection('sales').findOne({
      $or: [{ _id: s._id }, { hospital: STERLING_HOSPITAL_ID, invoiceNumber: s.invoiceNumber }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'sales', action: 'REUSED', identifier: s.invoiceNumber });
    } else {
      await db.collection('sales').insertOne(s);
      createdCount++;
      auditReport.push({ collection: 'sales', action: 'CREATED', identifier: s.invoiceNumber });
    }
  }

  // 5. Blood Units (6 planned)
  const targetBloodUnits = [
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d041'),
      unitNumber: 'BLD-AUDIT-O-01',
      bloodGroup: 'O-',
      component: 'Whole Blood',
      volumeMl: 350,
      collectionDate: new Date('2026-10-15T00:00:00.000Z'),
      expiryDate: new Date('2026-11-28T00:00:00.000Z'),
      donorRef: 'DNR-AUDIT-01',
      storageLocation: 'Refrigerator-1 / Shelf-A',
      screening: { status: 'passed', verifiedBy: STERLING_BLOOD_ID, verifiedAt: now },
      status: 'available',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d042'),
      unitNumber: 'BLD-AUDIT-AP-02',
      bloodGroup: 'A+',
      component: 'Packed Red Cells',
      volumeMl: 300,
      collectionDate: new Date('2026-10-20T00:00:00.000Z'),
      expiryDate: new Date('2026-12-01T00:00:00.000Z'),
      donorRef: 'DNR-AUDIT-02',
      storageLocation: 'Refrigerator-1 / Shelf-B',
      screening: { status: 'passed', verifiedBy: STERLING_BLOOD_ID, verifiedAt: now },
      status: 'available',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d043'),
      unitNumber: 'BLD-AUDIT-BP-03',
      bloodGroup: 'B+',
      component: 'Platelets',
      volumeMl: 250,
      collectionDate: new Date('2026-11-01T00:00:00.000Z'),
      expiryDate: new Date('2026-11-06T00:00:00.000Z'),
      donorRef: 'DNR-AUDIT-03',
      storageLocation: 'Agitator-1',
      screening: { status: 'pending' },
      status: 'quarantined',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d044'),
      unitNumber: 'BLD-AUDIT-ABM-04',
      bloodGroup: 'AB-',
      component: 'Fresh Frozen Plasma',
      volumeMl: 200,
      collectionDate: new Date('2026-08-01T00:00:00.000Z'),
      expiryDate: new Date('2027-08-01T00:00:00.000Z'),
      donorRef: 'DNR-AUDIT-04',
      storageLocation: 'DeepFreezer-2',
      screening: { status: 'passed', verifiedBy: STERLING_BLOOD_ID, verifiedAt: now },
      status: 'available',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d045'),
      unitNumber: 'BLD-AUDIT-OP-05',
      bloodGroup: 'O+',
      component: 'Whole Blood',
      volumeMl: 350,
      collectionDate: new Date('2026-10-01T00:00:00.000Z'),
      expiryDate: new Date('2026-11-05T00:00:00.000Z'), // Near expiry (2 days)
      donorRef: 'DNR-AUDIT-05',
      storageLocation: 'Refrigerator-2 / Shelf-A',
      screening: { status: 'passed', verifiedBy: STERLING_BLOOD_ID, verifiedAt: now },
      status: 'available',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99005c645121cc497d046'),
      unitNumber: 'BLD-AUDIT-BM-06',
      bloodGroup: 'B-',
      component: 'Whole Blood',
      volumeMl: 350,
      collectionDate: new Date('2026-09-20T00:00:00.000Z'),
      expiryDate: new Date('2026-10-25T00:00:00.000Z'), // Expired
      donorRef: 'DNR-AUDIT-06',
      storageLocation: 'Disposal-Bay',
      screening: { status: 'failed', notes: 'Positive screening panel' },
      status: 'quarantined',
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
  ];

  for (const b of targetBloodUnits) {
    const existing = await db.collection('bloodunits').findOne({
      $or: [{ _id: b._id }, { hospital: STERLING_HOSPITAL_ID, unitNumber: b.unitNumber }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'bloodunits', action: 'REUSED', identifier: b.unitNumber });
    } else {
      await db.collection('bloodunits').insertOne(b);
      createdCount++;
      auditReport.push({ collection: 'bloodunits', action: 'CREATED', identifier: b.unitNumber });
    }
  }

  // 6. Resource Listings (3 planned)
  const targetListings = [
    {
      _id: new mongoose.Types.ObjectId('6ae99006c645121cc497d051'),
      kind: 'MEDICINE',
      resourceType: 'CRITICAL_CARE',
      urgency: 'critical',
      status: 'ACTIVE',
      resourceKey: `med:${targetMedicines[0]._id}`,
      isOpen: true,
      offeredQuantity: 50,
      committedQuantity: 10,
      transferredQuantity: 0,
      medicine: {
        medicineId: targetMedicines[0]._id,
        name: 'Amoxicillin 500mg Capsules',
        genericName: 'Amoxicillin',
        strength: '500 mg',
        dosageForm: 'Capsule',
        unit: 'strip',
        manufacturer: 'Sterling Health Ltd',
        categoryName: 'Antibiotics & Anti-infectives',
      },
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_ADMIN_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99006c645121cc497d052'),
      kind: 'BLOOD',
      resourceType: 'BLOOD_EMERGENCY',
      urgency: 'critical',
      status: 'ACTIVE',
      resourceKey: 'blood:O-:Whole Blood',
      isOpen: true,
      offeredQuantity: 2,
      committedQuantity: 1,
      transferredQuantity: 0,
      blood: {
        bloodGroup: 'O-',
        component: 'Whole Blood',
      },
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_BLOOD_ID,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99006c645121cc497d053'),
      kind: 'MEDICINE',
      resourceType: 'SURPLUS',
      urgency: 'routine',
      status: 'CLOSED',
      resourceKey: `med:${targetMedicines[1]._id}`,
      isOpen: false,
      offeredQuantity: 20,
      committedQuantity: 0,
      transferredQuantity: 20,
      medicine: {
        medicineId: targetMedicines[1]._id,
        name: 'Azithromycin Oral Suspension',
        genericName: 'Azithromycin',
        strength: '200 mg/5ml',
        dosageForm: 'Syrup',
        unit: 'bottle',
        manufacturer: 'Apex Pharma',
        categoryName: 'Antibiotics & Anti-infectives',
      },
      hospital: STERLING_HOSPITAL_ID,
      createdBy: STERLING_ADMIN_ID,
      isAuditDemo: true,
    },
  ];

  for (const l of targetListings) {
    const existing = await db.collection('resourcelistings').findOne({
      $or: [{ _id: l._id }, { hospital: STERLING_HOSPITAL_ID, resourceKey: l.resourceKey, isOpen: l.isOpen }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'resourcelistings', action: 'REUSED', identifier: l.resourceKey });
    } else {
      await db.collection('resourcelistings').insertOne(l);
      createdCount++;
      auditReport.push({ collection: 'resourcelistings', action: 'CREATED', identifier: l.resourceKey });
    }
  }

  // 7. Resource Requests (5 planned covering statuses)
  const targetRequests = [
    {
      _id: new mongoose.Types.ObjectId('6ae99007c645121cc497d061'),
      requestNumber: 'REQ-AUDIT-001',
      kind: 'MEDICINE',
      resourceType: 'CRITICAL_CARE',
      listing: targetListings[0]._id,
      ownerHospital: STERLING_HOSPITAL_ID,
      requesterHospital: SAI_HOSPITAL_ID,
      status: 'PENDING',
      isOpen: true,
      requestedQuantity: 10,
      approvedQuantity: 0,
      urgency: 'urgent',
      reason: 'Urgent post-op ICU requirement for antibiotic coverage.',
      contact: { name: 'Dr. Shah', phone: '9988776655' },
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99007c645121cc497d062'),
      requestNumber: 'REQ-AUDIT-002',
      kind: 'MEDICINE',
      resourceType: 'CRITICAL_CARE',
      listing: targetListings[0]._id,
      ownerHospital: STERLING_HOSPITAL_ID,
      requesterHospital: CITYCARE_HOSPITAL_ID,
      status: 'APPROVED',
      isOpen: true,
      requestedQuantity: 10,
      approvedQuantity: 10,
      urgency: 'critical',
      reason: 'NICU emergency stock requirement.',
      contact: { name: 'Dr. Mehta', phone: '9988776644' },
      decision: { by: STERLING_ADMIN_ID, byName: 'Dr. Kashyap Bharad', at: now, note: 'Approved for urgent clinical use' },
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99007c645121cc497d063'),
      requestNumber: 'REQ-AUDIT-003',
      kind: 'BLOOD',
      resourceType: 'BLOOD_EMERGENCY',
      listing: targetListings[1]._id,
      ownerHospital: STERLING_HOSPITAL_ID,
      requesterHospital: SAI_HOSPITAL_ID,
      status: 'DISPATCHED',
      isOpen: true,
      requestedQuantity: 1,
      approvedQuantity: 1,
      urgency: 'critical',
      reason: 'Severe trauma haemorrhage emergency unit needed.',
      contact: { name: 'Trauma ICU Incharge', phone: '9988776633' },
      decision: { by: STERLING_BLOOD_ID, byName: 'Ravi Dave', at: now, note: 'Approved and dispatched via cold chain logistics' },
      dispatchedAt: now,
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99007c645121cc497d064'),
      requestNumber: 'REQ-AUDIT-004',
      kind: 'MEDICINE',
      resourceType: 'SURPLUS',
      listing: targetListings[2]._id,
      ownerHospital: STERLING_HOSPITAL_ID,
      requesterHospital: SAI_HOSPITAL_ID,
      status: 'RECEIVED',
      isOpen: false,
      requestedQuantity: 20,
      approvedQuantity: 20,
      urgency: 'routine',
      reason: 'Routine outpatient clinic restocking.',
      decision: { by: STERLING_ADMIN_ID, byName: 'Dr. Kashyap Bharad', at: new Date('2026-10-29T00:00:00.000Z') },
      completedAt: new Date('2026-10-30T00:00:00.000Z'),
      isAuditDemo: true,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99007c645121cc497d065'),
      requestNumber: 'REQ-AUDIT-005',
      kind: 'MEDICINE',
      resourceType: 'CRITICAL_CARE',
      listing: targetListings[0]._id,
      ownerHospital: STERLING_HOSPITAL_ID,
      requesterHospital: SAI_HOSPITAL_ID,
      status: 'REJECTED',
      isOpen: false,
      requestedQuantity: 50,
      approvedQuantity: 0,
      urgency: 'routine',
      reason: 'Standard stock buffering request.',
      decision: { by: STERLING_ADMIN_ID, byName: 'Dr. Kashyap Bharad', at: now, note: 'Insufficient reserve quantity to satisfy bulk buffer request', rejectionReason: 'Stock reserved for local emergency ICU' },
      isAuditDemo: true,
    },
  ];

  for (const r of targetRequests) {
    const existing = await db.collection('resourcerequests').findOne({
      $or: [{ _id: r._id }, { requestNumber: r.requestNumber }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'resourcerequests', action: 'REUSED', identifier: r.requestNumber });
    } else {
      await db.collection('resourcerequests').insertOne(r);
      createdCount++;
      auditReport.push({ collection: 'resourcerequests', action: 'CREATED', identifier: r.requestNumber });
    }
  }

  // 8. Notifications (5 planned)
  const targetNotifications = [
    {
      _id: new mongoose.Types.ObjectId('6ae99008c645121cc497d071'),
      type: 'low_stock',
      severity: 'critical',
      title: 'CRITICAL: Immediate stockout risk for Amoxicillin',
      message: 'Amoxicillin 500mg Capsules has reached critical stock level (4 units remaining). Immediate reorder required.',
      medicine: targetMedicines[0]._id,
      dedupeKey: 'audit-crit-amox-stock',
      hospital: STERLING_HOSPITAL_ID,
      audience: ['hospital_admin', 'pharmacist'],
      isRead: false,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99008c645121cc497d072'),
      type: 'near_expiry',
      severity: 'warning',
      title: 'HIGH: Batch AUDIT-TOM-03 expiring tomorrow',
      message: 'Batch AUDIT-TOM-03 (25 units) expires tomorrow (2026-11-04). Immediate FEFO dispatch or disposal review recommended.',
      medicine: targetMedicines[0]._id,
      dedupeKey: 'audit-warn-tom-expiry',
      hospital: STERLING_HOSPITAL_ID,
      audience: ['hospital_admin', 'pharmacist'],
      isRead: false,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99008c645121cc497d073'),
      type: 'po_received',
      severity: 'info',
      title: 'Purchase Order PO-AUDIT-2026-002 Received',
      message: 'Purchase Order PO-AUDIT-2026-002 for Remdesivir 100mg from Sterling Pharma Distributors was received and stocked in.',
      dedupeKey: 'audit-info-po-rec',
      hospital: STERLING_HOSPITAL_ID,
      audience: ['hospital_admin', 'pharmacist'],
      isRead: true,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99008c645121cc497d074'),
      type: 'exchange',
      severity: 'warning',
      title: 'HIGH: Emergency Resource Request REQ-AUDIT-002 Approved',
      message: 'Emergency Resource Request REQ-AUDIT-002 from Shree Sai Multispecialty Hospital was approved and reserved.',
      dedupeKey: 'audit-warn-exch-app',
      hospital: STERLING_HOSPITAL_ID,
      audience: ['hospital_admin', 'pharmacist'],
      isRead: false,
      isAuditDemo: true,
      createdAt: now,
    },
    {
      _id: new mongoose.Types.ObjectId('6ae99008c645121cc497d075'),
      type: 'blood_low',
      severity: 'critical',
      title: 'CRITICAL: O- Blood Reserve Low',
      message: 'Available O- Negative whole blood reserve is at 1 unit, below emergency threshold. Immediate donor mobilization needed.',
      dedupeKey: 'audit-crit-bld-o-low',
      hospital: STERLING_HOSPITAL_ID,
      audience: ['hospital_admin', 'blood_bank_staff'],
      isRead: false,
      isAuditDemo: true,
      createdAt: now,
    },
  ];

  for (const n of targetNotifications) {
    const existing = await db.collection('notifications').findOne({
      $or: [{ _id: n._id }, { hospital: STERLING_HOSPITAL_ID, dedupeKey: n.dedupeKey }],
    });
    if (existing) {
      reusedCount++;
      auditReport.push({ collection: 'notifications', action: 'REUSED', identifier: n.dedupeKey });
    } else {
      await db.collection('notifications').insertOne(n);
      createdCount++;
      auditReport.push({ collection: 'notifications', action: 'CREATED', identifier: n.dedupeKey });
    }
  }

  console.log('\n--- SEED EXECUTION REPORT ---');
  console.log(`Newly Created: ${createdCount}`);
  console.log(`Reused / Existing: ${reusedCount}`);
  console.log(`Skipped: ${skippedCount}`);
  console.log(`Total New Records Inserted: ${createdCount} (Strict Limit: 50)`);

  if (createdCount > 50) {
    console.error('CRITICAL ERROR: Created count exceeded 50-record limit!');
    process.exit(1);
  } else {
    console.log('SUCCESS: Seed within strict <= 50 record budget.');
  }

  await mongoose.disconnect();
}

seed().catch(console.error);
