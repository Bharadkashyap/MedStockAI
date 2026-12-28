import { Router } from 'express';
import { protect, authorize } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { authLimiter, resendLimiter } from '../middleware/rateLimit.js';
import { ROLES } from '../config/roles.js';
import * as auth from '../controllers/authController.js';
import * as users from '../controllers/userController.js';
import * as cats from '../controllers/categoryController.js';
import * as meds from '../controllers/medicineController.js';
import * as stock from '../controllers/stockController.js';
import * as suppliers from '../controllers/supplierController.js';
import * as po from '../controllers/purchaseOrderController.js';
import * as sales from '../controllers/saleController.js';
import * as notif from '../controllers/notificationController.js';
import * as settings from '../controllers/settingController.js';
import * as dash from '../controllers/dashboardController.js';
import * as reports from '../controllers/reportController.js';
import * as ai from '../controllers/aiController.js';
import * as hospital from '../controllers/hospitalController.js';
import * as blood from '../controllers/bloodController.js';
import * as network from '../controllers/networkController.js';
import * as requests from '../controllers/requestController.js';
import * as disposals from '../controllers/disposalController.js';
import * as counts from '../controllers/countController.js';
import * as tasks from '../controllers/taskController.js';
import * as scanner from '../controllers/scanController.js';
import * as auditLog from '../controllers/auditController.js';
import * as admin from '../controllers/adminController.js';
import * as exListings from '../controllers/exchangeListingController.js';
import * as exRequests from '../controllers/exchangeRequestController.js';
import * as exAdmin from '../controllers/exchangeAdminController.js';
import * as systemErrors from '../controllers/systemErrorController.js';

const { SUPER_ADMIN: SA, HOSPITAL_ADMIN: HA, PHARMACIST: PH, BLOOD_BANK: BB } = ROLES;
const router = Router();

// Who may call what. This file is the single place to read the permission rules.
const superAdmin = authorize(SA);
const hospitalAdmin = authorize(HA);
const pharmacist = authorize(PH);
const bloodStaff = authorize(BB);
const anyHospital = authorize(HA, PH, BB);
const medicineSide = authorize(HA, PH); // Hospital Admin (summary / approval) + Pharmacist (operations)
const bloodSide = authorize(HA, BB);

// ---- Public ----
router.post('/auth/login', authLimiter, validate({ email: { required: true, type: 'email', label: 'Email' }, password: { required: true, label: 'Password' } }), auth.login);
router.post('/auth/verify-otp', authLimiter, validate({ otp: { required: true, label: 'Verification Code' } }), auth.verifyOtp);
router.post('/auth/verify-totp', authLimiter, auth.verifyTotp);
router.post('/auth/resend-otp', resendLimiter, auth.resendOtp);
router.post('/auth/forgot-password', authLimiter, validate({ email: { required: true, type: 'email', label: 'Email' } }), auth.forgotPassword);
router.post('/auth/reset-password', authLimiter, validate({ token: { required: true, label: 'Token' }, newPassword: { required: true, minLength: 6, label: 'New Password' } }), auth.resetPassword);
router.post('/auth/register-hospital', auth.registerHospital);
router.post('/system-errors/client', systemErrors.reportClientError);

// Everything below needs a valid JWT (and an approved hospital for hospital users)
router.use(protect);
router.get('/auth/me', auth.me);
router.post('/auth/logout', auth.logout);
router.put('/auth/profile', validate({ name: { required: true, label: 'Name' } }), auth.updateProfile);
router.get('/auth/2fa/status', auth.getTwoFactorStatus);
router.post('/auth/2fa/setup', authLimiter, auth.setupTwoFactor);
router.post('/auth/2fa/enable', authLimiter, validate({ code: { required: true, label: 'Authenticator Code' } }), auth.enableTwoFactor);
router.post('/auth/2fa/disable', authLimiter, validate({ password: { required: true, label: 'Password' } }), auth.disableTwoFactor);
router.post('/auth/2fa/backup-codes', authLimiter, validate({ password: { required: true, label: 'Password' }, code: { required: true, label: 'Authenticator Code' } }), auth.regenerateBackupCodes);
router.post('/auth/password-change/request-otp', resendLimiter, auth.requestPasswordChangeOtp);
router.post('/auth/password-change/verify-otp', authLimiter, auth.verifyPasswordChangeOtp);
router.put('/auth/password-change', authLimiter, auth.changePassword);
router.put('/auth/password', auth.changePassword);
router.get('/audit/summary', authorize(SA, HA), auditLog.auditSummary);
router.get('/audit', auditLog.listAudit);
router.get('/audit/:id', auditLog.getAudit);

