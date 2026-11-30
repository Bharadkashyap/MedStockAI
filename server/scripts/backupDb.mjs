import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
dotenv.config({ path: path.resolve(__dirname, '../.env') });

async function backup() {
  await mongoose.connect(process.env.MONGO_URI);
  const db = mongoose.connection.db;
  const backupDir = path.resolve(__dirname, '../backups');
  if (!fs.existsSync(backupDir)) {
    fs.mkdirSync(backupDir, { recursive: true });
  }

  const collections = await db.listCollections().toArray();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `backup_${db.databaseName}_${timestamp}.json`);

  const dump = {};
  for (const col of collections) {
    dump[col.name] = await db.collection(col.name).find({}).toArray();
  }

  fs.writeFileSync(backupFile, JSON.stringify(dump, null, 2));
  console.log(`Backup completed successfully! Saved ${collections.length} collections to: ${backupFile}`);
  await mongoose.disconnect();
}

backup().catch(console.error);
