// Runs a multi-document change as ONE unit.
//
//  * MongoDB Atlas / any replica set  -> a real multi-document transaction (all or nothing, retried on write conflicts).
//  * Standalone MongoDB (local dev)   -> transactions do not exist there, so every step uses an atomic conditional update
//    (stock can never go negative) and registers an `undo` that is run in reverse order if a later step fails.
//
// Usage:  await runAtomic(async (tx) => {
//           await Model.updateOne(filter, update, { session: tx.session });   // tx.session is null on standalone
//           tx.undo(() => Model.updateOne(filter, inverseUpdate));              // ignored inside a real transaction
//         });
// Set EXCHANGE_USE_TRANSACTIONS=false to force the fallback (used by the tests to cover both modes).
import mongoose from 'mongoose';

let cached;
export async function supportsTransactions() {
  if (process.env.EXCHANGE_USE_TRANSACTIONS === 'false') return false;
  if (cached !== undefined) return cached;
  try {
    const admin = mongoose.connection.db.admin();
    let h;
    try { h = await admin.command({ hello: 1 }); } catch { h = await admin.command({ isMaster: 1 }); }
    cached = !!(h.setName || h.msg === 'isdbgrid');
  } catch {
    cached = false;
  }
  return cached;
}
export const resetTransactionSupportCache = () => { cached = undefined; };

export async function runAtomic(fn) {
  if (await supportsTransactions()) {
    const session = await mongoose.startSession();
    try {
      let out;
      await session.withTransaction(async () => { out = await fn({ session, undo: () => {} }); });
      return out;
    } finally {
      await session.endSession();
    }
  }
  const undos = [];
  try {
    return await fn({ session: null, undo: (f) => undos.push(f) });
  } catch (err) {
    for (const u of undos.reverse()) {
      try { await u(); } catch (e) { console.error('Exchange rollback step failed:', e.message); }
    }
    throw err;
  }
}

// helpers so call sites stay short: opt(tx) -> { session }, sess(tx) -> value for query.session()
export const opt = (tx, extra = {}) => ({ ...extra, session: tx.session || undefined });
export const sess = (tx) => tx.session || null;
