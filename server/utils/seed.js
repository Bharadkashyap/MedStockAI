// Sample data generator.  Run with:  npm run seed
// Creates a small hospital network: 1 Super Admin, 3 approved hospitals (each with a Hospital Admin, Pharmacists and
// Blood Bank Staff), 1 hospital waiting for approval, medicines + batches + sales history, blood units, inter-hospital
// requests, disposals, stock counts, tasks and audit logs. Dates are relative to TODAY, so the demo always contains
// expired, near-expiry, low-stock and shortage examples.
import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import User from '../models/User.js';
import Hospital from '../models/Hospital.js';
import SystemSetting from '../models/SystemSetting.js';
import Category from '../models/Category.js';
import Supplier from '../models/Supplier.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import Sale from '../models/Sale.js';
import StockMovement from '../models/StockMovement.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import Notification from '../models/Notification.js';
import Setting from '../models/Setting.js';
import Counter from '../models/Counter.js';
import BloodUnit, { BLOOD_GROUPS, SHELF_LIFE } from '../models/BloodUnit.js';
import TransferRequest from '../models/TransferRequest.js';
import Disposal from '../models/Disposal.js';
import StockCount from '../models/StockCount.js';
import Task from '../models/Task.js';
import AuditLog from '../models/AuditLog.js';
import { DAY, round2 } from './helpers.js';
import { formatNumber, getSettings, scanAlerts } from './inventory.js';
import { ROLES } from '../config/roles.js';
import { runWithHospital, unscoped } from '../lib/tenant.js';
import { seedSterlingHospital } from './seedSterlingData.js';

const now = new Date();
const rnd = (a, b) => a + Math.random() * (b - a);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const poisson = (l) => { if (l <= 0) return 0; const L = Math.exp(-l); let k = 0, p = 1; do { k++; p *= Math.random(); } while (p > L); return k - 1; };
const midnight = (daysAgo) => { const d = new Date(now); d.setHours(0, 0, 0, 0); return new Date(d.getTime() - daysAgo * DAY); };
const ago = (days) => new Date(now.getTime() - days * DAY);

const CATS = ['Analgesics & Antipyretics', 'Antibiotics', 'Antihistamines & Respiratory', 'Gastrointestinal', 'Antidiabetic', 'Cardiovascular', 'Vitamins & Supplements', 'Cough & Cold', 'Antiseptics & Dermatology', 'Medical Devices'];

const SUPPLIERS = [
  { name: 'MedLine Distributors', contactPerson: 'Rakesh Mehta', phone: '9824010101', email: 'orders@medline.example', address: 'Station Road, Rajkot', gstNumber: '24AAACM1234A1Z5', drugLicense: 'GJ-RJT-20-1123', leadTimeDays: 2 },
  { name: 'Apex Pharma Wholesale', contactPerson: 'Nilesh Shah', phone: '9825020202', email: 'sales@apexpharma.example', address: 'GIDC, Ahmedabad', gstNumber: '24AAACA5678B1Z2', drugLicense: 'GJ-AMD-20-2231', leadTimeDays: 3 },
  { name: 'HealthFirst Agencies', contactPerson: 'Pooja Desai', phone: '9898030303', email: 'hello@healthfirst.example', address: 'Ring Road, Surat', gstNumber: '24AAACH9012C1Z8', drugLicense: 'GJ-SRT-20-3310', leadTimeDays: 4 },
  { name: 'Sunrise Medico', contactPerson: 'Ketan Joshi', phone: '9879040404', email: 'info@sunrisemedico.example', address: 'Kalawad Road, Rajkot', gstNumber: '24AAACS3456D1Z1', drugLicense: 'GJ-RJT-20-4412', leadTimeDays: 5 },
  { name: 'CarePlus Traders', contactPerson: 'Amit Verma', phone: '9737050505', email: 'care@careplus.example', address: 'Alkapuri, Vadodara', gstNumber: '24AAACC7890E1Z9', drugLicense: 'GJ-VAD-20-5509', leadTimeDays: 7 },
];
const CAT_SUPPLIER = { 0: 0, 1: 1, 2: 0, 3: 2, 4: 1, 5: 2, 6: 3, 7: 0, 8: 3, 9: 4 };

