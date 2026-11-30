import AuditLog from '../models/AuditLog.js';

// Fire-and-forget audit entry. Never blocks or breaks the request.
//   audit(req, 'medicine.create', { entity: 'Medicine', id: med._id, summary: 'Added Paracetamol', details: {...} })
// Super Admin actions that target a hospital can pass `hospital` explicitly.
export function audit(req, action, { entity, id, summary, details, hospital } = {}) {
  const u = req.user;
  const doc = {
    user: u?._id, userName: u?.name, role: u?.role, action, entity, entityId: id ? String(id) : undefined, summary, details,
    ip: req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.ip,
  };
  if (hospital) doc.hospital = hospital;
  return AuditLog.create(doc).catch((e) => console.error('Audit log failed:', e.message));
}
