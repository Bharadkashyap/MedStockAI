import { AppError, asyncHandler, ok } from '../utils/helpers.js';
import { getSettings, scanAlerts } from '../utils/inventory.js';
import { audit } from '../utils/audit.js';
import EmailLog from '../models/EmailLog.js';
import Hospital from '../models/Hospital.js';
import { sendMail, sendInventoryReportEmail } from '../services/emailService.js';
import { unscoped } from '../lib/tenant.js';
import { ROLES } from '../config/roles.js';

export const getSettingsHandler = asyncHandler(async (req, res) => ok(res, await getSettings()));

export const updateSettings = asyncHandler(async (req, res) => {
  await getSettings(); // ensure settings defaults exist on Hospital
  const h = await Hospital.findById(req.hospitalId);
  if (!h) throw new AppError('Hospital not found', 404);
  if (!h.settings) h.settings = {};
  const s = h.settings;
  const allowed = [
    'pharmacyName',
    'addressLine1',
    'addressLine2',
    'address',
    'phone',
    'gstin',
    'nearExpiryDays',
    'criticalExpiryDays',
    'defaultLeadTimeDays',
    'safetyStockDays',
    'forecastHorizonDays',
  ];

  for (const k of allowed) {
    if (req.body[k] !== undefined) s[k] = req.body[k];
  }

  if (s.criticalExpiryDays > s.nearExpiryDays) s.criticalExpiryDays = s.nearExpiryDays;

  // Update email notification preferences
  if (req.body.emailNotifications && typeof req.body.emailNotifications === 'object') {
    s.emailNotifications = {
      ...s.emailNotifications?.toObject?.(),
      ...req.body.emailNotifications,
      securityAlerts: true, // mandatory
    };
  }

  await h.save();
  audit(req, 'settings.update', { entity: 'Hospital', id: h._id, summary: 'Hospital pharmacy & email alert settings updated' });
  scanAlerts();
  ok(res, { ...h.settings.toObject(), _id: h._id, hospital: h._id }, 'Settings saved');
});

// GET /api/settings/email-logs
export const getEmailLogs = asyncHandler(async (req, res) => {
  const isSuper = req.user.role === ROLES.SUPER_ADMIN;
  const filter = isSuper ? {} : { hospital: req.hospitalId };

  if (req.query.template) filter.template = req.query.template;
  if (req.query.status) filter.status = req.query.status;

  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
  const skip = (page - 1) * limit;

  const [logs, total] = await unscoped(() =>
    Promise.all([
      EmailLog.find(filter)
        .populate('hospital', 'name code')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      EmailLog.countDocuments(filter),
    ])
  );

  ok(res, {
    logs,
    total,
    page,
    pages: Math.ceil(total / limit),
  });
});

// POST /api/settings/test-email
export const testEmailDelivery = asyncHandler(async (req, res) => {
  const targetEmail = req.body.email || req.user.email;
  if (!targetEmail) throw new AppError('Email address is required for test', 400);

  const hosp = req.user.hospital
    ? await Hospital.findById(req.hospitalId).lean()
    : { name: 'MedStock AI System' };

  const result = await sendMail({
    to: targetEmail,
    recipientName: req.user.name,
    hospitalId: req.hospitalId || null,
    subject: `MedStock AI: SMTP Test Email for ${hosp.name}`,
    html: `
      <div style="font-family: sans-serif; padding: 20px; color: #0f172a;">
        <h2 style="color: #0d9488;">SMTP Configuration Test Successful</h2>
        <p>This email verifies that your MedStock AI email delivery pipeline is operational.</p>
        <p><strong>Hospital:</strong> ${hosp.name}</p>
        <p><strong>Recipient:</strong> ${targetEmail}</p>
        <p><strong>Timestamp:</strong> ${new Date().toISOString()}</p>
      </div>
    `,
    text: `MedStock AI: SMTP Configuration Test Successful for ${hosp.name} at ${new Date().toISOString()}`,
    template: 'smtp_test',
    metadata: { testedBy: req.user.email },
  });

  ok(res, result, result.status === 'simulated' ? 'Test email simulated (SMTP not configured)' : 'Test email sent successfully');
});

// POST /api/reports/send-summary
export const triggerInventoryReport = asyncHandler(async (req, res) => {
  const hospId = req.hospitalId;
  if (!hospId) throw new AppError('Hospital context required to send report', 400);

  const frequency = req.body.frequency === 'weekly' ? 'weekly' : 'daily';
  const customRecipients = Array.isArray(req.body.recipients) && req.body.recipients.length
    ? req.body.recipients
    : req.body.recipient
    ? [req.body.recipient]
    : [];

  await sendInventoryReportEmail({
    hospitalId: hospId,
    frequency,
    customRecipients,
  });

  audit(req, 'report.email_sent', {
    summary: `Triggered ${frequency} inventory summary email with PDF attachment`,
    hospital: hospId,
  });

  ok(res, null, `${frequency.charAt(0).toUpperCase() + frequency.slice(1)} inventory report generated and emailed with PDF attachment.`);
});
