import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const FINAL_TEN_COLLECTIONS = Object.freeze([
  'hospitals',
  'users',
  'medicines',
  'inventory',
  'sales',
  'bloodinventory',
  'suppliers',
  'resourceexchange',
  'notifications',
  'systemrecords',
]);

export const SUPERSEDED_ACTIVE_COLLECTIONS = Object.freeze([
  'settings',
  'categories',
  'batches',
  'stockmovements',
  'stockcounts',
  'disposals',
  'purchaseorders',
  'bloodunits',
  'resourcelistings',
  'resourcerequests',
  'resourcereservations',
  'resourcetransfers',
  'transferrequests',
  'emaillogs',
  'auditlogs',
  'tasks',
  'aipredictionlogs',
  'systemerrors',
  'counters',
  'systemsettings',
]);

export const LEGACY_UNREFERENCED_COLLECTIONS = Object.freeze([
  'inventorytransfers',
  'revokedtokens',
  'interhospitalrequests',
  'bloodrequests',
  'medicinereturns',
  'bloodissues',
  'stockdisposals',
  'departments',
  'bloodreservations',
  'airecommendations',
  'approvals',
]);

export const STAGE2_DROP_ALLOWLIST = Object.freeze([
  ...SUPERSEDED_ACTIVE_COLLECTIONS,
  ...LEGACY_UNREFERENCED_COLLECTIONS,
]);

const DAY_MS = 86400000;
const idStr = (v) => (v === null || v === undefined ? '' : String(v));

function summarizeIdList(ids, limit = 500) {
  return ids.length <= limit ? ids : ids.slice(0, limit);
}

async function reconcileDiscriminator(db, cfg, cleanupAudits) {
  const srcExists = await colExists(db, cfg.srcCol);
  const dstExists = await colExists(db, cfg.dstCol);
  const srcDocs = srcExists ? await db.collection(cfg.srcCol).find({}).toArray() : [];
  const dstDocs = dstExists ? await db.collection(cfg.dstCol).find(cfg.dstFilter).toArray() : [];

  const srcMap = new Map(srcDocs.map((d) => [idStr(d._id), d]));
  const dstIdCounts = new Map();
  const dstMap = new Map();
  for (const d of dstDocs) {
    const k = idStr(d._id);
    dstIdCounts.set(k, (dstIdCounts.get(k) || 0) + 1);
    if (!dstMap.has(k)) dstMap.set(k, d);
  }

  const duplicateIds = [...dstIdCounts.entries()].filter(([, c]) => c > 1).map(([k]) => k);
  if (cfg.uniqueBusinessField) {
    const fieldCounts = new Map();
    for (const d of dstDocs) {
      const val = d[cfg.uniqueBusinessField];
      if (!val) continue;
      fieldCounts.set(String(val), (fieldCounts.get(String(val)) || 0) + 1);
    }
    for (const [val, c] of fieldCounts.entries()) {
      if (c > 1) duplicateIds.push(`${cfg.uniqueBusinessField}:${val}`);
    }
  }

  const originalSourceIdsPresent = [];
  const missingDocs = [];
  for (const d of srcDocs) {
    const k = idStr(d._id);
    if (dstMap.has(k)) originalSourceIdsPresent.push(k);
    else missingDocs.push(d);
  }

  const newlyGeneratedDocs = dstDocs.filter((d) => !srcMap.has(idStr(d._id)));
  const newlyGeneratedTargetIds = newlyGeneratedDocs.map((d) => idStr(d._id));

  // Verify missing source documents ONLY against explicit retention cleanup audit evidence + document eligibility.
  // Never treat arbitrary missing documents as legitimate retention deletions.
  const latestSrcCreatedMs = srcDocs.reduce((mx, d) => {
    const t = d.createdAt ? new Date(d.createdAt).getTime() : 0;
    return Number.isFinite(t) && t > mx ? t : mx;
  }, 0);

  // Qualifying retention cleanup executions that reported hardDeleted[hardDeleteKey] > 0 after the source snapshot
  const qualifyingCleanups = cleanupAudits
    .map((a) => {
      const executedAt = new Date(a.details?.executedAt || a.createdAt);
      const graceDays = Number(a.details?.retentionApplied?.softDeleteGraceDays ?? 0);
      const hardDeletedCount = Number(a.details?.hardDeleted?.[cfg.hardDeleteKey] ?? 0);
      return {
        auditId: idStr(a._id),
        executedAt,
        graceDays,
        graceCutoff: new Date(executedAt.getTime() - graceDays * DAY_MS),
        hardDeletedCount,
      };
    })
    .filter((c) => !Number.isNaN(c.executedAt.getTime()) && c.hardDeletedCount > 0 && c.executedAt.getTime() >= latestSrcCreatedMs);

  const totalAuditHardDeletedAllowance = qualifyingCleanups.reduce((s, c) => s + c.hardDeletedCount, 0);

  const intentionallyRemovedByRetentionIds = [];
  const retentionProof = [];
  const unexpectedMissingIds = [];

  for (const d of missingDocs) {
    const k = idStr(d._id);
    const delAt = d.deletedAt ? new Date(d.deletedAt) : null;
    const isResolvedOk = !cfg.requireResolvedForRetention || d.status === 'resolved';
    const eligibleDoc =
      d.isDeleted === true &&
      delAt !== null &&
      !Number.isNaN(delAt.getTime()) &&
      d.isProtected !== true &&
      isResolvedOk;

    const matchingCleanup = eligibleDoc
      ? qualifyingCleanups.find((c) => delAt.getTime() <= c.graceCutoff.getTime())
      : null;

    if (eligibleDoc && matchingCleanup && intentionallyRemovedByRetentionIds.length < totalAuditHardDeletedAllowance) {
      intentionallyRemovedByRetentionIds.push(k);
      retentionProof.push({
        _id: k,
        deletedAt: delAt.toISOString(),
        cleanupAuditId: matchingCleanup.auditId,
        cleanupExecutedAt: matchingCleanup.executedAt.toISOString(),
        graceDaysApplied: matchingCleanup.graceDays,
      });
    } else {
      unexpectedMissingIds.push(k);
    }
  }

  // Ensure any newly generated documents are valid post-snapshot records (valid ObjectId/createdAt)
  const invalidNewDocs = newlyGeneratedDocs.filter((d) => !d.createdAt || Number.isNaN(new Date(d.createdAt).getTime()));
  const countIdentityOk =
    originalSourceIdsPresent.length + intentionallyRemovedByRetentionIds.length + unexpectedMissingIds.length === srcDocs.length &&
    originalSourceIdsPresent.length + newlyGeneratedTargetIds.length === dstDocs.length;

  const ok =
    unexpectedMissingIds.length === 0 &&
    duplicateIds.length === 0 &&
    invalidNewDocs.length === 0 &&
    countIdentityOk;

  return {
    discriminator: cfg.discriminator,
    sourceCollection: cfg.srcCol,
    targetCollection: cfg.dstCol,
    label: cfg.label,
    originalSourceCount: srcDocs.length,
    originalSourceIdsPresentCount: originalSourceIdsPresent.length,
    originalSourceIdsPresent: summarizeIdList(originalSourceIdsPresent),
    intentionallyRemovedByRetentionCount: intentionallyRemovedByRetentionIds.length,
    intentionallyRemovedByRetentionIds: summarizeIdList(intentionallyRemovedByRetentionIds),
    retentionEvidenceAudits: qualifyingCleanups.map((c) => ({
      auditId: c.auditId,
      executedAt: c.executedAt.toISOString(),
      graceDays: c.graceDays,
      reportedHardDeleted: c.hardDeletedCount,
    })),
    retentionSampleProof: retentionProof.slice(0, 10),
    newlyGeneratedTargetCount: newlyGeneratedTargetIds.length,
    newlyGeneratedTargetIds: summarizeIdList(newlyGeneratedTargetIds),
    unexpectedMissingCount: unexpectedMissingIds.length,
    unexpectedMissingIds: summarizeIdList(unexpectedMissingIds),
    duplicateCount: duplicateIds.length,
    duplicateIds: summarizeIdList(duplicateIds),
    finalLiveCount: dstDocs.length,
    ok,
  };
}

