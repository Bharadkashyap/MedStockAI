import AuditLog from '../models/AuditLog.js';
import { classifyAuditCategory } from '../config/retention.js';

// Fire-and-forget audit entry. Never blocks or breaks the request.
//   audit(req, 'medicine.create', { entity: 'Medicine', id: med._id, summary: 'Added Paracetamol', details: {...} })
// Super Admin actions that target a hospital can pass `hospital` explicitly.
export function audit(
  req,
  action,
  { entity, id, summary, details, hospital, logCategory, isProtected = false, protectionReason = null } = {}
) {
  const u = req?.user;
  const doc = {
    user: u?._id,
    userName: u?.name,
    role: u?.role,
    action,
    entity,
    entityId: id ? String(id) : undefined,
    summary,
    details,
    ip: req?.headers?.['x-forwarded-for']?.split(',')[0]?.trim() || req?.ip,
    isProtected: Boolean(isProtected),
    protectionReason: protectionReason || null,
  };
  if (hospital) doc.hospital = hospital;
  doc.logCategory = logCategory || classifyAuditCategory(doc);
  return AuditLog.create(doc).catch((e) => console.error('Audit log failed:', e.message));
}
