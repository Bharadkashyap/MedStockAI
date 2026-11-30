// Comprehensive realistic demo dataset and seed logic for Sterling Hospital (STH-RJK, Rajkot).
// Covers all required hospital clinical categories, multiple batches, stock reconciliation,
// blood bank (all 8 blood groups), disposals, emergency exchange listings & requests,
// inter-hospital requests, tasks, and audit history.
import mongoose from 'mongoose';
import Category from '../models/Category.js';
import Supplier from '../models/Supplier.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import Sale from '../models/Sale.js';
import StockMovement from '../models/StockMovement.js';
import BloodUnit, { BLOOD_GROUPS, SHELF_LIFE } from '../models/BloodUnit.js';
import TransferRequest from '../models/TransferRequest.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import ResourceReservation from '../models/ResourceReservation.js';
import Disposal from '../models/Disposal.js';
import StockCount from '../models/StockCount.js';
import Task from '../models/Task.js';
import AuditLog from '../models/AuditLog.js';
import Setting from '../models/Setting.js';
import Counter from '../models/Counter.js';
import Notification from '../models/Notification.js';
import { DAY, round2 } from './helpers.js';
import { formatNumber, getSettings, scanAlerts } from './inventory.js';
import { runWithHospital, unscoped } from '../lib/tenant.js';

const now = new Date();
const ago = (days) => new Date(now.getTime() - days * DAY);
const later = (days) => new Date(now.getTime() + days * DAY);

export const STERLING_CATEGORIES = [
  { name: 'Pain Relief & Analgesics', description: 'Pain management, antipyretics and anti-inflammatory medications' },
  { name: 'Antibiotics & Anti-infectives', description: 'Broad-spectrum and targeted antibacterial and anti-infective agents' },
  { name: 'Antidiabetic & Endocrinology', description: 'Oral hypoglycemics, insulins and endocrine regulation drugs' },
  { name: 'Cardiovascular & Antihypertensive', description: 'Antihypertensives, statins, antiplatelet and cardiac medications' },
  { name: 'Respiratory & Pulmonology', description: 'Bronchodilators, inhalers, corticosteroids and anti-allergic preparations' },
  { name: 'Gastrointestinal & Hepatology', description: 'Proton pump inhibitors, antiemetics, antacids and GI motility drugs' },
  { name: 'Emergency & Critical Care', description: 'Resuscitation drugs, inotropes, vasopressors and emergency steroids' },
  { name: 'IV Fluids & Electrolytes', description: 'Intravenous solutions, rehydration fluids and concentrated electrolytes' },
  { name: 'Vitamins, Minerals & Supplements', description: 'Therapeutic vitamins, mineral supplements and hematinics' },
  { name: 'Dermatology & Topicals', description: 'Antibiotic creams, burn dressings, soothing lotions and corticosteroids' },
  { name: 'Ophthalmic & ENT Preparations', description: 'Sterile ophthalmic solutions, ear drops and nasal formulations' },
  { name: 'Antiseptics & Disinfectants', description: 'Surgical scrubs, topical antiseptics and hospital sanitizing solutions' },
  { name: 'Medical Devices & Consumables', description: 'Surgical gloves, IV cannulas, disposable syringes and sterile dressings' },
];

export const STERLING_SUPPLIERS = [
  { name: 'Sterling Pharma Distributors', contactPerson: 'Mahesh Sanghvi', phone: '0281-2441122', email: 'orders@sterlingpharma.example', address: '150 Feet Ring Road, Rajkot', gstNumber: '24AAACS1122A1Z4', drugLicense: 'GJ-RJT-20-4101', leadTimeDays: 2 },
  { name: 'Saurashtra Medical Agencies', contactPerson: 'Bhavesh Joshi', phone: '0281-2553344', email: 'sales@saurashtramed.example', address: 'Dhebar Road, Rajkot', gstNumber: '24AAACS3344B1Z9', drugLicense: 'GJ-RJT-20-4102', leadTimeDays: 3 },
  { name: 'Apex Healthcare Logistics', contactPerson: 'Dharmesh Shah', phone: '079-2665544', email: 'supply@apexhealth.example', address: 'Changodar GIDC, Ahmedabad', gstNumber: '24AAACA5544C1Z1', drugLicense: 'GJ-AMD-20-8821', leadTimeDays: 4 },
  { name: 'LifeCare Critical Supplies', contactPerson: 'Sunil Rao', phone: '0261-2776655', email: 'contact@lifecaresupplies.example', address: 'Udhna Magdalla Road, Surat', gstNumber: '24AAACL6655D1Z7', drugLicense: 'GJ-SRT-20-7714', leadTimeDays: 3 },
];

