// Super Admin: monitoring ONLY. These handlers read aggregates and a minimal request list; the Super Admin cannot approve, reserve,
// dispatch, complete or touch stock (those routes are not authorised for the role). No contact details, reasons, batch numbers,
// bag numbers or stock levels are returned.
import AuditLog from '../models/AuditLog.js';
import Hospital from '../models/Hospital.js';
import ResourceListing from '../models/ResourceListing.js';
import ResourceRequest from '../models/ResourceRequest.js';
import { DAY, asyncHandler, escapeRegex, ok } from '../utils/helpers.js';
import { unscoped } from '../lib/tenant.js';
import { KINDS, REQUEST_STATUS } from '../utils/exchangeRules.js';
import { pageOf } from './exchangeListingController.js';

const idStr = (x) => String(x?._id || x);

export const summary = asyncHandler(async (req, res) => {
  const data = await unscoped(async () => {
    const since = new Date(Date.now() - 30 * DAY);
    const [listingRows, requestRows, pubRows, sentRows, recvRows, doneRows, byDay] = await Promise.all([
      ResourceListing.aggregate([{ $group: { _id: { kind: '$kind', status: '$status' }, n: { $sum: 1 } } }]),
      ResourceRequest.aggregate([{ $group: { _id: { kind: '$kind', status: '$status' }, n: { $sum: 1 } } }]),
      ResourceListing.aggregate([{ $group: { _id: '$hospital', n: { $sum: 1 } } }]),
      ResourceRequest.aggregate([{ $group: { _id: '$requesterHospital', n: { $sum: 1 } } }]),
      ResourceRequest.aggregate([{ $group: { _id: '$ownerHospital', n: { $sum: 1 } } }]),
      ResourceRequest.aggregate([{ $match: { status: 'COMPLETED' } }, { $group: { _id: '$ownerHospital', n: { $sum: 1 } } }]),
      ResourceRequest.aggregate([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: process.env.TZ_NAME || 'Asia/Kolkata' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    ]);
    const tally = (rows, key) => rows.reduce((o, r) => ({ ...o, [r._id[key]]: (o[r._id[key]] || 0) + r.n }), {});
    const maps = { published: pubRows, sent: sentRows, received: recvRows, completedGiven: doneRows };
    const per = new Map();
    for (const [k, rows] of Object.entries(maps)) for (const r of rows) per.set(idStr(r._id), { ...(per.get(idStr(r._id)) || {}), [k]: r.n });
    const hospitals = await Hospital.find({ _id: { $in: [...per.keys()] } }).select('name code city').lean();
    const top = hospitals.map((h) => ({ _id: h._id, name: h.name, code: h.code, city: h.city, published: 0, sent: 0, received: 0, completedGiven: 0, ...per.get(String(h._id)) }))
      .sort((a, b) => (b.published + b.sent + b.received) - (a.published + a.sent + a.received)).slice(0, 15);
    const openListings = listingRows.filter((r) => ['ACTIVE', 'PAUSED', 'EXHAUSTED', 'UNAVAILABLE'].includes(r._id.status)).reduce((s, r) => s + r.n, 0);
    return {
      listings: { total: listingRows.reduce((s, r) => s + r.n, 0), open: openListings, byKind: tally(listingRows, 'kind'), byStatus: tally(listingRows, 'status') },
      requests: { total: requestRows.reduce((s, r) => s + r.n, 0), byKind: tally(requestRows, 'kind'), byStatus: tally(requestRows, 'status') },
      participation: { hospitals: per.size, publishing: pubRows.length, requesting: sentRows.length, top },
      byDay: byDay.map((d) => ({ date: d._id, count: d.count })),
    };
  });
  ok(res, data);
});

// GET /api/exchange/admin/requests?status=&kind=&search=&page=&limit=
export const requests = asyncHandler(async (req, res) => {
  const filter = {};
  if (req.query.status && REQUEST_STATUS[req.query.status]) filter.status = req.query.status;
  if (req.query.kind && KINDS.includes(req.query.kind)) filter.kind = req.query.kind;
  if (req.query.search && String(req.query.search).trim()) filter.requestNumber = new RegExp(escapeRegex(String(req.query.search).trim()), 'i');
  const { page, limit } = pageOf(req, 15);
  const [total, rows] = await Promise.all([ResourceRequest.countDocuments(filter), ResourceRequest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit).lean()]);
  const hs = await Hospital.find({ _id: { $in: rows.flatMap((r) => [r.ownerHospital, r.requesterHospital]) } }).select('name code').lean();
  const hMap = new Map(hs.map((h) => [String(h._id), h]));
  const items = rows.map((r) => ({
    _id: r._id, requestNumber: r.requestNumber, kind: r.kind, resourceType: r.resourceType, urgency: r.urgency, status: r.status,
    resource: String(r.kind || '').toLowerCase() === 'medicine'
      ? (`${r.medicine?.name || ''}${r.medicine?.strength ? ' ' + r.medicine.strength : ''}`.trim() || r.resourceType || 'Medicine')
      : (`${r.blood?.bloodGroup || ''} ${r.blood?.component || ''}`.trim() || r.resourceType || 'Blood'),
    requestedQuantity: r.requestedQuantity, approvedQuantity: r.approvedQuantity,
    ownerHospital: hMap.get(String(r.ownerHospital)) ? { name: hMap.get(String(r.ownerHospital)).name, code: hMap.get(String(r.ownerHospital)).code } : null,
    requesterHospital: hMap.get(String(r.requesterHospital)) ? { name: hMap.get(String(r.requesterHospital)).name, code: hMap.get(String(r.requesterHospital)).code } : null,
    createdAt: r.createdAt, updatedAt: r.updatedAt,
  }));
  ok(res, { items, total, page, pages: Math.max(1, Math.ceil(total / limit)), limit });
});

// GET /api/exchange/admin/audit  (exchange events only; anonymized summaries, no employee names)
export const audit = asyncHandler(async (req, res) => {
  const rows = await AuditLog.find({ action: /^exchange\./ }).populate('hospital', 'name code').sort({ createdAt: -1 }).limit(Math.min(Number(req.query.limit) || 100, 300)).lean();
  ok(res, rows.map((a) => ({ _id: a._id, action: a.action, summary: a.summary, hospital: a.hospital ? { name: a.hospital.name, code: a.hospital.code } : null, createdAt: a.createdAt })));
});
