// Hospital Admin: profile + departments of OWN hospital.
import Hospital from '../models/Hospital.js';
import User from '../models/User.js';
import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { audit } from '../utils/audit.js';

export const getMyHospital = asyncHandler(async (req, res) => {
  const [h, staff] = await Promise.all([Hospital.findById(req.hospitalId).lean(), User.countDocuments({ hospital: req.hospitalId, isActive: true })]);
  if (h) {
    if (!h.addressLine1 && h.address) h.addressLine1 = h.address;
    if (!h.country) h.country = 'India';
  }
  ok(res, { ...h, activeUsers: staff });
});

export const updateMyHospital = asyncHandler(async (req, res) => {
  const h = await Hospital.findById(req.hospitalId);
  for (const f of ['name', 'registrationNumber', 'type', 'addressLine1', 'addressLine2', 'address', 'city', 'state', 'country', 'pincode', 'phone', 'email', 'hasBloodBank']) {
    if (req.body[f] !== undefined) h[f] = req.body[f];
  }
  if (Array.isArray(req.body.departments)) {
    const seen = new Set();
    h.departments = req.body.departments.filter((d) => d.name?.trim()).map((d) => {
      const name = d.name.trim();
      if (seen.has(name.toLowerCase())) throw new AppError(`Department "${name}" is listed twice`, 400);
      seen.add(name.toLowerCase());
      return { name, headName: d.headName?.trim(), phone: d.phone?.trim() };
    });
  }
  await h.save();
  audit(req, 'hospital.update', { entity: 'Hospital', id: h._id, summary: 'Hospital profile / departments updated' });
  ok(res, h, 'Hospital profile saved');
});
