// Multi-hospital data isolation.
//
// Every request runs inside an AsyncLocalStorage context that holds the logged-in user's hospital id.
// The Mongoose plugin below then adds `hospital: <id>` to EVERY query / aggregate / insert on a tenant model,
// so no controller can accidentally read or write another hospital's data.
//   * Hospital users  -> context hospital = their hospital  -> all queries are scoped.
//   * Super Admin     -> no hospital in context             -> queries are NOT scoped (system-wide oversight).
//   * Cross-hospital features (network search, transfers) use `unscoped(fn)` on purpose.
import { AsyncLocalStorage } from 'node:async_hooks';
import mongoose from 'mongoose';

const als = new AsyncLocalStorage();

export const currentHospital = () => als.getStore()?.hospital || null;
export const runWithHospital = (hospital, fn) => als.run({ hospital: hospital ? String(hospital) : null }, fn);
// `await` inside the callback matters: a Mongoose query is lazy, it must be executed INSIDE the context.
export const unscoped = (fn) => als.run({ hospital: null }, async () => await fn());

const QUERY_OPS = [
  'find', 'findOne', 'findOneAndUpdate', 'findOneAndDelete', 'findOneAndReplace',
  'countDocuments', 'distinct', 'updateOne', 'updateMany', 'replaceOne', 'deleteOne', 'deleteMany',
];

export default function tenantPlugin(schema) {
  schema.add({ hospital: { type: mongoose.Schema.Types.ObjectId, ref: 'Hospital', index: true } });

  schema.pre(QUERY_OPS, function () {
    const h = currentHospital();
    if (h) this.where({ hospital: h });
  });

  schema.pre('aggregate', function () {
    const h = currentHospital();
    if (h) this.pipeline().unshift({ $match: { hospital: new mongoose.Types.ObjectId(h) } });
  });

  schema.pre('save', function () {
    const h = currentHospital();
    if (h && !this.hospital) this.hospital = h;
  });

  schema.pre('insertMany', function (next, docs) {
    const h = currentHospital();
    if (h) for (const d of Array.isArray(docs) ? docs : [docs]) if (!d.hospital) d.hospital = h;
    next();
  });
}