// [name, generic, catIndex, form, strength, unit, mrp, gst, reorder, manufacturer, demand/day, trend, batches[], options]
// batch = [batchNo, expiry in days from today (negative = already expired), current qty, received days ago]
const MEDS = [
  ['Paracetamol', 'Paracetamol', 0, 'Tablet', '500 mg', 'strip', 22, 12, 60, 'Cipla', 9, 0.2, [['PCM-A101', 70, 50, 90], ['PCM-B207', 250, 100, 20]]],
  ['Dolo', 'Paracetamol', 0, 'Tablet', '650 mg', 'strip', 32, 12, 50, 'Micro Labs', 8, 0.1, [['DOL-6501', 150, 140, 40]]],
  ['Ibuprofen', 'Ibuprofen', 0, 'Tablet', '400 mg', 'strip', 38, 12, 30, 'Abbott', 3.5, 0, [['IBU-01', 20, 110, 100], ['IBU-02', 300, 60, 15]]],
  ['Diclofenac Gel', 'Diclofenac', 0, 'Ointment', '30 g', 'tube', 85, 12, 15, 'Novartis', 1.8, 0, [['DCG-11', 400, 38, 50]]],
  ['Amoxicillin', 'Amoxicillin', 1, 'Capsule', '500 mg', 'strip', 96, 12, 30, 'Sun Pharma', 4, -0.1, [['AMX-1', 45, 25, 110], ['AMX-2', 380, 20, 12]]],
  ['Azithromycin', 'Azithromycin', 1, 'Tablet', '500 mg', 'strip', 118, 12, 20, 'Cipla', 2.5, 0.3, [['AZI-1', 200, 14, 60]]],
  ['Cefixime', 'Cefixime', 1, 'Tablet', '200 mg', 'strip', 130, 12, 20, 'Alkem', 2, 0, [['CEF-77', 260, 55, 45]]],
  ['Ciprofloxacin', 'Ciprofloxacin', 1, 'Tablet', '500 mg', 'strip', 72, 12, 20, 'Zydus', 1.5, 0, [['CIP-1', -25, 18, 125]], { stopAfterDaysAgo: 25 }],
  ['Cetirizine', 'Cetirizine', 2, 'Tablet', '10 mg', 'strip', 28, 12, 40, 'Dr. Reddy\'s', 5, 0.4, [['CTZ-1', 95, 70, 80], ['CTZ-2', 330, 30, 10]]],
  ['Montelukast', 'Montelukast', 2, 'Tablet', '10 mg', 'strip', 148, 12, 20, 'Lupin', 3, 0.1, [['MON-21', 180, 90, 30]]],
  ['Salbutamol Inhaler', 'Salbutamol', 2, 'Inhaler', '100 mcg', 'pack', 175, 12, 8, 'Cipla', 0.8, 0, [['SAL-5', 25, 6, 100], ['SAL-6', 280, 6, 10]]],
  ['Pantoprazole', 'Pantoprazole', 3, 'Tablet', '40 mg', 'strip', 112, 12, 40, 'Alkem', 6, 0, [['PAN-1', 60, 80, 90], ['PAN-2', 420, 100, 8]]],
  ['Omeprazole', 'Omeprazole', 3, 'Capsule', '20 mg', 'strip', 58, 12, 30, 'Dr. Reddy\'s', 3.5, 0, [['OMP-3', 210, 25, 50]]],
  ['ORS Sachet', 'Oral Rehydration Salts', 3, 'Powder', '21.8 g', 'pack', 24, 5, 40, 'FDC', 4, 0.5, [['ORS-9', 500, 120, 30]]],
  ['Metformin', 'Metformin', 4, 'Tablet', '500 mg', 'strip', 36, 12, 50, 'USV', 7, 0.05, [['MET-1', 100, 90, 100], ['MET-2', 400, 120, 15]]],
  ['Glimepiride', 'Glimepiride', 4, 'Tablet', '2 mg', 'strip', 88, 12, 25, 'Sanofi', 2.5, 0, [['GLM-4', 310, 60, 40]]],
  ['Insulin Glargine', 'Insulin Glargine', 4, 'Injection', '10 ml', 'vial', 640, 5, 6, 'Biocon', 0.5, 0, [['INS-8', 120, 14, 30]]],
  ['Amlodipine', 'Amlodipine', 5, 'Tablet', '5 mg', 'strip', 42, 12, 40, 'Torrent', 5, 0, [['AML-1', 240, 150, 40]]],
  ['Atorvastatin', 'Atorvastatin', 5, 'Tablet', '10 mg', 'strip', 98, 12, 35, 'Pfizer', 4.5, 0, [['ATV-1', 35, 30, 100], ['ATV-2', 365, 40, 12]]],
  ['Telmisartan', 'Telmisartan', 5, 'Tablet', '40 mg', 'strip', 92, 12, 30, 'Glenmark', 3.5, 0, [['TEL-6', 275, 70, 45]]],
  ['Vitamin D3', 'Cholecalciferol', 6, 'Capsule', '60000 IU', 'strip', 142, 12, 20, 'Sun Pharma', 2.5, 0.15, [['VD3-2', 190, 18, 70]]],
  ['Vitamin B-Complex', 'Vitamin B Complex', 6, 'Capsule', '', 'strip', 45, 12, 30, 'Abbott', 3, 0, [['VBC-5', 330, 110, 30]]],
  ['Calcium + D3', 'Calcium Carbonate', 6, 'Tablet', '500 mg', 'strip', 118, 12, 20, 'Cipla', 2, 0, [['CAL-3', 150, 45, 50]]],
  ['Ambroxol Cough Syrup', 'Ambroxol', 7, 'Syrup', '100 ml', 'bottle', 96, 12, 20, 'Mankind', 2.8, 0.35, [['AMB-1', 40, 36, 90], ['AMB-2', 340, 20, 10]]],
  ['Betadine Ointment', 'Povidone Iodine', 8, 'Ointment', '20 g', 'tube', 98, 12, 15, 'Win Medicare', 1.2, 0, [['BET-4', 600, 40, 50]], { damaged: 2 }],
  ['Calamine Lotion', 'Calamine', 8, 'Other', '100 ml', 'bottle', 76, 12, 10, 'GSK', 0.7, 0, [['CAL-L1', 160, 48, 120]], { stopAfterDaysAgo: 70 }],
  ['Hydrocortisone Cream', 'Hydrocortisone', 8, 'Ointment', '15 g', 'tube', 62, 12, 10, 'GSK', 0.9, 0, [['HYD-2', 420, 30, 60]]],
  ['Digital Thermometer', '', 9, 'Other', '', 'piece', 240, 18, 5, 'Omron', 0.15, 0, [['THM-1', 900, 22, 120]]],
  ['Vitamin C Chewable', 'Ascorbic Acid', 6, 'Tablet', '500 mg', 'strip', 46, 12, 15, 'Zydus', 1.5, 0, [['VTC-1', 365, 25, 12]], { startDaysAgo: 12 }],
  ['Zinc Dispersible', 'Zinc Sulphate', 6, 'Tablet', '20 mg', 'strip', 38, 12, 10, 'Zydus', 0, 0, [['ZNC-1', 300, 6, 5]], { startDaysAgo: 5 }],
  ['Glucometer Strips', '', 9, 'Other', '50 strips', 'box', 780, 12, 6, 'Accu-Chek', 0.6, 0, [['GLS-3', 140, 9, 40]], { adjusted: 1 }],
];

const NAMES = ['Ramesh Patel', 'Sunita Shah', 'Mahesh Joshi', 'Kiran Mehta', 'Hetal Desai', 'Dinesh Trivedi', 'Anita Pandya', 'Jignesh Vora', 'Meena Thakkar', 'Harsh Raval'];