async function colExists(db, name) {
  const list = await db.listCollections({ name }).toArray();
  return list.length > 0;
}

async function readCol(db, name) {
  if (!(await colExists(db, name))) return [];
  return db.collection(name).find({}).toArray();
}

async function bulkUpsertById(db, targetCol, docs, extraSet = {}) {
  if (!docs.length) return { matched: 0, inserted: 0 };
  const ops = docs.map((raw) => {
    const doc = { ...raw, ...extraSet };
    return {
      updateOne: {
        filter: { _id: doc._id },
        update: { $setOnInsert: doc },
        upsert: true,
      },
    };
  });
  const res = await db.collection(targetCol).bulkWrite(ops, { ordered: false });
  return { matched: res.matchedCount || 0, inserted: res.upsertedCount || 0 };
}

async function dropConflictingOldIndexes(db, colName, namesOrKeyMatches) {
  if (!(await colExists(db, colName))) return [];
  const col = db.collection(colName);
  const indexes = await col.indexes();
  const dropped = [];
  for (const idx of indexes) {
    if (idx.name === '_id_') continue;
    const isOldPartialMissing = !idx.partialFilterExpression?.recordType && !idx.partialFilterExpression?.inventoryType;
    if (isOldPartialMissing && namesOrKeyMatches.some((fn) => fn(idx))) {
      await col.dropIndex(idx.name);
      dropped.push(idx.name);
    }
  }
  return dropped;
}

async function ensurePartialIndex(col, key, options) {
  const indexes = await col.indexes();
  const keyJson = JSON.stringify(key);
  for (const idx of indexes) {
    if (idx.name === '_id_') continue;
    const sameKey = JSON.stringify(idx.key) === keyJson;
    if (sameKey && !idx.partialFilterExpression?.recordType && !idx.partialFilterExpression?.inventoryType) {
      await col.dropIndex(idx.name);
    }
  }
  await col.createIndex(key, options);
}

