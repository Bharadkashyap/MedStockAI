// Standalone, idempotent seed runner for Sterling Hospital.
// Can be executed safely at any time: node utils/seedSterling.js
import 'dotenv/config';
import mongoose from 'mongoose';
import connectDB from '../config/db.js';
import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import { ROLES } from '../config/roles.js';
import { seedSterlingHospital } from './seedSterlingData.js';
import { scanAlerts } from './inventory.js';

async function main() {
  await connectDB();
  console.log('Connecting to database and verifying Sterling Hospital demo setup...');

  // 1. Locate or create Sterling Hospital
  let hospital = await Hospital.findOne({ code: 'STH-RJK' });
  if (!hospital) {
    hospital = await Hospital.create({
      name: 'Sterling Hospital',
      code: 'STH-RJK',
      city: 'Rajkot',
      state: 'Gujarat',
      address: '150 Feet Ring Road, Rajkot',
      phone: '0281-2555555',
      type: 'Private',
      registrationNumber: 'GJ-REG-1005',
      status: 'approved',
      hasBloodBank: true,
      approvedAt: new Date(Date.now() - 180 * 86400000),
      departments: [
        { name: 'General Medicine', headName: 'Dr. Kashyap Bharad' },
        { name: 'Emergency', headName: 'Dr. S. Mehta' },
        { name: 'Pharmacy' },
        { name: 'Blood Bank' },
      ],
    });
    console.log('Created Sterling Hospital record.');
  }

  // 2. Locate or create Sterling Hospital Accounts
  let admin = await User.findOne({ email: 'bharadkashyap5@gmail.com' });
  if (!admin) {
    admin = await User.create({
      name: 'Dr. Kashyap Bharad',
      email: 'bharadkashyap5@gmail.com',
      password: 'Admin@123',
      role: ROLES.HOSPITAL_ADMIN,
      hospital: hospital._id,
      phone: '9825000001',
    });
  }

  let pharma = await User.findOne({ email: 'dp6045463@gmail.com' });
  if (!pharma) {
    pharma = await User.create({
      name: 'Dhaval Patel',
      email: 'dp6045463@gmail.com',
      password: 'Admin@123',
      role: ROLES.PHARMACIST,
      hospital: hospital._id,
      department: 'Pharmacy',
      phone: '9825123456',
    });
  }

  let bloodUser = await User.findOne({ email: 'blood.sterling@medstock.com' });
  if (!bloodUser) {
    bloodUser = await User.create({
      name: 'Ravi Dave',
      email: 'blood.sterling@medstock.com',
      password: 'Admin@123',
      role: ROLES.BLOOD_BANK,
      hospital: hospital._id,
      department: 'Blood Bank',
      phone: '9825654321',
    });
  }

  // 3. Find other hospitals for inter-hospital exchanges
  const otherHospitals = {};
  const sai = await Hospital.findOne({ code: 'SAI-RJK' });
  if (sai) {
    const saiAdmin = await User.findOne({ hospital: sai._id, role: ROLES.HOSPITAL_ADMIN });
    otherHospitals[1] = { hospital: sai, hospitalAdmin: saiAdmin };
  }
  const cch = await Hospital.findOne({ code: 'CCH-AMD' });
  if (cch) {
    const cchAdmin = await User.findOne({ hospital: cch._id, role: ROLES.HOSPITAL_ADMIN });
    otherHospitals[2] = { hospital: cch, hospitalAdmin: cchAdmin };
  }
  const lmc = await Hospital.findOne({ code: 'LMC-SRT' });
  if (lmc) {
    const lmcAdmin = await User.findOne({ hospital: lmc._id, role: ROLES.HOSPITAL_ADMIN });
    otherHospitals[3] = { hospital: lmc, hospitalAdmin: lmcAdmin };
  }

  // 4. Seed Sterling Hospital demo inventory, blood units, and exchange requests
  const stats = await seedSterlingHospital({
    hospital,
    hospitalAdmin: admin,
    pharmacists: [pharma],
    bloodStaff: [bloodUser],
    allHospitals: otherHospitals,
  });

  // 5. Scan Alerts across the system
  await scanAlerts({ sendEmails: false });

  console.log('\n======================================================');
  console.log(' STERLING HOSPITAL DEMO SEED COMPLETED SUCCESSFULLY');
  console.log('======================================================');
  console.log(`Hospital Name       : ${hospital.name} (${hospital.code})`);
  console.log(`Location            : ${hospital.city}, ${hospital.state}`);
  console.log(`Total Medicines     : ${stats.medicines}`);
  console.log(`Total Batches       : ${stats.batches}`);
  console.log(`Blood Units         : ${stats.bloodUnits}`);
  console.log(`Exchange Listings   : ${stats.listings}`);
  console.log(`Transfer Requests   : ${stats.requests}`);
  console.log('\nSterling Login Credentials:');
  console.log('  Hospital Admin : bharadkashyap5@gmail.com  (Password: Admin@123)');
  console.log('  Pharmacist     : dp6045463@gmail.com       (Password: Admin@123)');
  console.log('  Blood Bank     : blood.sterling@medstock.com (Password: Admin@123)');
  console.log('======================================================\n');

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('Sterling Hospital seed error:', err);
  process.exit(1);
});