// =====================================================================  SUPER ADMIN
router.get('/system-errors', superAdmin, systemErrors.getSystemErrors);
router.patch('/system-errors/bulk-status', superAdmin, systemErrors.bulkUpdateSystemErrorStatus);
router.post('/system-errors/bulk-delete', superAdmin, systemErrors.bulkSoftDeleteSystemErrors);
router.get('/system-errors/:id', superAdmin, systemErrors.getSystemErrorById);
router.patch('/system-errors/:id/status', superAdmin, systemErrors.updateSystemErrorStatus);
router.delete('/system-errors/:id', superAdmin, systemErrors.softDeleteSystemError);
router.get('/system-errors/:id/history', superAdmin, systemErrors.getSystemErrorHistory);

router.get('/admin/overview', superAdmin, admin.overview);
router.get('/admin/inventory', superAdmin, admin.inventory);
router.get('/admin/requests', superAdmin, admin.requests);
router.get('/admin/hospitals', superAdmin, admin.listHospitals);
router.post('/admin/hospitals', superAdmin, admin.createHospital);
router.get('/admin/hospitals/:id', superAdmin, admin.getHospital);
router.put('/admin/hospitals/:id', superAdmin, admin.updateHospital);
router.patch('/admin/hospitals/:id/status', superAdmin, validate({ status: { required: true, enum: ['approved', 'suspended', 'deactivated', 'rejected'], label: 'Status' } }), admin.setHospitalStatus);
router.get('/admin/users/summary', superAdmin, admin.getUserSummary);
router.get('/admin/users', superAdmin, admin.listUsers);
router.get('/admin/users/:id', superAdmin, admin.getUser);
router.post('/admin/users', superAdmin, validate({ name: { required: true, label: 'Name' }, email: { required: true, type: 'email', label: 'Email' }, password: { required: true, minLength: 6, label: 'Password' }, role: { required: true, label: 'Role' } }), admin.createUser);
router.put('/admin/users/:id', superAdmin, admin.updateUser);
router.delete('/admin/users/:id', superAdmin, admin.deleteUser);
router.get('/admin/roles', superAdmin, admin.roles);
router.get('/admin/email-logs', superAdmin, settings.getEmailLogs);
router.get('/admin/system-settings', superAdmin, admin.getSystemSettingsHandler);
router.put('/admin/system-settings', superAdmin, admin.updateSystemSettings);
router.get('/admin/retention', superAdmin, admin.getRetentionSettings);
router.put('/admin/retention', superAdmin, admin.updateRetentionSettingsHandler);
router.post('/admin/retention/cleanup', superAdmin, admin.triggerManualCleanup);
router.get('/admin/retention/deleted', superAdmin, admin.getSoftDeletedRecordsHandler);

// =====================================================================  HOSPITAL USERS (data is isolated per hospital)
router.get('/dashboard', anyHospital, dash.dashboard);
router.get('/settings', anyHospital, settings.getSettingsHandler);
router.put('/settings', hospitalAdmin, settings.updateSettings);
router.get('/settings/email-logs', hospitalAdmin, settings.getEmailLogs);
router.post('/settings/test-email', hospitalAdmin, settings.testEmailDelivery);
router.post('/reports/send-summary', hospitalAdmin, settings.triggerInventoryReport);

// ---- Hospital profile & staff (Hospital Admin) ----
router.get('/hospital', anyHospital, hospital.getMyHospital);
router.put('/hospital', hospitalAdmin, hospital.updateMyHospital);
router.get('/users/staff', hospitalAdmin, users.listStaffBrief);
router.get('/users', hospitalAdmin, users.listUsers);
router.get('/users/:id', hospitalAdmin, users.getUser);
router.post('/users', hospitalAdmin, validate({ name: { required: true, label: 'Name' }, email: { required: true, type: 'email', label: 'Email' }, password: { required: true, minLength: 6, label: 'Password' }, role: { required: true, label: 'Role' } }), users.createUser);
router.put('/users/:id', hospitalAdmin, users.updateUser);
router.delete('/users/:id', hospitalAdmin, users.deleteUser);
router.post('/users/:id/reset-2fa', hospitalAdmin, authLimiter, users.resetUserTwoFactor);

// ---- Categories ----
router.get('/categories', medicineSide, cats.listCategories);
router.post('/categories', pharmacist, validate({ name: { required: true, label: 'Category name' } }), cats.createCategory);
router.put('/categories/:id', pharmacist, validate({ name: { required: true, label: 'Category name' } }), cats.updateCategory);
router.delete('/categories/:id', hospitalAdmin, cats.deleteCategory);

