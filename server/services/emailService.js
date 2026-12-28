import nodemailer from 'nodemailer';
import mongoose from 'mongoose';
import EmailLog from '../models/EmailLog.js';
import User from '../models/User.js';
import Hospital from '../models/Hospital.js';
import { unscoped } from '../lib/tenant.js';
import * as templates from './emailTemplates.js';
import { generateInventoryPdf } from './pdfReportService.js';

let transporter = null;

/**
 * Initializes or returns the Nodemailer transporter.
 */
export function getTransporter() {
  if (transporter) return transporter;

  const host = process.env.SMTP_HOST;
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;

  if (host && user && pass) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
      tls: {
        rejectUnauthorized: process.env.NODE_ENV === 'production',
      },
    });
  } else {
    // Simulated transport when SMTP is not configured
    transporter = {
      isSimulated: true,
      sendMail: async (mailOptions) => {
        return {
          messageId: `sim-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          response: 'Simulated email delivery (SMTP not configured or in test mode)',
        };
      },
    };
  }

  return transporter;
}

/**
 * Low-level email sender that logs to EmailLog and catches delivery errors safely.
 */
export async function sendMail({
  to,
  recipientName = '',
  hospitalId = null,
  subject,
  html,
  text,
  template = 'general',
  attachments = [],
  metadata = {},
}) {
  if (!to || typeof to !== 'string') return null;
  const normalizedTo = to.trim().toLowerCase();
  const tx = getTransporter();
  const from = process.env.EMAIL_FROM || '"MedStock AI" <notifications@medstock.ai>';

  const mailOptions = {
    from,
    to: normalizedTo,
    subject,
    html,
    text,
    attachments,
  };

  try {
    const info = await tx.sendMail(mailOptions);
    const status = tx.isSimulated ? 'simulated' : 'sent';

    if (mongoose.connection?.readyState === 1) {
      try {
        await EmailLog.create({
          hospital: hospitalId || null,
          recipient: normalizedTo,
          recipientName,
          subject,
          template,
          status,
          messageId: info.messageId || null,
          hasAttachment: attachments.length > 0,
          metadata,
        });
      } catch {
        // Logging error should not mark email delivery as failed
      }
    }

    return { success: true, status, messageId: info.messageId };
  } catch (err) {
    console.error(`[EmailService] Delivery failed to ${normalizedTo}: ${err.message}`);

    if (mongoose.connection?.readyState === 1) {
      try {
        await EmailLog.create({
          hospital: hospitalId || null,
          recipient: normalizedTo,
          recipientName,
          subject,
          template,
          status: 'failed',
          error: err.message,
          hasAttachment: attachments.length > 0,
          metadata,
        });
      } catch {
        // ignore logging DB error
      }
    }

    return { success: false, status: 'failed', error: err.message };
  }
}

/**
 * Resolves active email addresses for a specific role or list of roles in a hospital.
 */
export async function getStaffEmailsByRole(hospitalId, roles = []) {
  if (!hospitalId || !roles.length) return [];
  const users = await unscoped(() =>
    User.find({
      hospital: hospitalId,
      role: { $in: roles },
      isActive: true,
    })
      .select('name email role emailPreferences')
      .lean()
  );
  return users;
}

// ------------------------------------------------------------------------------------------------ 1. OTP EMAIL
export async function sendOtpEmail({ user, otpCode, hospitalName }) {
  if (!user?.email) return;
  const expiryMinutes = 5;
  const tpl = templates.otpEmail({
    recipientName: user.name,
    otpCode,
    hospitalName,
    expiryMinutes,
  });

  return sendMail({
    to: user.email,
    recipientName: user.name,
    hospitalId: user.hospital?._id || user.hospital || null,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    template: 'otp',
    metadata: { role: user.role },
  });
}

// ------------------------------------------------------------------------------------------------ 1b. PASSWORD CHANGE OTP EMAIL
export async function sendPasswordChangeOtpEmail({ user, otpCode, hospitalName }) {
  if (!user?.email) return;
  const expiryMinutes = 5;
  const tpl = templates.passwordChangeOtpEmail({
    recipientName: user.name,
    otpCode,
    hospitalName,
    expiryMinutes,
  });

  return sendMail({
    to: user.email,
    recipientName: user.name,
    hospitalId: user.hospital?._id || user.hospital || null,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    template: 'password_change_otp',
    metadata: { role: user.role, type: 'password_change' },
  });
}

// ------------------------------------------------------------------------------------------------ 2. PASSWORD RESET
export async function sendPasswordResetEmail({ user, token, hospitalName }) {
  if (!user?.email) return;
  const clientUrl = process.env.CLIENT_URL || 'http://localhost:5173';
  const resetUrl = `${clientUrl.replace(/\/$/, '')}/reset-password?token=${token}&email=${encodeURIComponent(user.email)}`;

  const tpl = templates.passwordResetEmail({
    recipientName: user.name,
    resetUrl,
    hospitalName,
    expiryMinutes: 15,
  });

  return sendMail({
    to: user.email,
    recipientName: user.name,
    hospitalId: user.hospital?._id || user.hospital || null,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    template: 'password_reset',
    metadata: { role: user.role },
  });
}

// ------------------------------------------------------------------------------------------------ 3. SECURITY ALERTS
export async function sendSecurityAlertEmail({ user, alertType, details, req }) {
  if (!user?.email) return;

  const ipAddress = req?.ip || req?.headers?.['x-forwarded-for'] || req?.socket?.remoteAddress || null;
  const userAgent = req?.headers?.['user-agent'] || null;
  const hospitalName = user.hospital?.name || 'MedStock AI';

  const tpl = templates.securityAlertEmail({
    recipientName: user.name,
    hospitalName,
    alertType,
    details,
    timestamp: new Date(),
    ipAddress,
    userAgent,
  });

  return sendMail({
    to: user.email,
    recipientName: user.name,
    hospitalId: user.hospital?._id || user.hospital || null,
    subject: tpl.subject,
    html: tpl.html,
    text: tpl.text,
    template: 'security_alert',
    metadata: { alertType, ipAddress },
  });
}

// ------------------------------------------------------------------------------------------------ 4. MEDICINE ALERTS
export async function sendMedicineAlerts({ hospitalId, hospitalName, alerts = [] }) {
  if (!alerts.length) return;

  // Check hospital email notification settings
  const hospDoc = await unscoped(() => Hospital.findById(hospitalId).select('settings').lean());
  const setting = hospDoc?.settings;
  if (setting?.emailNotifications && setting.emailNotifications.enabled === false) return;
  if (setting?.emailNotifications && setting.emailNotifications.medicineAlerts === false) return;

  const staff = await getStaffEmailsByRole(hospitalId, ['hospital_admin', 'pharmacist']);
  const recipients = staff.filter((u) => u.emailPreferences?.medicineAlerts !== false);

  const tpl = templates.medicineAlertEmail({
    hospitalName,
    alerts,
  });

  return Promise.allSettled(
    recipients.map((recipient) =>
      sendMail({
        to: recipient.email,
        recipientName: recipient.name,
        hospitalId,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'medicine_alert',
        metadata: { alertCount: alerts.length },
      })
    )
  );
}

// ------------------------------------------------------------------------------------------------ 5. BLOOD BANK ALERTS
export async function sendBloodAlerts({ hospitalId, hospitalName, alerts = [], urgentRequest = null }) {
  if (!alerts.length && !urgentRequest) return;

  const hospDoc = await unscoped(() => Hospital.findById(hospitalId).select('settings').lean());
  const setting = hospDoc?.settings;
  if (setting?.emailNotifications && setting.emailNotifications.enabled === false) return;
  if (setting?.emailNotifications && setting.emailNotifications.bloodAlerts === false) return;

  const staff = await getStaffEmailsByRole(hospitalId, ['hospital_admin', 'blood_bank_staff']);
  const recipients = staff.filter((u) => u.emailPreferences?.bloodAlerts !== false);

  const tpl = templates.bloodAlertEmail({
    hospitalName,
    alerts,
    urgentRequest,
  });

  return Promise.allSettled(
    recipients.map((recipient) =>
      sendMail({
        to: recipient.email,
        recipientName: recipient.name,
        hospitalId,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'blood_alert',
        metadata: { urgent: !!urgentRequest, alertCount: alerts.length },
      })
    )
  );
}

// ------------------------------------------------------------------------------------------------ 6. EMERGENCY RESOURCE EXCHANGE
export async function sendExchangeEmail({
  type,
  request,
  targetHospitalId,
  hospitalName,
  otherHospitalName,
  actionUser = '',
  details = '',
  notes = '',
}) {
  if (!targetHospitalId || !request) return;

  const hospDoc = await unscoped(() => Hospital.findById(targetHospitalId).select('settings').lean());
  const setting = hospDoc?.settings;
  if (setting?.emailNotifications && setting.emailNotifications.enabled === false) return;
  if (setting?.emailNotifications && setting.emailNotifications.exchangeAlerts === false) return;

  const roles = request.kind === 'blood' ? ['hospital_admin', 'blood_bank_staff'] : ['hospital_admin', 'pharmacist'];
  const staff = await getStaffEmailsByRole(targetHospitalId, roles);
  const recipients = staff.filter((u) => u.emailPreferences?.exchangeAlerts !== false);

  const resourceName =
    request.kind === 'blood'
      ? `${request.blood?.bloodGroup || ''} ${request.blood?.component || 'Blood'}`
      : `${request.medicine?.name || 'Medicine'}${request.medicine?.strength ? ' ' + request.medicine.strength : ''}`;

  const quantity = request.approvedQuantity || request.requestedQuantity || 0;
  const unit = request.kind === 'blood' ? 'units' : request.medicine?.unit || 'units';

  const tpl = templates.exchangeEmail({
    type,
    requestNumber: request.requestNumber,
    kind: request.kind,
    resourceName,
    quantity,
    unit,
    urgency: request.urgency,
    hospitalName,
    otherHospitalName,
    actionUser,
    details,
    notes,
  });

  return Promise.allSettled(
    recipients.map((r) =>
      sendMail({
        to: r.email,
        recipientName: r.name,
        hospitalId: targetHospitalId,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'exchange',
        metadata: { requestNumber: request.requestNumber, type },
      })
    )
  );
}

// ------------------------------------------------------------------------------------------------ 7. PROCUREMENT EMAILS
export async function sendProcurementEmail({
  type,
  po,
  supplier,
  hospital,
  actionUser = '',
}) {
  if (!po) return;

  const hospitalName = hospital?.name || 'MedStock Hospital';
  const supplierName = supplier?.name || po.supplier?.name || 'Medical Supplier';
  const totalAmount = po.totalAmount || 0;
  const expectedDate = po.expectedDate || null;
  const notes = po.notes || '';

  const items = (po.items || []).map((i) => ({
    name: i.medicine?.name || i.medicineName || 'Medicine',
    quantity: i.quantity,
    unitPrice: i.unitPrice,
    batchNumber: i.batchNumber,
  }));

  const queue = [];

  // If ordering with supplier and supplier has valid email: send official PO to supplier!
  if (type === 'supplier_po' && supplier?.email) {
    const supplierTpl = templates.procurementEmail({
      type: 'supplier_po',
      poNumber: po.poNumber,
      supplierName,
      hospitalName,
      items,
      totalAmount,
      expectedDate,
      notes,
      actionUser,
    });

    queue.push(
      sendMail({
        to: supplier.email,
        recipientName: supplier.contactPerson || supplierName,
        hospitalId: hospital?._id || hospital || null,
        subject: supplierTpl.subject,
        html: supplierTpl.html,
        text: supplierTpl.text,
        template: 'supplier_po',
        metadata: { poNumber: po.poNumber, supplier: supplierName },
      })
    );
  }

  // Also notify hospital staff (Pharmacists & Admin)
  const staff = await getStaffEmailsByRole(hospital?._id || hospital, ['hospital_admin', 'pharmacist']);
  const recipients = staff.filter((u) => u.emailPreferences?.procurementAlerts !== false);

  const internalTpl = templates.procurementEmail({
    type,
    poNumber: po.poNumber,
    supplierName,
    hospitalName,
    items,
    totalAmount,
    expectedDate,
    notes,
    actionUser,
  });

  for (const r of recipients) {
    queue.push(
      sendMail({
        to: r.email,
        recipientName: r.name,
        hospitalId: hospital?._id || hospital || null,
        subject: internalTpl.subject,
        html: internalTpl.html,
        text: internalTpl.text,
        template: 'procurement',
        metadata: { poNumber: po.poNumber, type },
      })
    );
  }

  return Promise.allSettled(queue);
}

// ------------------------------------------------------------------------------------------------ 8. STOCK DISCREPANCY ALERTS
export async function sendStockDiscrepancyEmail({
  hospitalId,
  hospitalName,
  kind,
  countNumber,
  countedByName,
  varianceLines = [],
  totals = {},
}) {
  if (!varianceLines.length) return;

  const staff = await getStaffEmailsByRole(hospitalId, ['hospital_admin']);
  const recipients = staff.filter((u) => u.emailPreferences?.discrepancyAlerts !== false);

  const tpl = templates.stockDiscrepancyEmail({
    hospitalName,
    kind,
    countNumber,
    countedByName,
    varianceLines,
    totals,
  });

  return Promise.allSettled(
    recipients.map((r) =>
      sendMail({
        to: r.email,
        recipientName: r.name,
        hospitalId,
        subject: tpl.subject,
        html: tpl.html,
        text: tpl.text,
        template: 'stock_discrepancy',
        metadata: { varianceCount: varianceLines.length, kind },
      })
    )
  );
}

// ------------------------------------------------------------------------------------------------ 9. AUTOMATED INVENTORY REPORT WITH PDF
export async function sendInventoryReportEmail({
  hospitalId,
  frequency = 'daily',
  customRecipients = [],
}) {
  const hospital = await unscoped(() => Hospital.findById(hospitalId).lean());
  if (!hospital) return;

  const period = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
  const setting = hospital.settings || {};

  // Determine recipients
  let targetEmails = [];
  if (customRecipients && customRecipients.length > 0) {
    targetEmails = customRecipients;
  } else if (setting?.emailNotifications?.automatedReports?.recipients?.length > 0) {
    targetEmails = setting.emailNotifications.automatedReports.recipients;
  } else {
    const staff = await getStaffEmailsByRole(hospitalId, ['hospital_admin', 'pharmacist']);
    targetEmails = staff.filter((u) => u.emailPreferences?.reports !== false).map((u) => u.email);
  }

  if (!targetEmails.length) return;

  // Gather actual hospital data
  const { default: Medicine } = await import('../models/Medicine.js');
  const { default: Batch } = await import('../models/Batch.js');
  const { default: BloodUnit } = await import('../models/BloodUnit.js');
  const { getStockSummaryMap, emptySummary } = await import('../utils/inventory.js');

  const [medicines, stockMap, bloodAgg] = await unscoped(async () => {
    return Promise.all([
      Medicine.find({ hospital: hospitalId }).populate('category', 'name').lean(),
      getStockSummaryMap(setting || {}),
      BloodUnit.aggregate([
        { $match: { hospital: hospital._id, status: { $ne: 'disposed' } } },
        {
          $group: {
            _id: '$bloodGroup',
            available: { $sum: { $cond: [{ $eq: ['$status', 'available'] }, 1, 0] } },
            quarantined: { $sum: { $cond: [{ $eq: ['$status', 'quarantined'] }, 1, 0] } },
            reserved: { $sum: { $cond: [{ $eq: ['$status', 'reserved'] }, 1, 0] } },
          },
        },
      ]),
    ]);
  });

  const catMap = new Map();
  let totalSellable = 0;
  let totalValue = 0;
  let lowStockCount = 0;
  let expiredCount = 0;
  const attentionItems = [];

  for (const m of medicines) {
    const s = stockMap.get(String(m._id)) || emptySummary;
    totalSellable += s.sellable;
    totalValue += s.value;
    if (s.expired > 0) expiredCount += 1;
    if (s.sellable <= m.reorderLevel) {
      lowStockCount += 1;
      attentionItems.push({
        name: m.name,
        category: m.category?.name || 'General',
        sellable: s.sellable,
        reorderLevel: m.reorderLevel,
      });
    }

    const cName = m.category?.name || 'General';
    const c = catMap.get(cName) || { category: cName, medicines: 0, units: 0, value: 0 };
    c.medicines += 1;
    c.units += s.sellable;
    c.value += s.value;
    catMap.set(cName, c);
  }

  const bloodSummary = bloodAgg.map((b) => ({
    group: b._id,
    available: b.available,
    quarantined: b.quarantined,
    reserved: b.reserved,
  }));

  const totalBloodAvailable = bloodSummary.reduce((sum, b) => sum + b.available, 0);

  const summary = {
    totalValue,
    sellableUnits: totalSellable,
    totalMedicines: medicines.length,
    categoryCount: catMap.size,
    lowStockCount,
    expiredCount,
    bloodAvailableUnits: hospital.hasBloodBank ? totalBloodAvailable : null,
  };

  // Generate the PDF attachment
  const pdfBuffer = await generateInventoryPdf({
    hospitalName: hospital.name,
    hospitalCode: hospital.code,
    period,
    summary,
    categories: [...catMap.values()].sort((a, b) => b.value - a.value),
    attentionItems: attentionItems.slice(0, 10),
    bloodSummary,
  });

  const tpl = templates.inventoryReportEmail({
    hospitalName: hospital.name,
    frequency,
    period,
    summary,
  });

  const filename = `${hospital.code || 'Hospital'}_Inventory_Report_${new Date().toISOString().slice(0, 10)}.pdf`;

  for (const email of targetEmails) {
    await sendMail({
      to: email,
      hospitalId,
      subject: tpl.subject,
      html: tpl.html,
      text: tpl.text,
      template: 'inventory_report',
      attachments: [
        {
          filename,
          content: pdfBuffer,
          contentType: 'application/pdf',
        },
      ],
      metadata: { frequency, period },
    });
  }

  // Update last sent date in hospital.settings
  await unscoped(() =>
    Hospital.updateOne(
      { _id: hospital._id },
      { $set: { 'settings.emailNotifications.automatedReports.lastSentAt': new Date() } }
    )
  );
}