// ---------------------------------------------------------------------------------------------------------------
// Pharmacy data for ONE hospital (runs inside runWithHospital, so every document gets that hospital automatically)
// opts: { meds: [indexes into MEDS], history: days of sales, demandScale, stockScale }
async function seedPharmacy({ pharmacists, hospitalAdmin }, { meds: idxs, history, demandScale, stockScale }) {
  const LIST = idxs.map((i) => MEDS[i]);
  await getSettings(); // creates the hospital's own Setting from the system defaults
  const cats = await Category.insertMany(CATS.map((name) => ({ name, description: `${name} medicines` })));
  const suppliers = await Supplier.insertMany(SUPPLIERS.map((s) => ({ ...s })));
  // ---- medicines (back-dated so the AI sees a long history) ----
  const created = new Date(now.getTime() - (history + 5) * DAY);
  const medDocs = await Medicine.insertMany(LIST.map((m, i) => ({
    name: m[0], genericName: m[1] || undefined, category: cats[m[2]]._id, dosageForm: m[3], strength: m[4] || undefined, unit: m[5], mrp: m[6], gstPercent: m[7], reorderLevel: m[8],
    manufacturer: m[9], rack: `R${(i % 6) + 1}-${String.fromCharCode(65 + (i % 4))}`, prescriptionRequired: ['Antibiotics', 'Antidiabetic', 'Cardiovascular'].includes(CATS[m[2]]),
    createdAt: (m[13]?.startDaysAgo ? new Date(now.getTime() - m[13].startDaysAgo * DAY) : created), updatedAt: (m[13]?.startDaysAgo ? new Date(now.getTime() - m[13].startDaysAgo * DAY) : created),
  })));

  // ---- batches ----
  const batchRows = []; // { med, spec, doc, sold }
  for (let i = 0; i < LIST.length; i++) {
    const m = LIST[i];
    for (const [no, expDays, qty, recvAgo] of m[12]) {
      const cost = round2(m[6] * rnd(0.68, 0.8));
      batchRows.push({
        med: medDocs[i], medIdx: i, qty: Math.max(1, Math.round(qty * stockScale)), sold: 0, extraOut: 0,
        data: { medicine: medDocs[i]._id, batchNumber: no, expiryDate: new Date(now.getTime() + expDays * DAY), manufactureDate: new Date(now.getTime() + expDays * DAY - 730 * DAY), purchasePrice: cost, mrp: m[6], supplier: suppliers[CAT_SUPPLIER[m[2]]]._id, receivedDate: new Date(now.getTime() - recvAgo * DAY) },
      });
    }
    const opts = m[13] || {};
    const first = batchRows.filter((b) => b.medIdx === i)[0];
    if (opts.damaged) first.extraOut += opts.damaged;
    if (opts.adjusted) first.extraOut += opts.adjusted;
  }

  // ---- generate sales history in memory ----
  const lineQueue = []; // { when, med index, qty }
  for (let d = history - 1; d >= 0; d--) {
    const day = midnight(d);
    const weekday = day.getDay();
    const wf = weekday === 0 ? 0.75 : weekday === 6 ? 1.15 : 1;
    const elapsed = d === 0 ? Math.min(1, Math.max(0.15, (now - day) / DAY / 0.6)) : 1;
    const dayLines = [];
    LIST.forEach((m, i) => {
      const opts = m[13] || {};
      if (opts.stopAfterDaysAgo && d < opts.stopAfterDaysAgo) return;
      if (opts.startDaysAgo && d >= opts.startDaysAgo) return;
      const t = (history - 1 - d) / (history - 1);
      const lam = Math.max(0, m[10] * demandScale * (1 + m[11] * t) * wf * elapsed);
      let units = poisson(lam);
      while (units > 0) {
        const q = Math.min(units, pickOne([1, 1, 1, 2, 2, 3]));
        dayLines.push({ i, qty: q });
        units -= q;
      }
    });
    dayLines.sort(() => Math.random() - 0.5);
    while (dayLines.length) {
      const chunk = dayLines.splice(0, pickOne([1, 2, 2, 3]));
      let when = new Date(day.getTime() + (9 + Math.random() * 12) * 3600 * 1000);
      if (when > now) when = new Date(now.getTime() - Math.random() * 3 * 3600 * 1000);
      lineQueue.push({ when, lines: chunk });
    }
  }
  lineQueue.sort((a, b) => a.when - b.when);

  // choose the batch that was FEFO-eligible on the sale date
  const pickBatch = (medIdx, when) => {
    const list = batchRows.filter((b) => b.medIdx === medIdx).sort((a, b) => a.data.expiryDate - b.data.expiryDate);
    return list.find((b) => b.data.expiryDate > when && b.data.receivedDate <= when) || list.find((b) => b.data.expiryDate > when) || list[list.length - 1];
  };
  const invoices = lineQueue.map((inv, idx) => {
    const merged = new Map();
    for (const l of inv.lines) {
      const b = pickBatch(l.i, inv.when);
      const key = b.data.batchNumber + b.med._id;
      if (merged.has(key)) merged.get(key).qty += l.qty; else merged.set(key, { b, qty: l.qty });
      b.sold += l.qty;
    }
    return { idx, when: inv.when, parts: [...merged.values()] };
  });

  // finalize batch quantities: initial = current + sold + manual removals
  const batchDocs = await Batch.insertMany(batchRows.map((b) => ({ ...b.data, quantity: b.qty, initialQuantity: b.qty + b.sold + b.extraOut, createdAt: b.data.receivedDate, updatedAt: b.data.receivedDate })));
  batchRows.forEach((b, i) => { b.doc = batchDocs[i]; b.running = b.doc.initialQuantity; });

  // ---- sales + movements ----
  const payments = ['cash', 'cash', 'cash', 'upi', 'upi', 'card'];
  const saleDocs = invoices.map((inv) => {
    const items = inv.parts.map(({ b, qty }) => {
      const med = LIST[b.medIdx];
      return { medicine: b.med._id, batch: b.doc._id, medicineName: `${med[0]}${med[4] ? ' ' + med[4] : ''}`, batchNumber: b.doc.batchNumber, expiryDate: b.doc.expiryDate, quantity: qty, mrp: med[6], gstPercent: med[7], costPrice: b.doc.purchasePrice, lineTotal: round2(qty * med[6]) };
    });
    const subtotal = round2(items.reduce((s, l) => s + l.lineTotal, 0));
    const discount = Math.random() < 0.12 ? Math.round(subtotal * 0.05) : 0;
    const gstFull = items.reduce((s, l) => s + (l.lineTotal * l.gstPercent) / (100 + l.gstPercent), 0);
    return {
      invoiceNumber: formatNumber('INV', inv.idx + 1), customerName: Math.random() < 0.55 ? 'Walk-in customer' : pickOne(NAMES), items, subtotal, discount,
      gstAmount: round2(subtotal ? gstFull * (1 - discount / subtotal) : 0), total: round2(subtotal - discount), costTotal: round2(items.reduce((s, l) => s + l.costPrice * l.quantity, 0)),
      paymentMethod: pickOne(payments), soldBy: pickOne(pharmacists)._id, createdAt: inv.when, updatedAt: inv.when,
    };
  });
  const savedSales = [];
  for (let i = 0; i < saleDocs.length; i += 500) savedSales.push(...(await Sale.insertMany(saleDocs.slice(i, i + 500))));

  const movements = batchRows.map((b) => ({ medicine: b.med._id, batch: b.doc._id, batchNumber: b.doc.batchNumber, type: 'purchase_in', direction: 'in', quantity: b.doc.initialQuantity, balanceAfter: b.doc.initialQuantity, note: 'Opening stock', performedBy: pharmacists[0]._id, createdAt: b.data.receivedDate, updatedAt: b.data.receivedDate }));
  const byBatch = new Map(batchRows.map((b) => [String(b.doc._id), b]));
  savedSales.forEach((s) => {
    for (const l of s.items) {
      const b = byBatch.get(String(l.batch));
      b.running -= l.quantity;
      movements.push({ medicine: l.medicine, batch: l.batch, batchNumber: l.batchNumber, type: 'sale_out', direction: 'out', quantity: l.quantity, balanceAfter: b.running, reference: { model: 'Sale', id: s._id, number: s.invoiceNumber }, performedBy: s.soldBy, createdAt: s.createdAt, updatedAt: s.createdAt });
    }
  });
  LIST.forEach((m, i) => {
    const opts = m[13] || {};
    const b = batchRows.find((x) => x.medIdx === i);
    const at = new Date(now.getTime() - 12 * DAY);
    if (opts.damaged) movements.push({ medicine: b.med._id, batch: b.doc._id, batchNumber: b.doc.batchNumber, type: 'damage_out', direction: 'out', quantity: opts.damaged, balanceAfter: b.doc.quantity, note: 'Tubes damaged in transit', performedBy: pharmacists[0]._id, createdAt: at, updatedAt: at });
    if (opts.adjusted) movements.push({ medicine: b.med._id, batch: b.doc._id, batchNumber: b.doc.batchNumber, type: 'adjustment_out', direction: 'out', quantity: opts.adjusted, balanceAfter: b.doc.quantity, note: 'Stock count correction', performedBy: hospitalAdmin._id, createdAt: at, updatedAt: at });
  });
  for (let i = 0; i < movements.length; i += 1000) await StockMovement.insertMany(movements.slice(i, i + 1000));

  // ---- purchase orders ----
  const medBy = (name) => medDocs[LIST.findIndex((m) => m[0] === name)];
  const poSpecs = [
    { supplier: 0, status: 'received', daysAgo: 20, items: [['Cetirizine', 30, 20, 'CTZ-2'], ['Paracetamol', 100, 15, 'PCM-B207']] },
    { supplier: 1, status: 'received', daysAgo: 12, items: [['Amoxicillin', 20, 70, 'AMX-2']] },
    { supplier: 2, status: 'ordered', daysAgo: 2, items: [['Omeprazole', 60, 40], ['Pantoprazole', 50, 80]] },
    { supplier: 1, status: 'draft', daysAgo: 0, items: [['Azithromycin', 40, 85]] },
    { supplier: 3, status: 'draft', daysAgo: 0, items: [['Vitamin D3', 40, 100], ['Calcium + D3', 30, 82]] },
  ];
  let poN = 0;
  for (const p0 of poSpecs) {
    const p = { ...p0, items: p0.items.filter(([name]) => medBy(name)) };
    if (!p.items.length) continue;
    poN++;
    const items = p.items.map(([name, quantity, unitPrice, batchNo]) => {
      const it = { medicine: medBy(name)._id, quantity, unitPrice };
      if (p.status === 'received') {
        const b = batchRows.find((x) => x.doc.batchNumber === batchNo);
        Object.assign(it, { receivedQuantity: quantity, batchNumber: batchNo, expiryDate: b?.doc.expiryDate });
      }
      return it;
    });
    const at = new Date(now.getTime() - p.daysAgo * DAY);
    await PurchaseOrder.create({
      poNumber: formatNumber('PO', poN), supplier: suppliers[p.supplier]._id, items, status: p.status, totalAmount: round2(items.reduce((s, i) => s + i.quantity * i.unitPrice, 0)),
      expectedDate: new Date(at.getTime() + 4 * DAY), createdBy: pharmacists[0]._id, receivedAt: p.status === 'received' ? at : undefined, receivedBy: p.status === 'received' ? pharmacists[0]._id : undefined, createdAt: at, updatedAt: at,
    });
  }
  await Counter.insertMany([{ key: 'invoice', seq: savedSales.length }, { key: 'po', seq: poN }]);


  return { medDocs, batchRows, sales: savedSales.length, movements: movements.length };
}

