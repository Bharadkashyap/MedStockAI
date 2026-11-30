// The 4 roles of MedStock AI. Keep this file as the single source of truth.
export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  HOSPITAL_ADMIN: 'hospital_admin',
  PHARMACIST: 'pharmacist',
  BLOOD_BANK: 'blood_bank_staff',
};
export const ROLE_LIST = Object.values(ROLES);
export const HOSPITAL_ROLES = [ROLES.HOSPITAL_ADMIN, ROLES.PHARMACIST, ROLES.BLOOD_BANK];
export const STAFF_ROLES = [ROLES.PHARMACIST, ROLES.BLOOD_BANK]; // accounts a Hospital Admin may create

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  hospital_admin: 'Hospital Admin',
  pharmacist: 'Pharmacist',
  blood_bank_staff: 'Blood Bank Staff',
};

// Human-readable permission summary (served to Super Admin at GET /api/admin/roles).
// The real enforcement is in routes/index.js (authorize(...)) and in the controllers.
export const PERMISSION_MATRIX = [
  { feature: 'System management', super_admin: 'Yes', hospital_admin: 'No', pharmacist: 'No', blood_bank_staff: 'No' },
  { feature: 'Hospital management', super_admin: 'All hospitals', hospital_admin: 'Own hospital', pharmacist: 'No', blood_bank_staff: 'No' },
  { feature: 'User management', super_admin: 'All system users', hospital_admin: 'Own hospital users', pharmacist: 'No', blood_bank_staff: 'No' },
  { feature: 'Medicine management', super_admin: 'Reports / oversight', hospital_admin: 'Summary / approval', pharmacist: 'Yes', blood_bank_staff: 'No' },
  { feature: 'Blood management', super_admin: 'Reports / oversight', hospital_admin: 'Summary / approval', pharmacist: 'No', blood_bank_staff: 'Yes' },
  { feature: 'QR / barcode scanning', super_admin: 'No stock to scan', hospital_admin: 'Yes', pharmacist: 'Yes (medicine)', blood_bank_staff: 'Yes (blood)' },
  { feature: 'Medicine requests', super_admin: 'Monitor', hospital_admin: 'Approve / manage', pharmacist: 'Create / track / respond', blood_bank_staff: 'No' },
  { feature: 'Blood requests', super_admin: 'Monitor', hospital_admin: 'Approve / manage', pharmacist: 'No', blood_bank_staff: 'Create / track / respond' },
  { feature: 'Stock transfer approval', super_admin: 'System-level policy', hospital_admin: 'Final approval', pharmacist: 'No final approval', blood_bank_staff: 'No final approval' },
  { feature: 'Disposal finalisation / stock delete', super_admin: 'No', hospital_admin: 'Yes', pharmacist: 'Report only', blood_bank_staff: 'Quarantine / report only' },
  { feature: 'Inventory reports', super_admin: 'All hospitals', hospital_admin: 'Own hospital', pharmacist: 'Medicine inventory', blood_bank_staff: 'Blood inventory' },
  { feature: 'Audit logs', super_admin: 'All system logs', hospital_admin: 'Own hospital', pharmacist: 'Own activity', blood_bank_staff: 'Own activity' },
  { feature: 'Emergency Resource Exchange', super_admin: 'Monitor only', hospital_admin: 'Publish, approve / reject, cancel', pharmacist: 'Medicines: publish, request, prepare, dispatch, receive', blood_bank_staff: 'Blood: publish, request, issue checks, dispatch, receive' },
];