// Catalogue of 40 hospital medicines across all 13 categories.
// Each medicine includes realistic clinical metadata and multiple batches demonstrating:
// - Healthy available stock
// - Low stock
// - Near expiry
// - Expired batches (blocked from dispensing)
export const STERLING_MEDICINES = [
  // 1. Pain Relief & Analgesics
  {
    name: 'Paracetamol 500mg Tablets',
    genericName: 'Paracetamol',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Tablet',
    strength: '500 mg',
    unit: 'strip',
    mrp: 22,
    gstPercent: 12,
    reorderLevel: 60,
    manufacturer: 'Cipla Ltd',
    rack: 'R1-A',
    prescriptionRequired: false,
    barcode: 'STH-BAR-001',
    description: 'First-line analgesic and antipyretic for mild to moderate pain and fever.',
    batches: [
      { batchNumber: 'STH-PCM-101', expDays: 320, qty: 150, recvDaysAgo: 60, purchasePrice: 15.5 },
      { batchNumber: 'STH-PCM-102', expDays: 480, qty: 200, recvDaysAgo: 15, purchasePrice: 16.0 },
    ],
  },
  {
    name: 'Dolo 650mg Tablets',
    genericName: 'Paracetamol',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Tablet',
    strength: '650 mg',
    unit: 'strip',
    mrp: 34,
    gstPercent: 12,
    reorderLevel: 50,
    manufacturer: 'Micro Labs Ltd',
    rack: 'R1-B',
    prescriptionRequired: false,
    barcode: 'STH-BAR-002',
    description: 'Higher strength paracetamol for sustained antipyretic action and postoperative pain.',
    batches: [
      { batchNumber: 'STH-DOL-201', expDays: 260, qty: 140, recvDaysAgo: 45, purchasePrice: 24.0 },
    ],
  },
  {
    name: 'Ibuprofen 400mg Tablets',
    genericName: 'Ibuprofen',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Tablet',
    strength: '400 mg',
    unit: 'strip',
    mrp: 42,
    gstPercent: 12,
    reorderLevel: 35,
    manufacturer: 'Abbott Healthcare',
    rack: 'R1-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-003',
    description: 'NSAID indicated for acute musculoskeletal pain, inflammatory arthritis, and swelling.',
    batches: [
      { batchNumber: 'STH-IBU-301', expDays: 210, qty: 90, recvDaysAgo: 70, purchasePrice: 29.5 },
    ],
  },
  {
    name: 'Tramadol 50mg/ml Injection',
    genericName: 'Tramadol Hydrochloride',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Injection',
    strength: '50 mg/ml 2ml',
    unit: 'vial',
    mrp: 68,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Sun Pharma',
    rack: 'R1-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-004',
    description: 'Centrally acting opioid analgesic for moderate to severe acute postoperative pain.',
    batches: [
      { batchNumber: 'STH-TRM-401', expDays: 340, qty: 65, recvDaysAgo: 30, purchasePrice: 48.0 },
    ],
  },
  {
    name: 'Diclofenac Sodium 75mg/3ml Injection',
    genericName: 'Diclofenac Sodium',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Injection',
    strength: '75 mg/3ml',
    unit: 'vial',
    mrp: 45,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Novartis India',
    rack: 'R1-E',
    prescriptionRequired: true,
    barcode: 'STH-BAR-005',
    description: 'Injectable NSAID for acute biliary and renal colic and severe surgical trauma pain.',
    batches: [
      { batchNumber: 'STH-DIC-501', expDays: 195, qty: 85, recvDaysAgo: 50, purchasePrice: 31.0 },
    ],
  },
  {
    name: 'Volini Gel 30g',
    genericName: 'Diclofenac Diethylamine',
    categoryName: 'Pain Relief & Analgesics',
    dosageForm: 'Ointment',
    strength: '30 g',
    unit: 'tube',
    mrp: 95,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'Sun Pharma',
    rack: 'R1-F',
    prescriptionRequired: false,
    barcode: 'STH-BAR-006',
    description: 'Topical pain relief gel for sprains, muscle spasms, joint stiffness, and backache.',
    batches: [
      { batchNumber: 'STH-VOL-601', expDays: 380, qty: 45, recvDaysAgo: 40, purchasePrice: 68.0 },
    ],
  },

  // 2. Antibiotics & Anti-infectives
  {
    name: 'Augmentin 625mg Tablets',
    genericName: 'Amoxicillin + Potassium Clavulanate',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Tablet',
    strength: '500mg+125mg',
    unit: 'strip',
    mrp: 215,
    gstPercent: 12,
    reorderLevel: 35,
    manufacturer: 'GSK Pharmaceuticals',
    rack: 'R2-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-007',
    description: 'Potent beta-lactamase resistant penicillin for bacterial respiratory and skin infections.',
    batches: [
      { batchNumber: 'STH-AUG-101', expDays: 250, qty: 80, recvDaysAgo: 55, purchasePrice: 155.0 },
      { batchNumber: 'STH-AUG-102', expDays: 420, qty: 100, recvDaysAgo: 10, purchasePrice: 158.0 },
    ],
  },
  {
    name: 'Azithromycin 500mg Tablets',
    genericName: 'Azithromycin',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Tablet',
    strength: '500 mg',
    unit: 'strip',
    mrp: 128,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Cipla Ltd',
    rack: 'R2-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-008',
    description: 'Macrolide antibiotic active against upper and lower atypical respiratory pathogens.',
    batches: [
      { batchNumber: 'STH-AZI-201', expDays: 280, qty: 60, recvDaysAgo: 35, purchasePrice: 90.0 },
    ],
  },
  {
    name: 'Ceftriaxone 1g Injection',
    genericName: 'Ceftriaxone Sodium',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Injection',
    strength: '1 g',
    unit: 'vial',
    mrp: 115,
    gstPercent: 12,
    reorderLevel: 40,
    manufacturer: 'Alkem Laboratories',
    rack: 'R2-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-009',
    description: 'Third-generation cephalosporin for severe hospital-acquired sepsis, meningitis, and pneumonia.',
    batches: [
      // Near-expiry alert batch for testing (expiring in 18 days)
      { batchNumber: 'STH-CEF-NE', expDays: 18, qty: 20, recvDaysAgo: 320, purchasePrice: 78.0 },
      { batchNumber: 'STH-CEF-OK', expDays: 310, qty: 85, recvDaysAgo: 20, purchasePrice: 82.0 },
    ],
  },
  {
    name: 'Ciprofloxacin 500mg Tablets',
    genericName: 'Ciprofloxacin',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Tablet',
    strength: '500 mg',
    unit: 'strip',
    mrp: 78,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Zydus Cadila',
    rack: 'R2-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-010',
    description: 'Fluoroquinolone for complicated urinary tract and intra-abdominal infections.',
    batches: [
      // Expired alert batch for testing (expired 15 days ago, blocked from dispensing)
      { batchNumber: 'STH-CIP-EXP', expDays: -15, qty: 25, recvDaysAgo: 380, purchasePrice: 52.0 },
      { batchNumber: 'STH-CIP-OK', expDays: 230, qty: 50, recvDaysAgo: 30, purchasePrice: 54.0 },
    ],
  },
  {
    name: 'Meropenem 1g Injection',
    genericName: 'Meropenem',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Injection',
    strength: '1 g',
    unit: 'vial',
    mrp: 980,
    gstPercent: 12,
    reorderLevel: 15, // Reorder 15
    manufacturer: 'AstraZeneca Pharma',
    rack: 'R2-E',
    prescriptionRequired: true,
    barcode: 'STH-BAR-011',
    description: 'Ultra-broad spectrum carbapenem reserve antibiotic for multi-drug resistant ICU sepsis.',
    batches: [
      // Low-stock medicine test (only 4 vials remaining, reorder level is 15)
      { batchNumber: 'STH-MER-LOW', expDays: 190, qty: 4, recvDaysAgo: 60, purchasePrice: 720.0 },
    ],
  },
  {
    name: 'Pipzo 4.5g Injection',
    genericName: 'Piperacillin + Tazobactam',
    categoryName: 'Antibiotics & Anti-infectives',
    dosageForm: 'Injection',
    strength: '4.5 g',
    unit: 'vial',
    mrp: 495,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Lupin Ltd',
    rack: 'R2-F',
    prescriptionRequired: true,
    barcode: 'STH-BAR-012',
    description: 'Antipseudomonal penicillin combination for intensive care intra-abdominal infections.',
    batches: [
      { batchNumber: 'STH-PIP-601', expDays: 330, qty: 38, recvDaysAgo: 25, purchasePrice: 360.0 },
    ],
  },

  // 3. Antidiabetic & Endocrinology
  {
    name: 'Glycomet 500mg Tablets',
    genericName: 'Metformin Hydrochloride',
    categoryName: 'Antidiabetic & Endocrinology',
    dosageForm: 'Tablet',
    strength: '500 mg',
    unit: 'strip',
    mrp: 38,
    gstPercent: 12,
    reorderLevel: 50,
    manufacturer: 'USV Private Ltd',
    rack: 'R3-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-013',
    description: 'First-line biguanide oral hypoglycemic agent for glycemic control in type-2 diabetes mellitus.',
    batches: [
      { batchNumber: 'STH-GLY-101', expDays: 290, qty: 130, recvDaysAgo: 45, purchasePrice: 26.0 },
    ],
  },
  {
    name: 'Amaryl 2mg Tablets',
    genericName: 'Glimepiride',
    categoryName: 'Antidiabetic & Endocrinology',
    dosageForm: 'Tablet',
    strength: '2 mg',
    unit: 'strip',
    mrp: 92,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Sanofi India',
    rack: 'R3-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-014',
    description: 'Second-generation sulfonylurea that stimulates pancreatic beta-cell insulin secretion.',
    batches: [
      { batchNumber: 'STH-AMR-201', expDays: 360, qty: 75, recvDaysAgo: 30, purchasePrice: 66.0 },
    ],
  },
  {
    name: 'Human Actrapid 40IU/ml',
    genericName: 'Regular Human Insulin',
    categoryName: 'Antidiabetic & Endocrinology',
    dosageForm: 'Injection',
    strength: '40 IU/ml 10ml',
    unit: 'vial',
    mrp: 188,
    gstPercent: 5,
    reorderLevel: 15,
    manufacturer: 'Novo Nordisk',
    rack: 'R3-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-015',
    description: 'Short-acting regular human insulin for perioperative glycemic stabilization and DKA.',
    batches: [
      { batchNumber: 'STH-ACT-301', expDays: 140, qty: 28, recvDaysAgo: 40, purchasePrice: 145.0 },
    ],
  },
  {
    name: 'Lantus SoloStar 100IU/ml',
    genericName: 'Insulin Glargine',
    categoryName: 'Antidiabetic & Endocrinology',
    dosageForm: 'Injection',
    strength: '100 IU/ml',
    unit: 'vial',
    mrp: 690,
    gstPercent: 5,
    reorderLevel: 8, // Reorder 8
    manufacturer: 'Sanofi Healthcare',
    rack: 'R3-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-016',
    description: 'Peakless 24-hour basal insulin analogue providing round-the-clock glycemic management.',
    batches: [
      // Low-stock test (only 3 vials remaining, reorder level is 8)
      { batchNumber: 'STH-LAN-LOW', expDays: 210, qty: 3, recvDaysAgo: 65, purchasePrice: 540.0 },
    ],
  },

  // 4. Cardiovascular & Antihypertensive
  {
    name: 'Amlong 5mg Tablets',
    genericName: 'Amlodipine Besylate',
    categoryName: 'Cardiovascular & Antihypertensive',
    dosageForm: 'Tablet',
    strength: '5 mg',
    unit: 'strip',
    mrp: 46,
    gstPercent: 12,
    reorderLevel: 40,
    manufacturer: 'Micro Labs Ltd',
    rack: 'R4-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-017',
    description: 'Dihydropyridine calcium channel blocker for systemic arterial hypertension and angina pectoris.',
    batches: [
      { batchNumber: 'STH-AML-101', expDays: 310, qty: 160, recvDaysAgo: 50, purchasePrice: 32.0 },
    ],
  },
  {
    name: 'Lipitor 10mg Tablets',
    genericName: 'Atorvastatin Calcium',
    categoryName: 'Cardiovascular & Antihypertensive',
    dosageForm: 'Tablet',
    strength: '10 mg',
    unit: 'strip',
    mrp: 105,
    gstPercent: 12,
    reorderLevel: 35,
    manufacturer: 'Pfizer India',
    rack: 'R4-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-018',
    description: 'HMG-CoA reductase inhibitor for dyslipidemia and primary prevention of myocardial infarction.',
    batches: [
      { batchNumber: 'STH-LIP-201', expDays: 270, qty: 95, recvDaysAgo: 40, purchasePrice: 74.0 },
    ],
  },
  {
    name: 'Telma 40mg Tablets',
    genericName: 'Telmisartan',
    categoryName: 'Cardiovascular & Antihypertensive',
    dosageForm: 'Tablet',
    strength: '40 mg',
    unit: 'strip',
    mrp: 98,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Glenmark Pharma',
    rack: 'R4-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-019',
    description: 'Angiotensin II receptor antagonist providing renal protection and 24-hour blood pressure reduction.',
    batches: [
      { batchNumber: 'STH-TEL-301', expDays: 340, qty: 88, recvDaysAgo: 30, purchasePrice: 68.0 },
    ],
  },
  {
    name: 'Deplatt 75mg Tablets',
    genericName: 'Clopidogrel',
    categoryName: 'Cardiovascular & Antihypertensive',
    dosageForm: 'Tablet',
    strength: '75 mg',
    unit: 'strip',
    mrp: 85,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Torrent Pharmaceuticals',
    rack: 'R4-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-020',
    description: 'Antiplatelet agent inhibiting ADP-induced aggregation in acute coronary syndrome patients.',
    batches: [
      { batchNumber: 'STH-DEP-401', expDays: 380, qty: 70, recvDaysAgo: 25, purchasePrice: 59.0 },
    ],
  },

  // 5. Respiratory & Pulmonology
  {
    name: 'Asthalin Inhaler 100mcg',
    genericName: 'Salbutamol Sulphate',
    categoryName: 'Respiratory & Pulmonology',
    dosageForm: 'Inhaler',
    strength: '100 mcg',
    unit: 'pack',
    mrp: 182,
    gstPercent: 12,
    reorderLevel: 10,
    manufacturer: 'Cipla Ltd',
    rack: 'R5-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-021',
    description: 'Short-acting beta-2 agonist for immediate bronchospasm relief in asthma and COPD.',
    batches: [
      // Near-expiry alert batch (expiring in 26 days)
      { batchNumber: 'STH-AST-NE', expDays: 26, qty: 7, recvDaysAgo: 260, purchasePrice: 130.0 },
      { batchNumber: 'STH-AST-OK', expDays: 320, qty: 25, recvDaysAgo: 20, purchasePrice: 135.0 },
    ],
  },
  {
    name: 'Budecort Respules 0.5mg',
    genericName: 'Budesonide',
    categoryName: 'Respiratory & Pulmonology',
    dosageForm: 'Other',
    strength: '0.5 mg/2ml',
    unit: 'pack',
    mrp: 145,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'Cipla Ltd',
    rack: 'R5-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-022',
    description: 'Inhaled corticosteroid nebulizer suspension for bronchial inflammation and severe asthma exacerabations.',
    batches: [
      { batchNumber: 'STH-BUD-201', expDays: 240, qty: 45, recvDaysAgo: 35, purchasePrice: 102.0 },
    ],
  },
  {
    name: 'Montair LC Tablets',
    genericName: 'Montelukast + Levocetirizine',
    categoryName: 'Respiratory & Pulmonology',
    dosageForm: 'Tablet',
    strength: '10mg+5mg',
    unit: 'strip',
    mrp: 168,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Cipla Ltd',
    rack: 'R5-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-023',
    description: 'Dual leukotriene receptor and histamine H1 antagonist for allergic rhinitis and chronic bronchospasm.',
    batches: [
      { batchNumber: 'STH-MON-301', expDays: 330, qty: 75, recvDaysAgo: 40, purchasePrice: 118.0 },
    ],
  },
  {
    name: 'Deriphyllin Injection 2ml',
    genericName: 'Theophylline + Etophylline',
    categoryName: 'Respiratory & Pulmonology',
    dosageForm: 'Injection',
    strength: '2 ml',
    unit: 'vial',
    mrp: 26,
    gstPercent: 12,
    reorderLevel: 30, // Reorder 30
    manufacturer: 'Zydus Healthcare',
    rack: 'R5-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-024',
    description: 'Xanthine derivative intravenous bronchodilator for acute wheezing and severe asthmatic paroxysms.',
    batches: [
      // Low-stock test (only 6 vials remaining, reorder is 30)
      { batchNumber: 'STH-DER-LOW', expDays: 260, qty: 6, recvDaysAgo: 50, purchasePrice: 18.0 },
    ],
  },

  // 6. Gastrointestinal & Hepatology
  {
    name: 'Pan 40mg Tablets',
    genericName: 'Pantoprazole',
    categoryName: 'Gastrointestinal & Hepatology',
    dosageForm: 'Tablet',
    strength: '40 mg',
    unit: 'strip',
    mrp: 118,
    gstPercent: 12,
    reorderLevel: 40,
    manufacturer: 'Alkem Laboratories',
    rack: 'R6-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-025',
    description: 'Irreversible proton pump inhibitor for erosive GERD, peptic ulcer healing and stress ulcer prophylaxis.',
    batches: [
      // Near-expiry alert test (expiring in 22 days)
      { batchNumber: 'STH-PAN-NE', expDays: 22, qty: 35, recvDaysAgo: 310, purchasePrice: 82.0 },
      { batchNumber: 'STH-PAN-OK', expDays: 340, qty: 110, recvDaysAgo: 15, purchasePrice: 85.0 },
    ],
  },
  {
    name: 'Pantocid IV 40mg Injection',
    genericName: 'Pantoprazole Sodium',
    categoryName: 'Gastrointestinal & Hepatology',
    dosageForm: 'Injection',
    strength: '40 mg',
    unit: 'vial',
    mrp: 58,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Sun Pharma',
    rack: 'R6-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-026',
    description: 'Parenteral PPI for acute upper gastrointestinal bleeding and critically ill patients unable to tolerate oral intake.',
    batches: [
      { batchNumber: 'STH-PNI-201', expDays: 290, qty: 85, recvDaysAgo: 30, purchasePrice: 41.0 },
    ],
  },
  {
    name: 'Emeset 4mg Tablets',
    genericName: 'Ondansetron',
    categoryName: 'Gastrointestinal & Hepatology',
    dosageForm: 'Tablet',
    strength: '4 mg',
    unit: 'strip',
    mrp: 54,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Cipla Ltd',
    rack: 'R6-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-027',
    description: 'Selective 5-HT3 receptor antagonist antiemetic for chemotherapy-induced and postoperative nausea/vomiting.',
    batches: [
      { batchNumber: 'STH-EME-301', expDays: 350, qty: 70, recvDaysAgo: 45, purchasePrice: 38.0 },
    ],
  },
  {
    name: 'Electral ORS Powder 21.8g',
    genericName: 'Oral Rehydration Salts',
    categoryName: 'Gastrointestinal & Hepatology',
    dosageForm: 'Powder',
    strength: '21.8 g',
    unit: 'pack',
    mrp: 24,
    gstPercent: 5,
    reorderLevel: 50,
    manufacturer: 'FDC Ltd',
    rack: 'R6-D',
    prescriptionRequired: false,
    barcode: 'STH-BAR-028',
    description: 'WHO-formula oral rehydration powder for rapid electrolyte restoration in acute gastroenteritis.',
    batches: [
      { batchNumber: 'STH-ORS-401', expDays: 450, qty: 150, recvDaysAgo: 20, purchasePrice: 17.5 },
    ],
  },

  // 7. Emergency & Critical Care
  {
    name: 'Adrenaline Injection 1mg/ml',
    genericName: 'Epinephrine',
    categoryName: 'Emergency & Critical Care',
    dosageForm: 'Injection',
    strength: '1 mg/ml 1ml',
    unit: 'vial',
    mrp: 32,
    gstPercent: 12,
    reorderLevel: 20, // Reorder 20
    manufacturer: 'Neon Laboratories',
    rack: 'R7-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-029',
    description: 'Critical emergency vasopressor and inotrope for cardiac arrest, anaphylaxis, and profound septic shock.',
    batches: [
      // Low-stock test (only 5 vials in stock, reorder level is 20)
      { batchNumber: 'STH-ADR-LOW', expDays: 180, qty: 5, recvDaysAgo: 50, purchasePrice: 22.0 },
    ],
  },
  {
    name: 'Atropine Sulphate Injection 0.6mg/ml',
    genericName: 'Atropine Sulphate',
    categoryName: 'Emergency & Critical Care',
    dosageForm: 'Injection',
    strength: '0.6 mg/ml',
    unit: 'vial',
    mrp: 22,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Neon Laboratories',
    rack: 'R7-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-030',
    description: 'Anticholinergic agent for severe symptomatic sinus bradycardia and organophosphate poisoning antidote.',
    batches: [
      { batchNumber: 'STH-ATR-201', expDays: 280, qty: 50, recvDaysAgo: 40, purchasePrice: 15.0 },
    ],
  },
  {
    name: 'Noradrenaline Injection 2mg/ml',
    genericName: 'Norepinephrine Bitartrate',
    categoryName: 'Emergency & Critical Care',
    dosageForm: 'Injection',
    strength: '2 mg/ml 2ml',
    unit: 'vial',
    mrp: 145,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'Samarth Life Sciences',
    rack: 'R7-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-031',
    description: 'Potent alpha-1 peripheral vasoconstrictor for refractory vasodilatory and distributive septic shock.',
    batches: [
      { batchNumber: 'STH-NOR-301', expDays: 310, qty: 35, recvDaysAgo: 30, purchasePrice: 105.0 },
    ],
  },
  {
    name: 'Lasix Injection 20mg/2ml',
    genericName: 'Furosemide',
    categoryName: 'Emergency & Critical Care',
    dosageForm: 'Injection',
    strength: '20 mg/2ml',
    unit: 'vial',
    mrp: 28,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Sanofi India',
    rack: 'R7-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-032',
    description: 'High-ceiling loop diuretic for acute pulmonary edema, congestive heart failure and hypertensive emergency.',
    batches: [
      { batchNumber: 'STH-LSX-401', expDays: 240, qty: 75, recvDaysAgo: 35, purchasePrice: 19.5 },
    ],
  },
  {
    name: 'Hydrocort 100mg Injection',
    genericName: 'Hydrocortisone Sodium Succinate',
    categoryName: 'Emergency & Critical Care',
    dosageForm: 'Injection',
    strength: '100 mg',
    unit: 'vial',
    mrp: 88,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Abbott Healthcare',
    rack: 'R7-E',
    prescriptionRequired: true,
    barcode: 'STH-BAR-033',
    description: 'Intravenous glucocorticoid for acute adrenal crisis, severe status asthmaticus and anaphylactic shock.',
    batches: [
      { batchNumber: 'STH-HYD-501', expDays: 360, qty: 60, recvDaysAgo: 25, purchasePrice: 62.0 },
    ],
  },

  // 8. IV Fluids & Electrolytes
  {
    name: 'Normal Saline 0.9% 500ml',
    genericName: 'Sodium Chloride 0.9% w/v',
    categoryName: 'IV Fluids & Electrolytes',
    dosageForm: 'Other',
    strength: '500 ml',
    unit: 'bottle',
    mrp: 55,
    gstPercent: 12,
    reorderLevel: 100,
    manufacturer: 'Otsuka Pharmaceutical',
    rack: 'R8-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-034',
    description: 'Isotonic crystalloid fluid for intravascular volume resuscitation, perioperative hydration and drug dilution.',
    batches: [
      // Healthy large stock
      { batchNumber: 'STH-NS-101', expDays: 450, qty: 220, recvDaysAgo: 40, purchasePrice: 38.0 },
      // Expired batch test (expired 25 days ago, quarantined/blocked from use)
      { batchNumber: 'STH-NS-EXP', expDays: -25, qty: 18, recvDaysAgo: 400, purchasePrice: 36.0 },
    ],
  },
  {
    name: 'Ringer Lactate Solution 500ml',
    genericName: 'Compound Sodium Lactate',
    categoryName: 'IV Fluids & Electrolytes',
    dosageForm: 'Other',
    strength: '500 ml',
    unit: 'bottle',
    mrp: 62,
    gstPercent: 12,
    reorderLevel: 80,
    manufacturer: 'Baxter India',
    rack: 'R8-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-035',
    description: 'Physiologically balanced crystalloid replacement for severe metabolic acidosis and major surgical blood loss.',
    batches: [
      { batchNumber: 'STH-RL-201', expDays: 400, qty: 160, recvDaysAgo: 30, purchasePrice: 44.0 },
    ],
  },
  {
    name: 'Dextrose 5% 500ml',
    genericName: 'Dextrose 5% w/v',
    categoryName: 'IV Fluids & Electrolytes',
    dosageForm: 'Other',
    strength: '500 ml',
    unit: 'bottle',
    mrp: 50,
    gstPercent: 12,
    reorderLevel: 60,
    manufacturer: 'Fresenius Kabi',
    rack: 'R8-C',
    prescriptionRequired: true,
    barcode: 'STH-BAR-036',
    description: 'Parenteral carbohydrate and free water replenisher for maintenance hydration and acute hypoglycemia.',
    batches: [
      { batchNumber: 'STH-D5-301', expDays: 380, qty: 110, recvDaysAgo: 25, purchasePrice: 35.0 },
    ],
  },
  {
    name: 'Potassium Chloride 15% Injection',
    genericName: 'Potassium Chloride 15% w/v',
    categoryName: 'IV Fluids & Electrolytes',
    dosageForm: 'Injection',
    strength: '15% 10ml',
    unit: 'vial',
    mrp: 42,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Neon Laboratories',
    rack: 'R8-D',
    prescriptionRequired: true,
    barcode: 'STH-BAR-037',
    description: 'High-alert concentrated intravenous electrolyte for severe hypokalemia (MUST be diluted prior to infusion).',
    batches: [
      { batchNumber: 'STH-KCL-401', expDays: 320, qty: 65, recvDaysAgo: 45, purchasePrice: 28.0 },
    ],
  },

  // 9. Vitamins, Minerals & Supplements
  {
    name: 'Calcirol 60K Capsules',
    genericName: 'Cholecalciferol',
    categoryName: 'Vitamins, Minerals & Supplements',
    dosageForm: 'Capsule',
    strength: '60000 IU',
    unit: 'strip',
    mrp: 155,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Cadila Pharmaceuticals',
    rack: 'R9-A',
    prescriptionRequired: false,
    barcode: 'STH-BAR-038',
    description: 'High-potency weekly vitamin D3 supplement for osteoporosis prevention and severe hypocalcemia.',
    batches: [
      { batchNumber: 'STH-CAL-101', expDays: 270, qty: 80, recvDaysAgo: 50, purchasePrice: 110.0 },
    ],
  },
  {
    name: 'Becosules Z Capsules',
    genericName: 'Vitamin B-Complex + Zinc + Vitamin C',
    categoryName: 'Vitamins, Minerals & Supplements',
    dosageForm: 'Capsule',
    strength: 'B-Complex',
    unit: 'strip',
    mrp: 48,
    gstPercent: 12,
    reorderLevel: 40,
    manufacturer: 'Pfizer India',
    rack: 'R9-B',
    prescriptionRequired: false,
    barcode: 'STH-BAR-039',
    description: 'Therapeutic nutritional formulation for surgical wound healing, glossitis, and stomatitis.',
    batches: [
      { batchNumber: 'STH-BEC-201', expDays: 340, qty: 140, recvDaysAgo: 30, purchasePrice: 34.0 },
    ],
  },

  // 10. Dermatology & Topicals
  {
    name: 'Silverex Ionic Gel 50g',
    genericName: 'Silver Sulfadiazine + Chlorhexidine',
    categoryName: 'Dermatology & Topicals',
    dosageForm: 'Ointment',
    strength: '50 g',
    unit: 'tube',
    mrp: 135,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'Cadila Pharmaceuticals',
    rack: 'R10-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-040',
    description: 'Broad-spectrum antibacterial burn wound gel preventing eschar colonization and infection.',
    batches: [
      // Expired alert test (expired 20 days ago)
      { batchNumber: 'STH-SIL-EXP', expDays: -20, qty: 12, recvDaysAgo: 390, purchasePrice: 94.0 },
      { batchNumber: 'STH-SIL-OK', expDays: 350, qty: 40, recvDaysAgo: 25, purchasePrice: 98.0 },
    ],
  },
  {
    name: 'Bactroban Ointment 15g',
    genericName: 'Mupirocin 2% w/w',
    categoryName: 'Dermatology & Topicals',
    dosageForm: 'Ointment',
    strength: '15 g',
    unit: 'tube',
    mrp: 145,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'GSK Pharmaceuticals',
    rack: 'R10-B',
    prescriptionRequired: true,
    barcode: 'STH-BAR-041',
    description: 'RNA synthetase inhibiting topical antibiotic for impetigo and MRSA skin colonizations.',
    batches: [
      { batchNumber: 'STH-BAC-201', expDays: 310, qty: 35, recvDaysAgo: 30, purchasePrice: 104.0 },
    ],
  },

  // 11. Ophthalmic & ENT Preparations
  {
    name: 'Ciplox Eye/Ear Drops 10ml',
    genericName: 'Ciprofloxacin 0.3% w/v',
    categoryName: 'Ophthalmic & ENT Preparations',
    dosageForm: 'Drops',
    strength: '10 ml',
    unit: 'bottle',
    mrp: 48,
    gstPercent: 12,
    reorderLevel: 25,
    manufacturer: 'Cipla Ltd',
    rack: 'R11-A',
    prescriptionRequired: true,
    barcode: 'STH-BAR-042',
    description: 'Sterile antibacterial solution for bacterial conjunctivitis, corneal ulcers, and acute otitis externa.',
    batches: [
      { batchNumber: 'STH-CPX-101', expDays: 290, qty: 75, recvDaysAgo: 35, purchasePrice: 32.0 },
    ],
  },
  {
    name: 'Refresh Tears Drops 10ml',
    genericName: 'Carboxymethylcellulose 0.5%',
    categoryName: 'Ophthalmic & ENT Preparations',
    dosageForm: 'Drops',
    strength: '10 ml',
    unit: 'bottle',
    mrp: 160,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Allergan India',
    rack: 'R11-B',
    prescriptionRequired: false,
    barcode: 'STH-BAR-043',
    description: 'Lubricating artificial tears for ocular surface protection following refractive surgery.',
    batches: [
      { batchNumber: 'STH-REF-201', expDays: 330, qty: 50, recvDaysAgo: 20, purchasePrice: 115.0 },
    ],
  },

  // 12. Antiseptics & Disinfectants
  {
    name: 'Betadine 10% Solution 500ml',
    genericName: 'Povidone Iodine 10% w/v',
    categoryName: 'Antiseptics & Disinfectants',
    dosageForm: 'Other',
    strength: '500 ml',
    unit: 'bottle',
    mrp: 240,
    gstPercent: 12,
    reorderLevel: 20,
    manufacturer: 'Win-Medicare Ltd',
    rack: 'R12-A',
    prescriptionRequired: false,
    barcode: 'STH-BAR-044',
    description: 'Gold-standard surgical skin prep microbicide active against bacteria, spores, and fungi.',
    batches: [
      { batchNumber: 'STH-BET-101', expDays: 420, qty: 65, recvDaysAgo: 45, purchasePrice: 170.0 },
    ],
  },
  {
    name: 'Savlon Hospital Concentrate 500ml',
    genericName: 'Chlorhexidine + Cetrimide',
    categoryName: 'Antiseptics & Disinfectants',
    dosageForm: 'Other',
    strength: '500 ml',
    unit: 'bottle',
    mrp: 195,
    gstPercent: 12,
    reorderLevel: 15,
    manufacturer: 'ITC Ltd Healthcare',
    rack: 'R12-B',
    prescriptionRequired: false,
    barcode: 'STH-BAR-045',
    description: 'Concentrated hospital antiseptic disinfectant for obstetric swabbing, wound cleansing, and instrument soaking.',
    batches: [
      { batchNumber: 'STH-SAV-201', expDays: 460, qty: 55, recvDaysAgo: 30, purchasePrice: 135.0 },
    ],
  },

  // 13. Medical Devices & Consumables
  {
    name: 'IV Cannula 20G Pink',
    genericName: 'Intravenous Cannula with Injection Port',
    categoryName: 'Medical Devices & Consumables',
    dosageForm: 'Other',
    strength: '20G',
    unit: 'pack',
    mrp: 65,
    gstPercent: 12,
    reorderLevel: 120,
    manufacturer: 'HMD Ltd',
    rack: 'R13-A',
    prescriptionRequired: false,
    barcode: 'STH-BAR-046',
    description: 'PTFE radiopaque intravenous catheter with low-resistance flash-back chamber for standard adult infusions.',
    batches: [
      { batchNumber: 'STH-CAN-101', expDays: 600, qty: 250, recvDaysAgo: 40, purchasePrice: 38.0 },
    ],
  },
  {
    name: 'Dispovan Syringe 5ml with Needle',
    genericName: 'Sterile Hypodermic Syringe 5ml',
    categoryName: 'Medical Devices & Consumables',
    dosageForm: 'Other',
    strength: '5 ml',
    unit: 'box',
    mrp: 320,
    gstPercent: 12,
    reorderLevel: 40,
    manufacturer: 'HMD Ltd',
    rack: 'R13-B',
    prescriptionRequired: false,
    barcode: 'STH-BAR-047',
    description: 'Sterile single-use box of 100 non-toxic, pyrogen-free polypropylene hypodermic syringes.',
    batches: [
      { batchNumber: 'STH-SYR-201', expDays: 700, qty: 85, recvDaysAgo: 35, purchasePrice: 220.0 },
    ],
  },
  {
    name: 'Surgical Sterile Gloves 7.5',
    genericName: 'Pre-powdered Latex Surgical Gloves',
    categoryName: 'Medical Devices & Consumables',
    dosageForm: 'Other',
    strength: 'Size 7.5',
    unit: 'box',
    mrp: 450,
    gstPercent: 12,
    reorderLevel: 30,
    manufacturer: 'Ansell Healthcare',
    rack: 'R13-C',
    prescriptionRequired: false,
    barcode: 'STH-BAR-048',
    description: 'Gamma-sterilized anatomical natural rubber surgical gloves for operating theatre sterility (box of 50 pairs).',
    batches: [
      { batchNumber: 'STH-GLV-301', expDays: 650, qty: 70, recvDaysAgo: 25, purchasePrice: 310.0 },
    ],
  },
];