// ---------------------------------------------------------------------------------------------------------------
// Blood units for one hospital. `plan` = available units wanted per blood group (so we can create shortages on purpose)
const COMP_MIX = ['Whole Blood', 'Packed Red Cells', 'Packed Red Cells', 'Platelets', 'Fresh Frozen Plasma'];
async function seedBlood(prefix, plan, createdBy) {
  const docs = [];
  let n = 0;
  const unit = (g, component, collectedAgo, extra = {}) => {
    n++;
    const collectionDate = ago(collectedAgo);
    return {
      unitNumber: `${prefix}-${String(n).padStart(4, '0')}`, bloodGroup: g, component, volumeMl: component === 'Platelets' ? 250 : 350, collectionDate,
      expiryDate: new Date(collectionDate.getTime() + SHELF_LIFE[component] * DAY), donorRef: `D-${Math.floor(10000 + Math.random() * 89999)}`, storageLocation: `Fridge ${1 + (n % 3)}`,
      screening: { status: 'passed', verifiedBy: createdBy, verifiedAt: collectionDate, notes: 'Negative on all mandatory tests' }, status: 'available', createdBy, ...extra,
    };
  };
  for (const g of BLOOD_GROUPS) for (let i = 0; i < (plan[g] || 0); i++) docs.push(unit(g, pickOne(COMP_MIX), Math.floor(rnd(1, 4))));
  // a few special cases for the demo
  docs.push(unit('A+', 'Whole Blood', 33)); // expires in ~2 days (near expiry)
  docs.push(unit('B+', 'Platelets', 4)); // platelets expiring tomorrow
  docs.push(unit('O+', 'Whole Blood', 40, { status: 'quarantined' })); // already expired
  docs.push(unit('AB+', 'Packed Red Cells', 1, { status: 'quarantined', screening: { status: 'pending', notes: 'Awaiting screening results' } }));
  const failed = unit('B-', 'Whole Blood', 2, { status: 'quarantined', screening: { status: 'failed', verifiedBy: createdBy, verifiedAt: now, notes: 'Reactive on screening' } });
  docs.push(failed);
  const saved = await BloodUnit.insertMany(docs);
  const failedDoc = saved.find((u) => u.unitNumber === failed.unitNumber);
  const expiredDoc = saved.find((u) => u.status === 'quarantined' && u.expiryDate < now);
  await Disposal.insertMany([
    { kind: 'blood', reason: 'failed_screening', bloodUnit: failedDoc._id, unitNumber: failedDoc.unitNumber, bloodGroup: failedDoc.bloodGroup, component: failedDoc.component, reportedBy: createdBy, note: 'Reactive on screening' },
    { kind: 'blood', reason: 'expired', bloodUnit: expiredDoc._id, unitNumber: expiredDoc.unitNumber, bloodGroup: expiredDoc.bloodGroup, component: expiredDoc.component, reportedBy: createdBy, note: 'Expired in storage' },
  ]);
  return saved;
}