// ---- Medicines (Pharmacist adds / edits, Hospital Admin may delete) ----
const medRules = { name: { required: true, label: 'Name' }, category: { required: true, label: 'Category' }, mrp: { required: true, type: 'number', min: 0, label: 'MRP' }, reorderLevel: { type: 'number', min: 0, label: 'Reorder level' } };
router.get('/medicines', medicineSide, meds.listMedicines);
router.get('/medicines/barcode/:code', medicineSide, meds.lookupByBarcode);
router.get('/medicines/:id', medicineSide, meds.getMedicine);
router.post('/medicines', pharmacist, validate(medRules), meds.createMedicine);
router.put('/medicines/:id', pharmacist, validate(medRules), meds.updateMedicine);
router.delete('/medicines/:id', hospitalAdmin, meds.deleteMedicine);

// ---- Stock / batches: Pharmacist receives stock; removing stock needs the Hospital Admin (or a disposal approval) ----
router.get('/stock/batches', medicineSide, stock.listBatches);
router.post('/stock/batches/:id/barcode', medicineSide, stock.generateBatchBarcode);
router.get('/stock/fefo/:medicineId', medicineSide, stock.fefo);
router.get('/stock/expiry', medicineSide, stock.expiryReport);
router.get('/stock/low', medicineSide, stock.lowStock);
router.get('/stock/movements', medicineSide, stock.listMovements);
router.post('/stock/in', pharmacist, validate({ medicineId: { required: true, label: 'Medicine' }, batchNumber: { required: true, label: 'Batch number' }, expiryDate: { required: true, type: 'date', label: 'Expiry date' }, quantity: { required: true, type: 'number', min: 1, integer: true, label: 'Quantity' }, purchasePrice: { required: true, type: 'number', min: 0, label: 'Purchase price' } }), stock.stockIn);
router.post('/stock/out', hospitalAdmin, validate({ batchId: { required: true, label: 'Batch' }, quantity: { required: true, type: 'number', min: 1, integer: true, label: 'Quantity' }, reason: { required: true, label: 'Reason' } }), stock.stockOut);

// ---- Billing / issue ----
router.post('/sales', pharmacist, sales.createSale);
router.get('/sales', medicineSide, sales.listSales);
router.get('/sales/:id', medicineSide, sales.getSale);
router.post('/sales/:id/cancel', medicineSide, sales.cancelSale);

// ---- Suppliers & purchase orders (Pharmacist keeps the records, Hospital Admin oversees) ----
const supRules = { name: { required: true, label: 'Supplier name' }, phone: { required: true, label: 'Phone' }, email: { type: 'email', label: 'Email' } };
router.get('/suppliers', medicineSide, suppliers.listSuppliers);
router.post('/suppliers', pharmacist, validate(supRules), suppliers.createSupplier);
router.put('/suppliers/:id', pharmacist, validate(supRules), suppliers.updateSupplier);
router.delete('/suppliers/:id', hospitalAdmin, suppliers.deleteSupplier);

router.get('/purchase-orders', medicineSide, po.listOrders);
router.post('/purchase-orders', medicineSide, validate({ supplier: { required: true, label: 'Supplier' } }), po.createOrder);
router.get('/purchase-orders/:id', medicineSide, po.getOrder);
router.put('/purchase-orders/:id', medicineSide, po.updateOrder);
router.patch('/purchase-orders/:id/status', medicineSide, validate({ status: { required: true, enum: ['ordered', 'cancelled'], label: 'Status' } }), po.changeStatus);
router.post('/purchase-orders/:id/receive', pharmacist, po.receiveOrder);
router.delete('/purchase-orders/:id', medicineSide, po.deleteOrder);

// ---- Notifications ----
router.get('/notifications', anyHospital, notif.listNotifications);
router.get('/notifications/unread-count', anyHospital, notif.unreadCount);
router.get('/notifications/high-priority', anyHospital, notif.getHighPriorityAlerts);
router.get('/notifications/:id', anyHospital, notif.getNotification);
router.post('/notifications/scan', anyHospital, notif.scanNow);
router.patch('/notifications/read-all', anyHospital, notif.markAllRead);
router.delete('/notifications/read', anyHospital, notif.clearRead);
router.patch('/notifications/:id/read', anyHospital, notif.markRead);

// ---- Reports & AI ----
router.get('/reports/sales', hospitalAdmin, reports.salesReport);
router.get('/reports/purchases', hospitalAdmin, reports.purchaseReport);
router.get('/reports/wastage', hospitalAdmin, reports.wastageReport);
router.get('/reports/inventory', medicineSide, reports.inventoryReport);
router.get('/reports/blood', bloodSide, blood.bloodReport);
router.get('/ai/overview', medicineSide, ai.overview);
router.get('/ai/forecast/:medicineId', medicineSide, ai.forecastOne);