// Complete realistic Blood Bank inventory for Sterling Hospital
// Covers all 8 blood groups (A+, A-, B+, B-, AB+, AB-, O+, O-) with screening and safety compliance
export const STERLING_BLOOD_INVENTORY = [
  // O+ (Universal RBC donor for positives, highest clinical demand)
  { bloodGroup: 'O+', component: 'Whole Blood', daysAgo: 8, expDays: 27, status: 'available', screening: 'passed' },
  { bloodGroup: 'O+', component: 'Packed Red Cells', daysAgo: 5, expDays: 37, status: 'available', screening: 'passed' },
  { bloodGroup: 'O+', component: 'Packed Red Cells', daysAgo: 10, expDays: 32, status: 'available', screening: 'passed' },
  { bloodGroup: 'O+', component: 'Platelets', daysAgo: 2, expDays: 3, status: 'available', screening: 'passed' },
  { bloodGroup: 'O+', component: 'Fresh Frozen Plasma', daysAgo: 20, expDays: 345, status: 'available', screening: 'passed' },
  // O+ test unit pending screening (quarantined, not issuable)
  { bloodGroup: 'O+', component: 'Whole Blood', daysAgo: 1, expDays: 34, status: 'quarantined', screening: 'pending', note: 'Awaiting mandatory serology panel' },

  // O- (True universal red cell emergency donor)
  { bloodGroup: 'O-', component: 'Packed Red Cells', daysAgo: 4, expDays: 38, status: 'available', screening: 'passed' },
  { bloodGroup: 'O-', component: 'Packed Red Cells', daysAgo: 12, expDays: 30, status: 'available', screening: 'passed' },
  { bloodGroup: 'O-', component: 'Whole Blood', daysAgo: 6, expDays: 29, status: 'available', screening: 'passed' },

  // A+
  { bloodGroup: 'A+', component: 'Packed Red Cells', daysAgo: 7, expDays: 35, status: 'available', screening: 'passed' },
  { bloodGroup: 'A+', component: 'Packed Red Cells', daysAgo: 14, expDays: 28, status: 'available', screening: 'passed' },
  { bloodGroup: 'A+', component: 'Whole Blood', daysAgo: 9, expDays: 26, status: 'available', screening: 'passed' },
  { bloodGroup: 'A+', component: 'Fresh Frozen Plasma', daysAgo: 15, expDays: 350, status: 'available', screening: 'passed' },
  // A+ Platelets near expiry test (expiring in 2 days)
  { bloodGroup: 'A+', component: 'Platelets', daysAgo: 3, expDays: 2, status: 'available', screening: 'passed', note: 'Near expiry platelet alert test' },

  // A-
  { bloodGroup: 'A-', component: 'Packed Red Cells', daysAgo: 6, expDays: 36, status: 'available', screening: 'passed' },
  { bloodGroup: 'A-', component: 'Whole Blood', daysAgo: 11, expDays: 24, status: 'available', screening: 'passed' },

  // B+
  { bloodGroup: 'B+', component: 'Packed Red Cells', daysAgo: 8, expDays: 34, status: 'available', screening: 'passed' },
  { bloodGroup: 'B+', component: 'Packed Red Cells', daysAgo: 15, expDays: 27, status: 'available', screening: 'passed' },
  { bloodGroup: 'B+', component: 'Platelets', daysAgo: 1, expDays: 4, status: 'available', screening: 'passed' },
  { bloodGroup: 'B+', component: 'Fresh Frozen Plasma', daysAgo: 30, expDays: 335, status: 'available', screening: 'passed' },
  // B+ Expired unit test (expired 7 days ago, quarantined with disposal record)
  { bloodGroup: 'B+', component: 'Whole Blood', daysAgo: 42, expDays: -7, status: 'quarantined', screening: 'passed', isExpiredTest: true, note: 'Shelf-life exceeded in quarantine' },

  // B-
  { bloodGroup: 'B-', component: 'Packed Red Cells', daysAgo: 5, expDays: 37, status: 'available', screening: 'passed' },
  { bloodGroup: 'B-', component: 'Whole Blood', daysAgo: 13, expDays: 22, status: 'available', screening: 'passed' },

  // AB+ (Universal plasma donor)
  { bloodGroup: 'AB+', component: 'Packed Red Cells', daysAgo: 9, expDays: 33, status: 'available', screening: 'passed' },
  { bloodGroup: 'AB+', component: 'Fresh Frozen Plasma', daysAgo: 25, expDays: 340, status: 'available', screening: 'passed' },
  // AB+ Failed screening test (quarantined, not issuable, with disposal record)
  { bloodGroup: 'AB+', component: 'Whole Blood', daysAgo: 3, expDays: 32, status: 'quarantined', screening: 'failed', isFailedTest: true, note: 'Reactive on HBsAg screening' },

  // AB- (Rarest blood group)
  { bloodGroup: 'AB-', component: 'Packed Red Cells', daysAgo: 7, expDays: 35, status: 'available', screening: 'passed' },
  { bloodGroup: 'AB-', component: 'Whole Blood', daysAgo: 14, expDays: 21, status: 'available', screening: 'passed' },
];