async function run() {
  await connectDB();
  console.log('Clearing old data...');
  const models = [User, Hospital, SystemSetting, Category, Supplier, Medicine, Batch, Sale, StockMovement, PurchaseOrder, Notification, Setting, Counter, BloodUnit, TransferRequest, Disposal, StockCount, Task, AuditLog];
  for (const m of models) await m.deleteMany({});
  await Promise.all(models.map((m) => m.syncIndexes()));

  await SystemSetting.findOneAndUpdate({ key: 'system' }, { $setOnInsert: { key: 'system' } }, { upsert: true });

  // ---- Super Admin ----
  await User.create({ name: 'Dhaval Parmar', email: 'superadmin@medstock.com', password: 'Super@123', role: ROLES.SUPER_ADMIN, phone: '9000000001' });

  // ---- hospitals + users ----
  const defs = [
    { key: 1, name: 'Shree Sai Multispecialty Hospital', code: 'SAI-RJK', city: 'Rajkot', state: 'Gujarat', address: '12, Kalawad Road, Rajkot', phone: '0281-2400000', type: 'Private', status: 'approved',
      admin: ['Anil Sharma', 'admin@medstock.com', 'Admin@123'], pharmacists: [['Priya Nair', 'staff@medstock.com'], ['Rahul Verma', 'rahul@medstock.com']], blood: [['Neha Joshi', 'blood@medstock.com']] },
    { key: 2, name: 'City Care Hospital', code: 'CCH-AMD', city: 'Ahmedabad', state: 'Gujarat', address: 'SG Highway, Ahmedabad', phone: '079-4000000', type: 'Trust / Charitable', status: 'approved',
      admin: ['Meera Shah', 'admin2@medstock.com', 'Admin@123'], pharmacists: [['Kunal Mehta', 'pharma2@medstock.com']], blood: [['Dr. Ritu Patel', 'blood2@medstock.com']] },
    { key: 3, name: 'Lifeline Medical Centre', code: 'LMC-SRT', city: 'Surat', state: 'Gujarat', address: 'Ring Road, Surat', phone: '0261-3000000', type: 'Private', status: 'approved',
      admin: ['Vivek Desai', 'admin3@medstock.com', 'Admin@123'], pharmacists: [['Asha Trivedi', 'pharma3@medstock.com']], blood: [['Jay Pandya', 'blood3@medstock.com']] },
    { key: 4, name: 'Green Cross Clinic', code: 'GCC-VAD', city: 'Vadodara', state: 'Gujarat', address: 'Alkapuri, Vadodara', phone: '0265-5000000', type: 'Clinic / Nursing home', status: 'pending',
      admin: ['Hardik Rana', 'admin4@medstock.com', 'Admin@123'], pharmacists: [], blood: [] },
    { key: 5, name: 'Sterling Hospital', code: 'STH-RJK', city: 'Rajkot', state: 'Gujarat', address: '150 Feet Ring Road, Rajkot', phone: '0281-2555555', type: 'Private', status: 'approved',
      admin: ['Dr. Kashyap Bharad', 'bharadkashyap5@gmail.com', 'Admin@123'], pharmacists: [['Dhaval Patel', 'dp6045463@gmail.com', 'Admin@123']], blood: [['Ravi Dave', 'blood.sterling@medstock.com', 'Admin@123']] },
  ];
  const H = {};
  for (const d of defs) {
    const hospital = await Hospital.create({
      name: d.name, code: d.code, city: d.city, state: d.state, address: d.address, phone: d.phone, type: d.type, registrationNumber: `GJ-REG-${1000 + d.key}`, status: d.status, hasBloodBank: true,
      approvedAt: d.status === 'approved' ? ago(200) : undefined,
      departments: [{ name: 'General Medicine', headName: 'Dr. A. Kapoor' }, { name: 'Emergency', headName: 'Dr. S. Iyer' }, { name: 'Pharmacy' }, { name: 'Blood Bank' }],
    });
    const hospitalAdmin = await User.create({ name: d.admin[0], email: d.admin[1], password: d.admin[2], role: ROLES.HOSPITAL_ADMIN, hospital: hospital._id, phone: '98765' + String(10000 + d.key) });
    const pharmacists = [];
    for (const p of d.pharmacists) pharmacists.push(await User.create({ name: p[0], email: p[1], password: p[2] || 'Staff@123', role: ROLES.PHARMACIST, hospital: hospital._id, department: 'Pharmacy' }));
    const bloodStaff = [];
    for (const b of d.blood) bloodStaff.push(await User.create({ name: b[0], email: b[1], password: b[2] || 'Blood@123', role: ROLES.BLOOD_BANK, hospital: hospital._id, department: 'Blood Bank' }));
    H[d.key] = { hospital, hospitalAdmin, pharmacists, bloodStaff };
  }

  // ---- pharmacy + blood data of the approved hospitals ----
  const profiles = {
    1: { meds: MEDS.map((_, i) => i), history: 120, demandScale: 1, stockScale: 1, blood: { 'A+': 9, 'A-': 2, 'B+': 8, 'B-': 1, 'AB+': 3, 'AB-': 0, 'O+': 12, 'O-': 1 }, prefix: 'SAI' },
    2: { meds: [0, 1, 4, 5, 6, 8, 11, 14, 17, 18, 21, 22, 23], history: 45, demandScale: 0.5, stockScale: 2.2, blood: { 'A+': 12, 'A-': 6, 'B+': 14, 'B-': 5, 'AB+': 6, 'AB-': 4, 'O+': 18, 'O-': 8 }, prefix: 'CCH' },
    3: { meds: [0, 2, 4, 5, 6, 9, 12, 14, 15, 19, 20, 23, 24], history: 45, demandScale: 0.5, stockScale: 1.8, blood: { 'A+': 7, 'A-': 3, 'B+': 6, 'B-': 2, 'AB+': 4, 'AB-': 1, 'O+': 9, 'O-': 4 }, prefix: 'LMC' },
  };
  const result = {};
  for (const k of [1, 2, 3]) {
    const { hospital, hospitalAdmin, pharmacists, bloodStaff } = H[k];
    console.log(`Seeding ${hospital.name}...`);
    result[k] = await runWithHospital(hospital._id, async () => {
      const ph = await seedPharmacy({ pharmacists, hospitalAdmin }, profiles[k]);
      const bl = await seedBlood(profiles[k].prefix, profiles[k].blood, bloodStaff[0]._id);
      return { ...ph, blood: bl };
    });
  }

  // Hospital 5 (Sterling Hospital): comprehensive demo dataset
  console.log(`Seeding ${H[5].hospital.name} with comprehensive clinical catalogue & exchange requests...`);
  result[5] = await seedSterlingHospital(H[5], { allHospitals: H });

  // ---- hospital 1: pending work for every role (disposals, count, tasks) ----
  const h1 = H[1];
  await runWithHospital(h1.hospital._id, async () => {
    const batch = (no) => Batch.findOne({ batchNumber: no }).populate('medicine', 'name');
    const [cip, ibu, amx] = await Promise.all([batch('CIP-1'), batch('IBU-01'), batch('AMX-1')]);
    await Disposal.insertMany([
      { kind: 'medicine', reason: 'expired', batch: cip._id, medicine: cip.medicine._id, medicineName: cip.medicine.name, batchNumber: cip.batchNumber, quantity: cip.quantity, valueAtCost: round2(cip.quantity * cip.purchasePrice), reportedBy: h1.pharmacists[0]._id, note: 'Expired 25 days ago' },
      { kind: 'medicine', reason: 'damaged', batch: ibu._id, medicine: ibu.medicine._id, medicineName: ibu.medicine.name, batchNumber: ibu.batchNumber, quantity: 4, valueAtCost: round2(4 * ibu.purchasePrice), reportedBy: h1.pharmacists[1]._id, note: 'Strips water damaged' },
      // history (already approved) for the wastage report
      { kind: 'medicine', reason: 'expired', batch: amx._id, medicine: amx.medicine._id, medicineName: amx.medicine.name, batchNumber: 'AMX-0', quantity: 12, valueAtCost: 720, reportedBy: h1.pharmacists[0]._id, status: 'approved', decidedBy: h1.hospitalAdmin._id, decidedAt: ago(35), createdAt: ago(36) },
      { kind: 'medicine', reason: 'damaged', batch: ibu._id, medicine: ibu.medicine._id, medicineName: ibu.medicine.name, batchNumber: 'IBU-00', quantity: 6, valueAtCost: 160, reportedBy: h1.pharmacists[0]._id, status: 'approved', decidedBy: h1.hospitalAdmin._id, decidedAt: ago(14), createdAt: ago(15) },
    ]);
    const sheet = await Batch.find({ quantity: { $gt: 0 } }).populate('medicine', 'name').limit(5).lean();
    const lines = sheet.map((b, i) => ({ batch: b._id, medicineName: b.medicine.name, batchNumber: b.batchNumber, systemQty: b.quantity, countedQty: i === 1 ? b.quantity - 2 : b.quantity, variance: i === 1 ? -2 : 0 }));
    await StockCount.create({ kind: 'medicine', countedBy: h1.pharmacists[0]._id, lines, note: 'Rack R1 weekly count', totals: { systemQty: lines.reduce((s, l) => s + l.systemQty, 0), countedQty: lines.reduce((s, l) => s + l.countedQty, 0), variance: -2, linesWithVariance: 1 } });
    await StockCount.create({ kind: 'medicine', countedBy: h1.pharmacists[1]._id, lines: lines.slice(0, 2).map((l) => ({ ...l, countedQty: l.systemQty, variance: 0 })), status: 'reviewed', reviewedBy: h1.hospitalAdmin._id, reviewedAt: ago(6), reviewNote: 'OK', totals: { systemQty: 0, countedQty: 0, variance: 0, linesWithVariance: 0 }, createdAt: ago(7) });
    await Task.insertMany([
      { title: 'Monthly physical count of analgesics rack', kind: 'stock_count', priority: 'normal', dueDate: ago(-3), assignedTo: h1.pharmacists[0]._id, assignedBy: h1.hospitalAdmin._id, description: 'Count racks R1-A to R1-D and submit the count.' },
      { title: 'Check all near-expiry batches and report disposals', kind: 'expiry_check', priority: 'high', dueDate: ago(-1), assignedTo: h1.pharmacists[1]._id, assignedBy: h1.hospitalAdmin._id },
      { title: 'Verify screening records of new blood units', kind: 'verification', priority: 'high', dueDate: ago(-1), assignedTo: h1.bloodStaff[0]._id, assignedBy: h1.hospitalAdmin._id },
      { title: 'Weekly fridge temperature log check', kind: 'general', priority: 'low', status: 'done', completedAt: ago(2), assignedTo: h1.bloodStaff[0]._id, assignedBy: h1.hospitalAdmin._id },
    ]);
  });

  // ---- requests between hospitals ----
  const donorMed = (k, name) => unscoped(() => Medicine.findOne({ hospital: H[k].hospital._id, name }).populate('category', 'name').lean());
  const snap = (m, quantity) => ({ donorMedicine: m._id, name: m.name, genericName: m.genericName, strength: m.strength, dosageForm: m.dosageForm, unit: m.unit, manufacturer: m.manufacturer, categoryName: m.category?.name, mrp: m.mrp, gstPercent: m.gstPercent, quantity });
  const tl = (u, hospital, status, action, at, note) => ({ status, action, by: u._id, byName: u.name, role: u.role, hospital: hospital._id, note, at });
  const reqs = [];
  let seq = 0;
  const mk = (doc) => { seq++; reqs.push({ requestNumber: `REQ-${String(seq).padStart(6, '0')}`, ...doc }); };
  const azi = await donorMed(2, 'Azithromycin');
  const para = await donorMed(1, 'Paracetamol');
  const cef = await donorMed(3, 'Cefixime');
  const dolo = await donorMed(2, 'Dolo');
  const a = H[1], b = H[2], c = H[3], sth = H[5];
  mk({ type: 'medicine', fromHospital: a.hospital._id, toHospital: b.hospital._id, urgency: 'urgent', status: 'pending', createdBy: a.pharmacists[0]._id, medicine: snap(azi, 20), note: 'Stock almost finished',
    timeline: [tl(a.pharmacists[0], a.hospital, 'pending', 'created', ago(0.2), 'Stock almost finished')] });
  mk({ type: 'medicine', fromHospital: c.hospital._id, toHospital: a.hospital._id, urgency: 'routine', status: 'pending', createdBy: c.pharmacists[0]._id, medicine: snap(para, 40),
    timeline: [tl(c.pharmacists[0], c.hospital, 'pending', 'created', ago(2))] }); // overdue example
  mk({ type: 'medicine', fromHospital: a.hospital._id, toHospital: c.hospital._id, urgency: 'routine', status: 'accepted', createdBy: a.pharmacists[1]._id, medicine: snap(cef, 15), approvedQuantity: 15, approvedBy: c.hospitalAdmin._id, approvedAt: ago(0.5),
    staffResponse: { decision: 'can_fulfill', offeredQuantity: 15, by: c.pharmacists[0]._id, at: ago(0.7) },
    timeline: [tl(a.pharmacists[1], a.hospital, 'pending', 'created', ago(1)), tl(c.pharmacists[0], c.hospital, 'pending', 'staff_response', ago(0.7), 'can_fulfill (15)'), tl(c.hospitalAdmin, c.hospital, 'accepted', 'approved', ago(0.5))] });
  mk({ type: 'medicine', fromHospital: a.hospital._id, toHospital: b.hospital._id, urgency: 'routine', status: 'received', createdBy: a.pharmacists[0]._id, medicine: snap(dolo, 30), approvedQuantity: 30, approvedBy: b.hospitalAdmin._id, approvedAt: ago(9),
    dispatch: { by: b.pharmacists[0]._id, at: ago(8), lines: [{ batchNumber: 'DOL-6501', quantity: 30, expiryDate: ago(-150), purchasePrice: 22, mrp: 32 }] }, received: { by: a.pharmacists[0]._id, at: ago(7) },
    timeline: [tl(a.pharmacists[0], a.hospital, 'pending', 'created', ago(10)), tl(b.hospitalAdmin, b.hospital, 'accepted', 'approved', ago(9)), tl(b.pharmacists[0], b.hospital, 'dispatched', 'dispatched', ago(8)), tl(a.pharmacists[0], a.hospital, 'received', 'received', ago(7))] });
  mk({ type: 'blood', fromHospital: a.hospital._id, toHospital: b.hospital._id, urgency: 'emergency', status: 'pending', createdBy: a.bloodStaff[0]._id, blood: { bloodGroup: 'O-', component: 'Packed Red Cells', units: 2 }, note: 'Trauma case in ER',
    timeline: [tl(a.bloodStaff[0], a.hospital, 'pending', 'created', ago(0.1), 'Trauma case in ER')] });
  mk({ type: 'blood', fromHospital: c.hospital._id, toHospital: a.hospital._id, urgency: 'urgent', status: 'pending', createdBy: c.bloodStaff[0]._id, blood: { bloodGroup: 'B+', component: 'Whole Blood', units: 2 },
    timeline: [tl(c.bloodStaff[0], c.hospital, 'pending', 'created', ago(0.3))] });
  if (sth) {
    const amxSth = await donorMed(5, 'Amoxicillin');
    if (amxSth) {
      mk({
        type: 'medicine',
        fromHospital: sth.hospital._id,
        toHospital: a.hospital._id,
        urgency: 'urgent',
        status: 'pending',
        createdBy: sth.pharmacists[0]._id,
        medicine: snap(amxSth, 20),
        note: 'Sterling Hospital emergency ward stock request',
        timeline: [tl(sth.pharmacists[0], sth.hospital, 'pending', 'created', ago(0.2), 'Sterling Hospital emergency ward stock request')],
      });
    }
  }
  await TransferRequest.insertMany(reqs);
  await SystemSetting.updateOne({ key: 'system' }, { requestSeq: seq });
  await Notification.insertMany([
    { hospital: b.hospital._id, audience: ['hospital_admin', 'pharmacist'], type: 'request', severity: 'critical', title: 'New urgent medicine request REQ-000001', message: 'Shree Sai Multispecialty Hospital needs 20 x Azithromycin.', link: '/requests' },
    { hospital: b.hospital._id, audience: ['hospital_admin', 'blood_bank_staff'], type: 'request', severity: 'critical', title: 'New emergency blood request REQ-000005', message: 'Shree Sai Multispecialty Hospital needs 2 unit(s) O- Packed Red Cells.', link: '/requests' },
    { hospital: a.hospital._id, audience: ['hospital_admin', 'pharmacist'], type: 'request', severity: 'info', title: 'New medicine request REQ-000002', message: 'Lifeline Medical Centre needs 40 x Paracetamol.', link: '/requests' },
    { hospital: a.hospital._id, audience: ['hospital_admin'], type: 'disposal', severity: 'warning', title: 'Disposal approval needed: Ciprofloxacin', message: 'Reported as expired by Priya Nair.', link: '/approvals' },
    { hospital: sth.hospital._id, audience: ['hospital_admin', 'pharmacist'], type: 'near_expiry', severity: 'warning', title: 'Sterling Hospital Stock Review', message: 'Review near-expiry batches and physical count variance.', link: '/medicines' },
  ]);

  // ---- a little audit history ----
  const au = [];
  const log = (u, hospital, action, summary, daysAgo, entity) => au.push({ user: u._id, userName: u.name, role: u.role, hospital: hospital?._id, action, entity, summary, createdAt: ago(daysAgo) });
  for (const k of [1, 2, 3, 5]) {
    const x = H[k];
    log(x.hospitalAdmin, x.hospital, 'auth.login', `${x.hospitalAdmin.name} logged in`, 3 + k, 'User');
    log(x.pharmacists[0], x.hospital, 'stock.in', 'Stock in: 100 x Paracetamol (batch PCM-B207)', 5 + k, 'Batch');
    log(x.bloodStaff[0], x.hospital, 'blood.create', 'Blood unit added', 2 + k, 'BloodUnit');
    log(x.hospitalAdmin, x.hospital, 'user.create', `Created pharmacist account for ${x.pharmacists[0].name}`, 30 + k, 'User');
  }
  const sa = await User.findOne({ role: ROLES.SUPER_ADMIN });
  for (const k of [1, 2, 3, 5]) log(sa, H[k].hospital, 'hospital.approved', `Hospital ${H[k].hospital.name} approved`, 200 - k, 'Hospital');
  log(a.pharmacists[0], a.hospital, 'request.create', 'REQ-000001: asked City Care Hospital for 20 x Azithromycin', 0.2, 'TransferRequest');
  log(b.hospitalAdmin, b.hospital, 'request.approve', 'REQ-000004 approved (30 of 30)', 9, 'TransferRequest');
  await AuditLog.insertMany(au);

  await scanAlerts({ sendEmails: false });
  console.log('\nSeed complete.');
  for (const k of [1, 2, 3]) console.log(`  ${H[k].hospital.name}: ${result[k].medDocs.length} medicines, ${result[k].sales} sales, ${result[k].blood.length} blood units`);
  console.log(`  ${H[5].hospital.name}: ${result[5].medicines} medicines, ${result[5].batches} batches, ${result[5].bloodUnits} blood units, ${result[5].listings} listings`);
  console.log(`  Requests: ${seq}, Notifications: ${await Notification.countDocuments()}`);
  console.log(`
Login (password in brackets):
  Super Admin     : superadmin@medstock.com (Super@123)
  Sterling Hospital Demo:
    Hospital Admin: bharadkashyap5@gmail.com (Admin@123)  - Sterling Hospital, Rajkot
    Pharmacist    : dp6045463@gmail.com (Admin@123)     - Sterling Hospital, Rajkot
    Blood Bank    : blood.sterling@medstock.com (Admin@123)
  Shree Sai Admin : admin@medstock.com (Admin@123)       - Shree Sai Multispecialty Hospital, Rajkot
  Pharmacists     : staff@medstock.com / rahul@medstock.com (Staff@123)
  Blood Bank Staff: blood@medstock.com (Blood@123)
  Other hospitals : admin2 / pharma2 / blood2 @medstock.com (City Care, Ahmedabad), admin3 / pharma3 / blood3 (Lifeline, Surat)
  Pending hospital: admin4@medstock.com (Admin@123) - cannot log in until the Super Admin approves Green Cross Clinic
`);
  await mongoose.disconnect();
}

run().catch((e) => { console.error(e); process.exit(1); });
