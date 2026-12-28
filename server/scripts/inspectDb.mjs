import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import mongoose from 'mongoose';

async function main() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const sterlingId = new mongoose.Types.ObjectId('6ae450acc645121cc4977220');

  console.log('Connected DB:', mongoose.connection.name);
  console.log('Host:', mongoose.connection.host);

  const collections = await db.listCollections().toArray();
  console.log('\n--- Collection counts for Sterling Hospital (6ae450acc645121cc4977220) ---');
  for (const col of collections) {
    const c = db.collection(col.name);
    let countHosp = 0;
    try {
      countHosp = await c.countDocuments({ hospital: sterlingId });
    } catch {
      countHosp = 0;
    }
    const totalCount = await c.countDocuments();
    console.log(`${col.name}: hospital_records=${countHosp}, total_collection_records=${totalCount}`);
  }

  const users = await db.collection('users').find({ hospital: sterlingId }, { projection: { name: 1, email: 1, role: 1 } }).toArray();
  console.log('\nExisting Sterling Users:', users);

  const medicines = await db.collection('medicines').find({ hospital: sterlingId }, { projection: { name: 1, sku: 1, currentStock: 1 } }).toArray();
  console.log('\nExisting Sterling Medicines:', medicines);

  const batches = await db.collection('batches').find({ hospital: sterlingId }, { projection: { batchNumber: 1, expiryDate: 1, quantity: 1 } }).toArray();
  console.log('\nExisting Sterling Batches:', batches);

  await mongoose.disconnect();
}

main().catch(console.error);