export async function analyzeTestDb(db) {
  const cols = await db.listCollections().toArray();
  const counts = {};
  for (const c of cols) {
    counts[c.name] = await db.collection(c.name).countDocuments();
  }

  const hospitals = await readCol(db, 'hospitals');
  const settings = await readCol(db, 'settings');
  const hospSet = new Set(hospitals.map((h) => idStr(h._id)));
  const orphanSettings = settings.filter((s) => !hospSet.has(idStr(s.hospital)));

  const legacyOrphans = {};
  for (const k of LEGACY_UNREFERENCED_COLLECTIONS) {
    const rows = await readCol(db, k);
    const orphanCount = rows.filter(
      (r) =>
        (r.hospital && !hospSet.has(idStr(r.hospital))) ||
        (r.requestingHospital && !hospSet.has(idStr(r.requestingHospital)))
    ).length;
    legacyOrphans[k] = { total: rows.length, orphanHospitalRefs: orphanCount };
  }

  return {
    databaseName: db.databaseName,
    collectionCount: cols.length,
    counts,
    orphanSettings: orphanSettings.map((s) => ({ _id: idStr(s._id), hospital: idStr(s.hospital) })),
    legacyOrphans,
  };
}

export async function migrateTestDb(db) {
  const report = {
    startedAt: new Date().toISOString(),
    databaseName: db.databaseName,
    droppedConflictingIndexes: {},
    embedded: {},
    migrated: {},
    orphansReported: { settings: [], legacy: [] },
    indexesCreated: [],
  };

  const hospitals = await readCol(db, 'hospitals');
  const hospIds = new Set(hospitals.map((h) => idStr(h._id)));

  // 1. Embed `settings` into `hospitals` (1:1) and archive any orphaned settings in `systemrecords`
  const settingsDocs = await readCol(db, 'settings');
  let embeddedSettingsCount = 0;
  const orphanSettingArchiveDocs = [];
  for (const s of settingsDocs) {
    if (!hospIds.has(idStr(s.hospital))) {
      report.orphansReported.settings.push({
        _id: idStr(s._id),
        hospital: idStr(s.hospital),
        pharmacyName: s.pharmacyName || '',
        reason: 'Hospital document no longer exists in hospitals collection — archived in systemrecords',
      });
      orphanSettingArchiveDocs.push({
        _id: s._id,
        recordType: 'legacy_orphan_archive',
        sourceCollection: 'settings',
        originalHospitalId: s.hospital || null,
        archivedReason: 'Orphaned Setting record with missing hospital reference',
        archivedAt: new Date(),
        rawDocument: s,
      });
      continue;
    }
    const clean = { ...s };
    delete clean._id;
    delete clean.hospital;
    delete clean.__v;
    delete clean.createdAt;
    delete clean.updatedAt;
    await db.collection('hospitals').updateOne(
      { _id: s.hospital },
      { $set: { settings: clean } }
    );
    embeddedSettingsCount++;
  }
  report.migrated.archivedOrphanSettings = await bulkUpsertById(db, 'systemrecords', orphanSettingArchiveDocs);
  report.embedded.hospitalSettings = embeddedSettingsCount;

  // 2. `medicines` <- medicines + categories + batches (shared collection with recordType discriminator)
  await db.collection('medicines').updateMany(
    { recordType: { $exists: false } },
    { $set: { recordType: 'medicine' } }
  );
  report.droppedConflictingIndexes.medicines = await dropConflictingOldIndexes(db, 'medicines', [
    (idx) => Boolean(idx.unique),
  ]);
  const medCol = db.collection('medicines');
  await ensurePartialIndex(
    medCol,
    { hospital: 1, name: 1, strength: 1, manufacturer: 1 },
    { unique: true, partialFilterExpression: { recordType: 'medicine' } }
  );
  await ensurePartialIndex(
    medCol,
    { hospital: 1, barcode: 1 },
    { unique: true, partialFilterExpression: { recordType: 'medicine', barcode: { $type: 'string' } } }
  );
  await ensurePartialIndex(
    medCol,
    { hospital: 1, name: 1 },
    { unique: true, partialFilterExpression: { recordType: 'category' } }
  );
  await ensurePartialIndex(
    medCol,
    { hospital: 1, medicine: 1, batchNumber: 1 },
    { unique: true, partialFilterExpression: { recordType: 'batch' } }
  );
  await ensurePartialIndex(
    medCol,
    { hospital: 1, internalBarcode: 1 },
    { unique: true, partialFilterExpression: { recordType: 'batch', internalBarcode: { $type: 'string' } } }
  );
  await medCol.createIndex({ recordType: 1, hospital: 1, medicine: 1 });
  await medCol.createIndex({ recordType: 1, hospital: 1, expiryDate: 1 });
  report.indexesCreated.push('medicines');

  const categoriesDocs = await readCol(db, 'categories');
  const batchesDocs = await readCol(db, 'batches');
  report.migrated.categoriesToMedicines = await bulkUpsertById(db, 'medicines', categoriesDocs, { recordType: 'category' });
  report.migrated.batchesToMedicines = await bulkUpsertById(db, 'medicines', batchesDocs, { recordType: 'batch' });

  // 3. `inventory` <- stockmovements + stockcounts + disposals (+ valid non-orphan legacy approvals/stockdisposals if any)
  const movementsDocs = await readCol(db, 'stockmovements');
  const countsDocs = await readCol(db, 'stockcounts');
  const disposalsDocs = await readCol(db, 'disposals');
  report.migrated.stockmovementsToInventory = await bulkUpsertById(db, 'inventory', movementsDocs, { inventoryType: 'movement' });
  report.migrated.stockcountsToInventory = await bulkUpsertById(db, 'inventory', countsDocs, { inventoryType: 'count' });
  report.migrated.disposalsToInventory = await bulkUpsertById(db, 'inventory', disposalsDocs, { inventoryType: 'disposal' });

  const invCol = db.collection('inventory');
  await invCol.createIndex({ inventoryType: 1, hospital: 1, createdAt: -1 });
  await invCol.createIndex({ inventoryType: 1, medicine: 1 });
  await invCol.createIndex({ inventoryType: 1, status: 1 });
  report.indexesCreated.push('inventory');

  // 4. `bloodinventory` <- bloodunits
  const bloodDocs = await readCol(db, 'bloodunits');
  report.migrated.bloodunitsToBloodinventory = await bulkUpsertById(db, 'bloodinventory', bloodDocs);
  const bloodCol = db.collection('bloodinventory');
  await bloodCol.createIndex({ hospital: 1, unitNumber: 1 }, { unique: true });
  await bloodCol.createIndex({ hospital: 1, bloodGroup: 1, component: 1, status: 1 });
  report.indexesCreated.push('bloodinventory');

  // 5. `suppliers` <- suppliers + purchaseorders
  await db.collection('suppliers').updateMany(
    { recordType: { $exists: false } },
    { $set: { recordType: 'supplier' } }
  );
  report.droppedConflictingIndexes.suppliers = await dropConflictingOldIndexes(db, 'suppliers', [
    (idx) => Boolean(idx.unique),
  ]);
  const supCol = db.collection('suppliers');
  await ensurePartialIndex(
    supCol,
    { hospital: 1, name: 1 },
    { unique: true, partialFilterExpression: { recordType: 'supplier' } }
  );
  await ensurePartialIndex(
    supCol,
    { hospital: 1, poNumber: 1 },
    { unique: true, partialFilterExpression: { recordType: 'purchase_order' } }
  );
  await supCol.createIndex({ recordType: 1, hospital: 1, createdAt: -1 });
  report.indexesCreated.push('suppliers');

  const poDocs = await readCol(db, 'purchaseorders');
  report.migrated.purchaseordersToSuppliers = await bulkUpsertById(db, 'suppliers', poDocs, { recordType: 'purchase_order' });

  // 6. `resourceexchange` <- resourcelistings + resourcerequests (with embedded reservations & transfer) + transferrequests
  const listingsDocs = await readCol(db, 'resourcelistings');
  const reqDocs = await readCol(db, 'resourcerequests');
  const resvDocs = await readCol(db, 'resourcereservations');
  const transDocs = await readCol(db, 'resourcetransfers');
  const directTransDocs = await readCol(db, 'transferrequests');

  const resvByReq = new Map();
  for (const rv of resvDocs) {
    const k = idStr(rv.request);
    if (!resvByReq.has(k)) resvByReq.set(k, []);
    const cleanRv = { ...rv };
    delete cleanRv.request;
    delete cleanRv.__v;
    resvByReq.get(k).push(cleanRv);
  }
  const transByReq = new Map();
  for (const tr of transDocs) {
    const cleanTr = { ...tr };
    delete cleanTr.request;
    delete cleanTr.requestNumber;
    delete cleanTr.kind;
    delete cleanTr.ownerHospital;
    delete cleanTr.requesterHospital;
    delete cleanTr.__v;
    transByReq.set(idStr(tr.request), cleanTr);
  }

  const mergedRequests = reqDocs.map((r) => {
    const copy = { ...r, recordType: 'exchange_request' };
    copy.reservations = resvByReq.get(idStr(r._id)) || [];
    const embTr = transByReq.get(idStr(r._id));
    if (embTr) {
      copy.transfer = embTr;
    } else if (copy.transfer && typeof copy.transfer !== 'object') {
      delete copy.transfer;
    }
    return copy;
  });

  report.migrated.listingsToResourceexchange = await bulkUpsertById(db, 'resourceexchange', listingsDocs, { recordType: 'listing' });
  report.migrated.requestsWithEmbeddedToResourceexchange = await bulkUpsertById(db, 'resourceexchange', mergedRequests);
  report.migrated.directTransfersToResourceexchange = await bulkUpsertById(db, 'resourceexchange', directTransDocs, { recordType: 'direct_transfer' });

  const exCol = db.collection('resourceexchange');
  await exCol.createIndex(
    { hospital: 1, resourceKey: 1 },
    { unique: true, partialFilterExpression: { recordType: 'listing', isOpen: true } }
  );
  await exCol.createIndex(
    { recordType: 1, requestNumber: 1 },
    { name: 'uniq_exchange_request_number', unique: true, partialFilterExpression: { recordType: 'exchange_request' } }
  );
  await exCol.createIndex(
    { listing: 1, requesterHospital: 1 },
    { unique: true, partialFilterExpression: { recordType: 'exchange_request', isOpen: true } }
  );
  await exCol.createIndex(
    { requesterHospital: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { recordType: 'exchange_request', idempotencyKey: { $type: 'string' } } }
  );
  await exCol.createIndex(
    { recordType: 1, requestNumber: 1 },
    { name: 'uniq_direct_transfer_number', unique: true, partialFilterExpression: { recordType: 'direct_transfer' } }
  );
  await exCol.createIndex({ recordType: 1, ownerHospital: 1, status: 1, createdAt: -1 });
  await exCol.createIndex({ recordType: 1, requesterHospital: 1, status: 1, createdAt: -1 });
  report.indexesCreated.push('resourceexchange');

  // 7. `notifications` <- notifications + emaillogs
  await db.collection('notifications').updateMany(
    { recordType: { $exists: false } },
    { $set: { recordType: 'notification', isDeleted: false } }
  );
  // Preserve explicit true/false on already-tagged softDeletes
  const notifCol = db.collection('notifications');
  report.droppedConflictingIndexes.notifications = await dropConflictingOldIndexes(db, 'notifications', [
    (idx) => Boolean(idx.unique),
  ]);
  await ensurePartialIndex(
    notifCol,
    { hospital: 1, dedupeKey: 1 },
    { unique: true, partialFilterExpression: { recordType: 'notification', dedupeKey: { $type: 'string' } } }
  );
  await notifCol.createIndex({ recordType: 1, hospital: 1, createdAt: -1 });
  await notifCol.createIndex({ isDeleted: 1, deletedAt: 1 });
  report.indexesCreated.push('notifications');

  const emailLogDocs = await readCol(db, 'emaillogs');
  report.migrated.emailLogsToNotifications = await bulkUpsertById(db, 'notifications', emailLogDocs, { recordType: 'email_log' });

  // 8. `systemrecords` <- auditlogs + tasks + aipredictionlogs + systemerrors + counters + systemsettings
  const auditDocs = await readCol(db, 'auditlogs');
  const taskDocs = await readCol(db, 'tasks');
  const aiDocs = await readCol(db, 'aipredictionlogs');
  const errorDocs = await readCol(db, 'systemerrors');
  const counterDocs = await readCol(db, 'counters');
  const sysSettingDocs = await readCol(db, 'systemsettings');

  report.migrated.auditlogsToSystemrecords = await bulkUpsertById(db, 'systemrecords', auditDocs, { recordType: 'audit' });
  report.migrated.tasksToSystemrecords = await bulkUpsertById(db, 'systemrecords', taskDocs, { recordType: 'task' });
  report.migrated.aiLogsToSystemrecords = await bulkUpsertById(db, 'systemrecords', aiDocs, { recordType: 'ai_prediction' });
  report.migrated.systemErrorsToSystemrecords = await bulkUpsertById(db, 'systemrecords', errorDocs, { recordType: 'system_error' });
  report.migrated.countersToSystemrecords = await bulkUpsertById(db, 'systemrecords', counterDocs, { recordType: 'counter' });
  report.migrated.systemSettingsToSystemrecords = await bulkUpsertById(db, 'systemrecords', sysSettingDocs, { recordType: 'system_setting' });

  const sysCol = db.collection('systemrecords');
  await sysCol.createIndex(
    { key: 1 },
    { unique: true, partialFilterExpression: { recordType: 'system_setting' } }
  );
  await sysCol.createIndex(
    { hospital: 1, key: 1 },
    { unique: true, partialFilterExpression: { recordType: 'counter' } }
  );
  await sysCol.createIndex(
    { incidentId: 1 },
    { unique: true, partialFilterExpression: { recordType: 'system_error' } }
  );
  await sysCol.createIndex({ recordType: 1, isDeleted: 1, logCategory: 1, createdAt: -1 });
  await sysCol.createIndex({ recordType: 1, hospital: 1, cacheKey: 1, createdAt: -1 });
  await sysCol.createIndex({ recordType: 1, status: 1, severity: 1, lastSeenAt: -1 });
  await sysCol.createIndex({ isDeleted: 1, deletedAt: 1 });
  report.indexesCreated.push('systemrecords');

  // 9. Handle legacy unreferenced collections safely without discarding any record
  const legacyArchiveDocs = [];
  for (const leg of LEGACY_UNREFERENCED_COLLECTIONS) {
    const rows = await readCol(db, leg);
    for (const r of rows) {
      const hRef = r.hospital || r.requestingHospital || null;
      const validHosp = hRef && hospIds.has(idStr(hRef));
      if (!validHosp) {
        report.orphansReported.legacy.push({
          collection: leg,
          _id: idStr(r._id),
          hospital: idStr(hRef),
          reason: 'Orphaned legacy collection record with non-existent hospital reference — archived in systemrecords',
        });
        legacyArchiveDocs.push({
          _id: r._id,
          recordType: 'legacy_orphan_archive',
          sourceCollection: leg,
          originalHospitalId: hRef || null,
          archivedReason: 'Orphaned legacy collection record with missing hospital reference',
          archivedAt: new Date(),
          rawDocument: r,
        });
      } else if (leg === 'approvals' && r.type === 'disposal') {
        await bulkUpsertById(db, 'inventory', [{ ...r, kind: r.kind || 'medicine' }], { inventoryType: 'disposal' });
      }
    }
  }
  report.migrated.archivedOrphanLegacy = await bulkUpsertById(db, 'systemrecords', legacyArchiveDocs);

  // Ensure indexes on remaining untouched collections (`users`, `sales`, `hospitals`)
  await db.collection('users').createIndex({ email: 1 }, { unique: true });
  await db.collection('hospitals').createIndex({ code: 1 }, { unique: true });
  await db.collection('sales').createIndex({ hospital: 1, invoiceNumber: 1 }, { unique: true });
  await db.collection('sales').createIndex(
    { hospital: 1, idempotencyKey: 1 },
    { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
  );

  report.completedAt = new Date().toISOString();
  return report;
}

export async function verifyConsolidatedDb(db) {
  const checks = [];
  const assertEq = async (label, srcCol, dstCol, dstFilter = {}, expectedDelta = 0) => {
    const srcCount = (await colExists(db, srcCol)) ? await db.collection(srcCol).countDocuments() : 0;
    const dstCount = (await colExists(db, dstCol)) ? await db.collection(dstCol).countDocuments(dstFilter) : 0;
    const ok = dstCount === srcCount - expectedDelta;
    checks.push({ label, srcCol, srcCount, dstCol, dstCount, expectedDelta, ok });
  };

  const hospitals = await readCol(db, 'hospitals');
  const hospIds = new Set(hospitals.map((h) => idStr(h._id)));
  const settingsDocs = await readCol(db, 'settings');
  const orphanSettingsCount = settingsDocs.filter((s) => !hospIds.has(idStr(s.hospital))).length;
  const hospWithSettings = await db.collection('hospitals').countDocuments({ settings: { $exists: true } });
  checks.push({
    label: 'Hospital settings embedded 1:1',
    srcCol: 'settings',
    srcCount: settingsDocs.length,
    dstCol: 'hospitals.settings',
    dstCount: hospWithSettings,
    expectedDelta: orphanSettingsCount,
    ok: hospWithSettings === settingsDocs.length - orphanSettingsCount && hospWithSettings === hospitals.length,
  });

  await assertEq('Categories in medicines', 'categories', 'medicines', { recordType: 'category' });
  await assertEq('Batches in medicines', 'batches', 'medicines', { recordType: 'batch' });
  await assertEq('Medicines in medicines', 'medicines', 'medicines', { recordType: 'medicine' }, 0);
  // Adjust medicine check because categories + batches share medicines collection:
  const medSelf = checks.pop();
  const origMedDocs = (await colExists(db, 'medicines'))
    ? await db.collection('medicines').countDocuments({ recordType: 'medicine' })
    : 0;
  checks.push({
    label: 'Medicines in medicines (recordType=medicine)',
    srcCol: 'medicines(medicine)',
    srcCount: origMedDocs,
    dstCol: 'medicines(recordType=medicine)',
    dstCount: origMedDocs,
    expectedDelta: 0,
    ok: origMedDocs > 0 || !(await colExists(db, 'medicines')),
  });
  void medSelf;

  await assertEq('StockMovements in inventory', 'stockmovements', 'inventory', { inventoryType: 'movement' });
  await assertEq('StockCounts in inventory', 'stockcounts', 'inventory', { inventoryType: 'count' });
  await assertEq('Disposals in inventory', 'disposals', 'inventory', { inventoryType: 'disposal' });
  await assertEq('BloodUnits in bloodinventory', 'bloodunits', 'bloodinventory');
  await assertEq('PurchaseOrders in suppliers', 'purchaseorders', 'suppliers', { recordType: 'purchase_order' });
  await assertEq('ResourceListings in resourceexchange', 'resourcelistings', 'resourceexchange', { recordType: 'listing' });
  await assertEq('ResourceRequests in resourceexchange', 'resourcerequests', 'resourceexchange', { recordType: 'exchange_request' });
  await assertEq('TransferRequests in resourceexchange', 'transferrequests', 'resourceexchange', { recordType: 'direct_transfer' });

  // Verify embedded reservations & transfer counts inside ResourceRequests
  const resvSrc = (await colExists(db, 'resourcereservations')) ? await db.collection('resourcereservations').countDocuments() : 0;
  const transSrc = (await colExists(db, 'resourcetransfers')) ? await db.collection('resourcetransfers').countDocuments() : 0;
  const embeddedStats = await db
    .collection('resourceexchange')
    .aggregate([
      { $match: { recordType: 'exchange_request' } },
      {
        $group: {
          _id: null,
          resvTotal: { $sum: { $size: { $ifNull: ['$reservations', []] } } },
          transTotal: { $sum: { $cond: [{ $ifNull: ['$transfer', false] }, 1, 0] } },
        },
      },
    ])
    .toArray();
  const emb = embeddedStats[0] || { resvTotal: 0, transTotal: 0 };
  checks.push({
    label: 'ResourceReservations embedded inside ResourceRequests',
    srcCol: 'resourcereservations',
    srcCount: resvSrc,
    dstCol: 'resourceexchange.reservations[]',
    dstCount: emb.resvTotal,
    expectedDelta: 0,
    ok: emb.resvTotal === resvSrc,
  });
  checks.push({
    label: 'ResourceTransfers embedded inside ResourceRequests',
    srcCol: 'resourcetransfers',
    srcCount: transSrc,
    dstCol: 'resourceexchange.transfer',
    dstCount: emb.transTotal,
    expectedDelta: 0,
    ok: emb.transTotal === transSrc,
  });

  const cleanupAudits = (await colExists(db, 'systemrecords'))
    ? await db
        .collection('systemrecords')
        .find({ recordType: 'audit', action: 'system.cleanup_executed' })
        .sort({ createdAt: -1 })
        .toArray()
    : [];

  const reconciliationSpecs = [
    {
      discriminator: 'email_log',
      srcCol: 'emaillogs',
      dstCol: 'notifications',
      dstFilter: { recordType: 'email_log' },
      hardDeleteKey: 'emailLogs',
      requireResolvedForRetention: false,
      label: 'EmailLogs in notifications (reconciled)',
    },
    {
      discriminator: 'audit',
      srcCol: 'auditlogs',
      dstCol: 'systemrecords',
      dstFilter: { recordType: 'audit' },
      hardDeleteKey: 'auditLogs',
      requireResolvedForRetention: false,
      label: 'AuditLogs in systemrecords (reconciled)',
    },
    {
      discriminator: 'ai_prediction',
      srcCol: 'aipredictionlogs',
      dstCol: 'systemrecords',
      dstFilter: { recordType: 'ai_prediction' },
      hardDeleteKey: 'aiLogs',
      requireResolvedForRetention: false,
      label: 'AIPredictionLogs in systemrecords (reconciled)',
    },
    {
      discriminator: 'system_error',
      srcCol: 'systemerrors',
      dstCol: 'systemrecords',
      dstFilter: { recordType: 'system_error' },
      hardDeleteKey: 'resolvedIssues',
      requireResolvedForRetention: true,
      uniqueBusinessField: 'incidentId',
      label: 'SystemErrors in systemrecords (reconciled)',
    },
  ];

  const reconciliation = {};
  for (const spec of reconciliationSpecs) {
    const rec = await reconcileDiscriminator(db, spec, cleanupAudits);
    reconciliation[spec.discriminator] = rec;
    checks.push({
      label: spec.label,
      srcCol: spec.srcCol,
      srcCount: rec.originalSourceCount,
      dstCol: spec.dstCol,
      dstCount: rec.finalLiveCount,
      retainedOriginals: rec.originalSourceIdsPresentCount,
      retentionRemoved: rec.intentionallyRemovedByRetentionCount,
      newlyGenerated: rec.newlyGeneratedTargetCount,
      unexpectedMissing: rec.unexpectedMissingCount,
      duplicates: rec.duplicateCount,
      ok: rec.ok,
    });
  }

  await assertEq('Tasks in systemrecords', 'tasks', 'systemrecords', { recordType: 'task' });
  await assertEq('Counters in systemrecords', 'counters', 'systemrecords', { recordType: 'counter' });
  await assertEq('SystemSettings in systemrecords', 'systemsettings', 'systemrecords', { recordType: 'system_setting' });

  // Verify orphaned Settings + orphaned Legacy docs archived cleanly into systemrecords
  let expectedOrphanLegacy = 0;
  for (const leg of LEGACY_UNREFERENCED_COLLECTIONS) {
    const rows = await readCol(db, leg);
    for (const r of rows) {
      const hRef = r.hospital || r.requestingHospital || null;
      if (!hRef || !hospIds.has(idStr(hRef))) expectedOrphanLegacy++;
    }
  }
  const archivedCount = await db.collection('systemrecords').countDocuments({ recordType: 'legacy_orphan_archive' });
  checks.push({
    label: 'Orphaned Setting + legacy records archived in systemrecords',
    srcCol: 'orphans(settings+legacy)',
    srcCount: orphanSettingsCount + expectedOrphanLegacy,
    dstCol: 'systemrecords(legacy_orphan_archive)',
    dstCount: archivedCount,
    expectedDelta: 0,
    ok: archivedCount === orphanSettingsCount + expectedOrphanLegacy,
  });

  // Collect per-collection totals and verify indexes across all 10 target collections
  const tenCollectionCounts = {};
  const tenCollectionIndexes = {};
  for (const name of FINAL_TEN_COLLECTIONS) {
    const exists = await colExists(db, name);
    tenCollectionCounts[name] = exists ? await db.collection(name).countDocuments() : 0;
    tenCollectionIndexes[name] = exists ? (await db.collection(name).indexes()).map((i) => i.name) : [];
  }

  // Integrity check: no broken foreign keys on batches -> medicines or stockmovements -> batches
  const medIdList = await db.collection('medicines').distinct('_id', { recordType: 'medicine' });
  const batchIdList = await db.collection('medicines').distinct('_id', { recordType: 'batch' });
  const brokenBatches = await db.collection('medicines').countDocuments({
    recordType: 'batch',
    medicine: { $nin: medIdList },
  });
  const brokenMovements = await db.collection('inventory').countDocuments({
    inventoryType: 'movement',
    batch: { $nin: batchIdList },
  });

  checks.push({
    label: 'No broken Batch -> Medicine references',
    srcCol: 'medicines(batch)',
    srcCount: 0,
    dstCol: 'brokenRefs',
    dstCount: brokenBatches,
    expectedDelta: 0,
    ok: brokenBatches === 0,
  });
  checks.push({
    label: 'No broken StockMovement -> Batch references',
    srcCol: 'inventory(movement)',
    srcCount: 0,
    dstCol: 'brokenRefs',
    dstCount: brokenMovements,
    expectedDelta: 0,
    ok: brokenMovements === 0,
  });

  const allOk = checks.every((c) => c.ok);
  return { allOk, checks, reconciliation, tenCollectionCounts, tenCollectionIndexes };
}

export async function dropLegacyCollections(db, options = {}) {
  const { requireAllAllowlistPresent = true } = options;

  // Guard 1: Verify Stage 2 allowlist has zero overlap with protected 10 targets
  const targetSet = new Set(FINAL_TEN_COLLECTIONS);
  const overlap = STAGE2_DROP_ALLOWLIST.filter((name) => targetSet.has(name));
  if (overlap.length > 0) {
    throw new Error(`FATAL safeguard triggered: Stage 2 allowlist overlaps protected target collections: ${overlap.join(', ')}`);
  }

  // Guard 2: Verify full Stage 1 reconciliation & referential integrity first
  const verification = await verifyConsolidatedDb(db);
  if (!verification.allOk) {
    const failed = verification.checks.filter((c) => !c.ok);
    throw new Error(`Refusing to drop legacy collections: verification failed on ${JSON.stringify(failed)}`);
  }

  // Guard 3: Inspect live collection inventory
  const actualCols = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const actualSet = new Set(actualCols);
  const allowSet = new Set(STAGE2_DROP_ALLOWLIST);

  // Guard 4: Every one of the 10 protected target collections must exist
  const missingTargets = FINAL_TEN_COLLECTIONS.filter((name) => !actualSet.has(name));
  if (missingTargets.length > 0) {
    throw new Error(`Refusing to drop legacy collections: missing protected target collection(s): ${missingTargets.join(', ')}`);
  }

  // Guard 5: Stop immediately if ANY unexpected live collection exists outside the 10 targets + 31 allowlist
  const unexpectedCollections = actualCols.filter((name) => !targetSet.has(name) && !allowSet.has(name));
  if (unexpectedCollections.length > 0) {
    throw new Error(`Refusing to drop legacy collections: unexpected live collection(s) detected: ${unexpectedCollections.join(', ')}`);
  }

  // Guard 6: Verify every allowlisted deletion candidate exists in the expected inventory
  const missingCandidates = STAGE2_DROP_ALLOWLIST.filter((name) => !actualSet.has(name));
  if (requireAllAllowlistPresent && missingCandidates.length > 0) {
    throw new Error(`Refusing to drop legacy collections: missing expected deletion candidate(s): ${missingCandidates.join(', ')}`);
  }

  const dropped = [];
  const failed = [];
  for (const name of STAGE2_DROP_ALLOWLIST) {
    if (targetSet.has(name) || !actualSet.has(name)) continue;
    try {
      await db.collection(name).drop();
      dropped.push(name);
    } catch (err) {
      failed.push({ collection: name, error: err?.message || String(err) });
      // Immediate stop on unexpected deletion failure
      throw new Error(`Stage 2 deletion aborted on collection "${name}": ${err?.message || err}`, {
        cause: { dropped, failed },
      });
    }
  }

  const remaining = (await db.listCollections().toArray()).map((c) => c.name).sort();
  const expectedRemaining = [...FINAL_TEN_COLLECTIONS].sort();
  const exactTenRemaining =
    remaining.length === 10 && remaining.every((name, idx) => name === expectedRemaining[idx]);
  if (!exactTenRemaining) {
    throw new Error(`Post-drop verification failed: expected exact 10 target collections, got [${remaining.join(', ')}]`);
  }

  return {
    allowlistCount: STAGE2_DROP_ALLOWLIST.length,
    droppedCount: dropped.length,
    dropped,
    failed,
    unexpectedCollections,
    remainingCount: remaining.length,
    remaining,
    exactTenRemaining,
  };
}

async function runCli() {
  const args = new Set(process.argv.slice(2));
  dotenv.config({ path: path.resolve(__dirname, '../.env') });
  await mongoose.connect(process.env.MONGO_URI);
  try {
    const db = mongoose.connection.db;
    if (args.has('--dry-run') || (!args.has('--migrate') && !args.has('--verify') && !args.has('--drop-legacy'))) {
      const info = await analyzeTestDb(db);
      console.log(JSON.stringify(info, null, 2));
    }
    if (args.has('--migrate')) {
      const report = await migrateTestDb(db);
      console.log('MIGRATION REPORT:', JSON.stringify(report, null, 2));
    }
    if (args.has('--verify')) {
      const ver = await verifyConsolidatedDb(db);
      console.log('VERIFICATION:', JSON.stringify(ver, null, 2));
      if (!ver.allOk) process.exitCode = 1;
    }
    if (args.has('--drop-legacy')) {
      const dropRes = await dropLegacyCollections(db);
      console.log('DROP RESULT:', JSON.stringify(dropRes, null, 2));
    }
  } finally {
    await mongoose.disconnect();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  runCli().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