// ---- Blood bank ----
router.get('/blood/summary', bloodSide, blood.summary);
router.get('/blood/units', bloodSide, blood.listUnits);
router.post('/blood/units', bloodStaff, validate({ unitNumber: { required: true, label: 'Unit / bag number' }, bloodGroup: { required: true, label: 'Blood group' }, collectionDate: { required: true, type: 'date', label: 'Collection date' } }), blood.createUnit);
router.put('/blood/units/:id', bloodStaff, blood.updateUnit);
router.post('/blood/units/:id/screening', bloodStaff, blood.setScreening);
router.post('/blood/units/:id/quarantine', bloodStaff, blood.quarantineUnit);

// ---- Search other hospitals ----
router.get('/network/hospitals', anyHospital, network.listHospitals);
router.get('/network/medicines', medicineSide, network.searchMedicines);
router.get('/network/blood', bloodSide, network.searchBlood);

// ---- Requests / transfers between hospitals (role + side rules are enforced inside requestController) ----
router.get('/requests', anyHospital, requests.listRequests);
router.post('/requests', anyHospital, requests.createRequest);
router.get('/requests/:id', anyHospital, requests.getRequest);
router.post('/requests/:id/respond', anyHospital, requests.respond);
router.post('/requests/:id/assign', hospitalAdmin, requests.assign);
router.post('/requests/:id/approve', hospitalAdmin, requests.approve);
router.post('/requests/:id/reject', hospitalAdmin, requests.reject);
router.post('/requests/:id/reserve', bloodStaff, requests.reserve);
router.post('/requests/:id/dispatch', anyHospital, requests.dispatch);
router.post('/requests/:id/receive', anyHospital, requests.receive);
router.post('/requests/:id/cancel', anyHospital, requests.cancel);

// ---- Disposal: staff report, Hospital Admin finalises ----
router.get('/disposals', anyHospital, disposals.listDisposals);
router.post('/disposals', pharmacist, disposals.reportMedicine);
router.post('/disposals/:id/approve', hospitalAdmin, disposals.approve);
router.post('/disposals/:id/reject', hospitalAdmin, disposals.reject);

// ---- Physical stock counts ----
router.get('/counts/sheet', pharmacist, counts.medicineSheet);
router.get('/counts', anyHospital, counts.listCounts);
router.post('/counts', authorize(PH, BB), counts.submitCount);
router.post('/counts/:id/review', hospitalAdmin, counts.reviewCount);

// ---- Assigned tasks ----
router.get('/tasks', anyHospital, tasks.listTasks);
router.post('/tasks', hospitalAdmin, validate({ title: { required: true, label: 'Title' }, assignedTo: { required: true, label: 'Assign to' } }), tasks.createTask);
router.patch('/tasks/:id/status', anyHospital, tasks.setStatus);
router.delete('/tasks/:id', hospitalAdmin, tasks.deleteTask);

// ---- QR / barcode scan ----
router.get('/scan/:code', anyHospital, scanner.scan);

// ---- Emergency Resource Exchange (hospital-to-hospital sharing) ----
// Hospital roles only; what each role may do inside is enforced per step by utils/exchangeRules.js. Super Admin gets monitor-only routes.
router.get('/exchange/summary', anyHospital, exRequests.summary);
router.get('/exchange/publishable', anyHospital, exListings.publishable);
router.get('/exchange/listings', anyHospital, exListings.browse);
router.get('/exchange/listings/mine', anyHospital, exListings.mine);
router.post('/exchange/listings', anyHospital, exListings.create);
router.get('/exchange/listings/:id', anyHospital, exListings.get);
router.put('/exchange/listings/:id', anyHospital, exListings.update);
router.patch('/exchange/listings/:id/state', anyHospital, exListings.setState);
router.get('/exchange/requests', anyHospital, exRequests.list);
router.post('/exchange/requests', anyHospital, exRequests.create);
router.get('/exchange/requests/:id', anyHospital, exRequests.get);
for (const step of ['review', 'approve', 'reject', 'ready', 'dispatch', 'receive', 'complete', 'cancel']) router.post(`/exchange/requests/:id/${step}`, anyHospital, exRequests[step]);
router.get('/exchange/admin/summary', superAdmin, exAdmin.summary);
router.get('/exchange/admin/requests', superAdmin, exAdmin.requests);
router.get('/exchange/admin/audit', superAdmin, exAdmin.audit);

export default router;
