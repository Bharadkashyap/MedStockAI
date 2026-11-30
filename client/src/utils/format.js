export const money = (n) => `₹${Number(n || 0).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const num = (n) => Number(n || 0).toLocaleString('en-IN');
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const fmtMonth = (d) => (d ? new Date(d).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }) : '-');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
export const shortDay = (iso) => new Date(iso + 'T00:00:00').toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
export const toInputDate = (d) => new Date(d).toISOString().slice(0, 10);
export const daysAgoInput = (n) => toInputDate(Date.now() - n * 86400000);
export const newKey = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

export const MOVEMENT_LABELS = {
  purchase_in: 'Purchase received', manual_in: 'Stock in', sale_out: 'Sale', sale_return: 'Bill returned / cancelled', damage_out: 'Damaged', expired_writeoff: 'Expired write-off',
  adjustment_out: 'Adjustment', supplier_return: 'Returned to supplier', transfer_out: 'Transferred out', transfer_in: 'Transferred in',
};

export const expiryText = (daysLeft, status) => {
  if (status === 'expired') return `Expired ${Math.abs(daysLeft)}d ago`;
  if (daysLeft === 0) return 'Expires today';
  if (daysLeft === 1) return 'Expires tomorrow';
  return `${daysLeft} days left`;
};

export const ROLE_LABELS = { super_admin: 'Super Admin', hospital_admin: 'Hospital Admin', pharmacist: 'Pharmacist', blood_bank_staff: 'Blood Bank Staff' };
export const ROLE_TONES = { super_admin: 'red', hospital_admin: 'purple', pharmacist: 'teal', blood_bank_staff: 'blue' };
export const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
export const BLOOD_COMPONENTS = ['Whole Blood', 'Packed Red Cells', 'Platelets', 'Fresh Frozen Plasma', 'Cryoprecipitate'];
export const REQUEST_STATUS = { pending: ['amber', 'Pending'], accepted: ['blue', 'Approved'], processing: ['gray', 'Processing'], dispatched: ['purple', 'Dispatched'], received: ['green', 'Received'], rejected: ['red', 'Rejected'], cancelled: ['gray', 'Cancelled'] };
export const URGENCY = { routine: ['gray', 'Routine'], urgent: ['amber', 'Urgent'], emergency: ['red', 'Emergency'] };