/**
 * Idempotently seed or update Sterling Hospital data in the database.
 */
export async function seedSterlingHospital(ctx, options = {}) {
  const { hospital, hospitalAdmin, pharmacists, bloodStaff, allHospitals = {} } = ctx;
  const hId = hospital._id;
  const adminUser = hospitalAdmin;
  const pharmaUser = pharmacists[0];
  const bloodUser = bloodStaff[0];

  return runWithHospital(hId, async () => {
    console.log(`[SterlingSeed] Initializing Sterling Hospital (ID: ${hId}) demo dataset...`);
    await getSettings();

    // 1. Categories
    const categoryMap = new Map();
    for (const catDef of STERLING_CATEGORIES) {
      const existing = await Category.findOne({ name: catDef.name });
      if (existing) {
        categoryMap.set(catDef.name, existing);
      } else {
        const created = await Category.create({ name: catDef.name, description: catDef.description });
        categoryMap.set(catDef.name, created);
      }
    }

    // 2. Suppliers
    const supplierDocs = [];
    for (const sDef of STERLING_SUPPLIERS) {
      let supp = await Supplier.findOne({ name: sDef.name });
      if (!supp) {
        supp = await Supplier.create(sDef);
      }
      supplierDocs.push(supp);
    }

    // 3. Medicines & Batches
    const medMap = new Map();
    const batchDocs = [];
    let medCount = 0;
    let batchCount = 0;

    for (const mDef of STERLING_MEDICINES) {
      const cat = categoryMap.get(mDef.categoryName);
      let med = await Medicine.findOne({ name: mDef.name });
      if (!med) {
        med = await Medicine.create({
          name: mDef.name,
          genericName: mDef.genericName,
          category: cat ? cat._id : categoryMap.values().next().value._id,
          manufacturer: mDef.manufacturer,
          dosageForm: mDef.dosageForm,
          strength: mDef.strength,
          unit: mDef.unit,
          mrp: mDef.mrp,
          gstPercent: mDef.gstPercent,
          reorderLevel: mDef.reorderLevel,
          barcode: mDef.barcode,
          rack: mDef.rack,
          prescriptionRequired: mDef.prescriptionRequired,
          description: mDef.description,
          isActive: true,
        });
        medCount++;
      }
      medMap.set(mDef.name, med);

      // Batches for this medicine
      for (const bDef of mDef.batches) {
        let batch = await Batch.findOne({ medicine: med._id, batchNumber: bDef.batchNumber });
        const expiryDate = later(bDef.expDays);
        const manufactureDate = ago(730 - bDef.expDays);
        const receivedDate = ago(bDef.recvDaysAgo || 30);
        const purchasePrice = bDef.purchasePrice || round2(mDef.mrp * 0.72);

        if (!batch) {
          batch = await Batch.create({
            medicine: med._id,
            batchNumber: bDef.batchNumber,
            manufactureDate,
            expiryDate,
            purchasePrice,
            mrp: mDef.mrp,
            quantity: bDef.qty,
            initialQuantity: bDef.qty + 20, // allows realistic opening balance
            supplier: supplierDocs[batchCount % supplierDocs.length]._id,
            receivedDate,
            createdAt: receivedDate,
            updatedAt: receivedDate,
          });
          batchCount++;

          // Opening stock movement
          await StockMovement.create({
            medicine: med._id,
            batch: batch._id,
            batchNumber: batch.batchNumber,
            type: 'purchase_in',
            direction: 'in',
            quantity: batch.initialQuantity,
            balanceAfter: batch.initialQuantity,
            note: 'Sterling Hospital Opening Stock Intake',
            performedBy: pharmaUser._id,
            createdAt: receivedDate,
            updatedAt: receivedDate,
          });
        }
        batchDocs.push(batch);
      }
    }

    // 4. Blood Units
    const bloodDocs = [];
    let bloodCount = 0;
    let bUnitNum = 100;

    for (const bUnit of STERLING_BLOOD_INVENTORY) {
      bUnitNum++;
      const unitNumber = `STH-BU-${String(bUnitNum).padStart(4, '0')}`;
      let unit = await BloodUnit.findOne({ unitNumber });

      if (!unit) {
        const collectionDate = ago(bUnit.daysAgo);
        const expiryDate = later(bUnit.expDays);
        const volumeMl = bUnit.component === 'Platelets' ? 250 : 350;

        unit = await BloodUnit.create({
          unitNumber,
          bloodGroup: bUnit.bloodGroup,
          component: bUnit.component,
          volumeMl,
          collectionDate,
          expiryDate,
          donorRef: `D-STH-${Math.floor(10000 + Math.random() * 89999)}`,
          storageLocation: `Blood Bank Fridge ${1 + (bUnitNum % 3)}`,
          screening: {
            status: bUnit.screening || 'passed',
            verifiedBy: bUnit.screening !== 'pending' ? bloodUser._id : undefined,
            verifiedAt: bUnit.screening !== 'pending' ? collectionDate : undefined,
            notes: bUnit.note || (bUnit.screening === 'passed' ? 'Non-reactive on standard Elisa and NAT screening' : 'Awaiting confirmation'),
          },
          status: bUnit.status || 'available',
          createdBy: bloodUser._id,
        });
        bloodCount++;

        // If unit is failed or expired, log disposal record
        if (bUnit.isFailedTest) {
          await Disposal.create({
            kind: 'blood',
            reason: 'failed_screening',
            bloodUnit: unit._id,
            unitNumber: unit.unitNumber,
            bloodGroup: unit.bloodGroup,
            component: unit.component,
            reportedBy: bloodUser._id,
            status: 'approved',
            decidedBy: adminUser._id,
            decidedAt: now,
            note: 'Failed viral marker screening (HBsAg Reactive) - Autoclave disposal',
          });
        } else if (bUnit.isExpiredTest) {
          await Disposal.create({
            kind: 'blood',
            reason: 'expired',
            bloodUnit: unit._id,
            unitNumber: unit.unitNumber,
            bloodGroup: unit.bloodGroup,
            component: unit.component,
            reportedBy: bloodUser._id,
            status: 'pending',
            note: 'Shelf life 35 days expired in quarantine',
          });
        }
      }
      bloodDocs.push(unit);
    }

    // 5. Disposals for expired medicine batches
    const expiredBatch = await Batch.findOne({ batchNumber: 'STH-CIP-EXP' }).populate('medicine');
    if (expiredBatch) {
      const existingDisp = await Disposal.findOne({ batch: expiredBatch._id });
      if (!existingDisp) {
        await Disposal.create({
          kind: 'medicine',
          reason: 'expired',
          batch: expiredBatch._id,
          medicine: expiredBatch.medicine._id,
          medicineName: expiredBatch.medicine.name,
          batchNumber: expiredBatch.batchNumber,
          quantity: expiredBatch.quantity,
          valueAtCost: round2(expiredBatch.quantity * expiredBatch.purchasePrice),
          reportedBy: pharmaUser._id,
          status: 'pending',
          note: 'Batch STH-CIP-EXP expired 15 days ago - pending disposal authorization',
        });
      }
    }

    // 6. Stock Count
    const existingCount = await StockCount.findOne({ note: /Sterling Hospital/ });
    if (!existingCount && batchDocs.length >= 3) {
      const countLines = batchDocs.slice(0, 4).map((b, i) => ({
        batch: b._id,
        medicineName: b.medicine ? (b.medicine.name || 'Medicine') : 'Sample Drug',
        batchNumber: b.batchNumber,
        systemQty: b.quantity,
        countedQty: i === 1 ? Math.max(0, b.quantity - 2) : b.quantity,
        variance: i === 1 ? -2 : 0,
      }));
      await StockCount.create({
        kind: 'medicine',
        countedBy: pharmaUser._id,
        lines: countLines,
        note: 'Sterling Hospital Pharmacy Weekly Audit',
        totals: {
          systemQty: countLines.reduce((s, l) => s + l.systemQty, 0),
          countedQty: countLines.reduce((s, l) => s + l.countedQty, 0),
          variance: -2,
          linesWithVariance: 1,
        },
      });
    }

    // 7. Clinical Tasks
    const existingTask = await Task.findOne({ title: /Sterling Emergency/ });
    if (!existingTask) {
      await Task.insertMany([
        {
          title: 'Sterling Emergency Resuscitation Stock Count',
          kind: 'stock_count',
          priority: 'high',
          dueDate: later(2),
          assignedTo: pharmaUser._id,
          assignedBy: adminUser._id,
          description: 'Physically count Adrenaline, Atropine, and Noradrenaline in crash carts.',
        },
        {
          title: 'Daily Blood Bank Cold Chain Verification',
          kind: 'verification',
          priority: 'high',
          dueDate: later(1),
          assignedTo: bloodUser._id,
          assignedBy: adminUser._id,
          description: 'Verify 2°C to 6°C digital temperature logs for all red blood cell storage units.',
        },
        {
          title: 'Audit Near-Expiry Antibiotics',
          kind: 'expiry_check',
          priority: 'normal',
          dueDate: later(3),
          assignedTo: pharmaUser._id,
          assignedBy: adminUser._id,
          description: 'Review Ceftriaxone and Pan 40 near-expiry batches and prepare FEFO dispensing plan.',
        },
      ]);
    }

    // 8. Inter-Hospital TransferRequests (TransferRequest model)
    const saiHosp = allHospitals[1]?.hospital;
    const cityHosp = allHospitals[2]?.hospital;
    const lifeHosp = allHospitals[3]?.hospital;

    if (saiHosp) {
      const existingReq1 = await unscoped(() => TransferRequest.findOne({ requestNumber: 'REQ-STH-0001' }));
      if (!existingReq1) {
        await unscoped(() =>
          TransferRequest.create({
            requestNumber: 'REQ-STH-0001',
            type: 'blood',
            fromHospital: hId,
            toHospital: saiHosp._id,
            urgency: 'emergency',
            status: 'pending',
            createdBy: bloodUser._id,
            blood: { bloodGroup: 'AB-', component: 'Packed Red Cells', units: 2 },
            note: 'Emergency trauma surgery at Sterling Hospital - rare AB- red cell shortage',
            timeline: [
              {
                status: 'pending',
                action: 'created',
                by: bloodUser._id,
                byName: bloodUser.name,
                role: bloodUser.role,
                hospital: hId,
                note: 'Emergency trauma surgery at Sterling Hospital - rare AB- red cell shortage',
                at: ago(0.2),
              },
            ],
          })
        );
      }
    }

    if (cityHosp) {
      const existingReq2 = await unscoped(() => TransferRequest.findOne({ requestNumber: 'REQ-STH-0002' }));
      if (!existingReq2) {
        const meroMed = await unscoped(() => Medicine.findOne({ hospital: cityHosp._id, name: /Meropenem|Amoxicillin/ }));
        await unscoped(() =>
          TransferRequest.create({
            requestNumber: 'REQ-STH-0002',
            type: 'medicine',
            fromHospital: hId,
            toHospital: cityHosp._id,
            urgency: 'urgent',
            status: 'accepted',
            createdBy: pharmaUser._id,
            medicine: {
              donorMedicine: meroMed?._id,
              name: meroMed?.name || 'Meropenem 1g Injection',
              genericName: meroMed?.genericName || 'Meropenem',
              strength: meroMed?.strength || '1 g',
              dosageForm: meroMed?.dosageForm || 'Injection',
              unit: meroMed?.unit || 'vial',
              quantity: 10,
              mrp: 950,
              gstPercent: 12,
            },
            approvedQuantity: 10,
            approvedBy: allHospitals[2]?.hospitalAdmin?._id,
            approvedAt: ago(0.3),
            note: 'ICU surge demand for severe septic shock cases',
            timeline: [
              {
                status: 'pending',
                action: 'created',
                by: pharmaUser._id,
                byName: pharmaUser.name,
                role: pharmaUser.role,
                hospital: hId,
                note: 'ICU surge demand for severe septic shock cases',
                at: ago(0.8),
              },
              {
                status: 'accepted',
                action: 'approved',
                by: allHospitals[2]?.hospitalAdmin?._id,
                byName: allHospitals[2]?.hospitalAdmin?.name || 'City Care Admin',
                role: 'hospital_admin',
                hospital: cityHosp._id,
                note: 'Approved 10 vials for emergency dispatch',
                at: ago(0.3),
              },
            ],
          })
        );
      }
    }

    // 9. Emergency Resource Exchange (ResourceListing & ResourceRequest)
    // 9a. Sterling Hospital's own active published listings
    const nsMed = await Medicine.findOne({ name: 'Normal Saline 0.9% 500ml' });
    if (nsMed) {
      const nsKey = `med:${nsMed._id}`;
      let listing = await ResourceListing.findOne({ resourceKey: nsKey });
      if (!listing) {
        await ResourceListing.create({
          kind: 'medicine',
          resourceType: 'EMERGENCY_MEDICINE',
          resourceKey: nsKey,
          urgency: 'routine',
          status: 'ACTIVE',
          isOpen: true,
          offeredQuantity: 50,
          committedQuantity: 0,
          transferredQuantity: 0,
          medicine: {
            medicineId: nsMed._id,
            name: nsMed.name,
            genericName: nsMed.genericName,
            strength: nsMed.strength,
            dosageForm: nsMed.dosageForm,
            unit: nsMed.unit,
            categoryName: 'IV Fluids & Electrolytes',
          },
          notes: 'Sterling Hospital surplus IV fluids available for inter-hospital emergency exchange.',
          transferInstructions: 'Collect from Sterling Hospital Central Pharmacy, Ground Floor.',
          createdBy: pharmaUser._id,
        });
      }
    }

    // Blood listing: O+ Packed Red Cells
    const oPrcKey = 'blood:O+:Packed Red Cells';
    let bloodListing = await ResourceListing.findOne({ resourceKey: oPrcKey });
    if (!bloodListing) {
      await ResourceListing.create({
        kind: 'blood',
        resourceType: 'BLOOD_AVAILABILITY',
        resourceKey: oPrcKey,
        urgency: 'routine',
        status: 'ACTIVE',
        isOpen: true,
        offeredQuantity: 4,
        committedQuantity: 0,
        transferredQuantity: 0,
        blood: {
          bloodGroup: 'O+',
          component: 'Packed Red Cells',
        },
        notes: 'Screened, fully tested O+ PRC units available for emergency inter-hospital transfer.',
        transferInstructions: 'Cold-chain transport box required (2°C - 6°C). Contact Sterling Blood Bank.',
        createdBy: bloodUser._id,
      });
    }

    // 10. Audit logs
    await unscoped(() =>
      AuditLog.insertMany([
        {
          user: adminUser._id,
          userName: adminUser.name,
          role: adminUser.role,
          hospital: hId,
          action: 'auth.login',
          entity: 'User',
          summary: `${adminUser.name} logged into Sterling Hospital administration`,
          createdAt: ago(1),
        },
        {
          user: pharmaUser._id,
          userName: pharmaUser.name,
          role: pharmaUser.role,
          hospital: hId,
          action: 'stock.in',
          entity: 'Batch',
          summary: 'Intake: 220 x Normal Saline 0.9% 500ml (batch STH-NS-101)',
          createdAt: ago(3),
        },
        {
          user: bloodUser._id,
          userName: bloodUser.name,
          role: bloodUser.role,
          hospital: hId,
          action: 'blood.create',
          entity: 'BloodUnit',
          summary: 'Added and screened blood units for Sterling Hospital Blood Bank',
          createdAt: ago(2),
        },
      ])
    );

    // 11. Run Alert Scan
    await scanAlerts({ sendEmails: false });

    console.log(`[SterlingSeed] Completed: Seeded medicines, batches, blood units, exchange listings, and alert triggers for Sterling Hospital.`);
    return {
      medicines: await Medicine.countDocuments(),
      batches: await Batch.countDocuments(),
      bloodUnits: await BloodUnit.countDocuments(),
      listings: await ResourceListing.countDocuments(),
      requests: await unscoped(() => TransferRequest.countDocuments({ $or: [{ fromHospital: hId }, { toHospital: hId }] })),
    };
  });
}
