/**
 * Professional hospital-grade email templates for MedStock AI.
 * Design guidelines:
 * - Clean white background, dark navy headings (#0f172a), subtle teal accents (#0d9488).
 * - Restrained typography, crisp tables, no marketing language or excessive emojis.
 * - Mobile responsive, valid inline CSS, and clean plain-text alternatives.
 */

const CLIENT_BASE_URL = process.env.CLIENT_URL || 'http://localhost:5173';

function escapeHtml(str) {
  if (str === undefined || str === null) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDate(date) {
  if (!date) return 'N/A';
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? 'N/A' : d.toISOString().slice(0, 10);
}

function formatDateTime(date) {
  if (!date) return 'N/A';
  const d = new Date(date);
  return Number.isNaN(d.getTime()) ? 'N/A' : d.toLocaleString('en-US', { hour12: false });
}

/**
 * Renders the outer email frame.
 */
function renderBaseLayout({
  title,
  subtitle,
  hospitalName = 'MedStock AI Medical System',
  contentHtml,
  actionLink,
  actionText = 'Open in MedStock AI',
  footerNotice,
}) {
  const fullActionUrl = actionLink
    ? actionLink.startsWith('http')
      ? actionLink
      : `${CLIENT_BASE_URL.replace(/\/$/, '')}${actionLink.startsWith('/') ? '' : '/'}${actionLink}`
    : null;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(title)}</title>
  <style>
    body { margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #334155; -webkit-font-smoothing: antialiased; }
    table { border-collapse: collapse; }
    img { border: 0; outline: none; text-decoration: none; }
    @media only screen and (max-width: 600px) {
      .container { width: 100% !important; padding: 12px !important; }
      .content { padding: 16px !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 24px 0; background-color: #f1f5f9;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #f1f5f9;">
    <tr>
      <td align="center">
        <table role="presentation" class="container" width="600" cellpadding="0" cellspacing="0" style="max-width: 600px; width: 100%; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 8px; overflow: hidden; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.06);">
          <!-- Header -->
          <tr>
            <td style="background-color: #0f172a; border-bottom: 3px solid #0d9488; padding: 20px 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td>
                    <div style="font-size: 11px; font-weight: 700; color: #14b8a6; text-transform: uppercase; letter-spacing: 0.8px; margin-bottom: 4px;">
                      ${escapeHtml(hospitalName)}
                    </div>
                    <div style="font-size: 18px; font-weight: 700; color: #ffffff; line-height: 1.3;">
                      ${escapeHtml(title)}
                    </div>
                    ${
                      subtitle
                        ? `<div style="font-size: 13px; color: #94a3b8; margin-top: 4px;">${escapeHtml(subtitle)}</div>`
                        : ''
                    }
                  </td>
                  <td align="right" valign="top" style="width: 90px;">
                    <span style="display: inline-block; background-color: #1e293b; color: #38bdf8; font-size: 11px; font-weight: 700; padding: 4px 8px; border-radius: 4px; border: 1px solid #334155;">
                      MEDSTOCK
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td class="content" style="padding: 24px; font-size: 14px; line-height: 1.6; color: #334155;">
              ${contentHtml}

              ${
                fullActionUrl
                  ? `
              <div style="margin-top: 28px; padding-top: 20px; border-top: 1px solid #f1f5f9; text-align: left;">
                <a href="${escapeHtml(fullActionUrl)}" style="background-color: #0d9488; color: #ffffff; text-decoration: none; padding: 10px 22px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block; letter-spacing: 0.2px;">
                  ${escapeHtml(actionText)} &rarr;
                </a>
              </div>`
                  : ''
              }
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color: #f8fafc; border-top: 1px solid #e2e8f0; padding: 18px 24px; font-size: 12px; color: #64748b; line-height: 1.5;">
              <p style="margin: 0 0 6px 0;">
                ${
                  footerNotice
                    ? escapeHtml(footerNotice)
                    : 'This is an automated operational notification generated by MedStock AI Medical Management System.'
                }
              </p>
              <p style="margin: 0; color: #94a3b8; font-size: 11px;">
                Hospital Resource &amp; Inventory Management · Confirmed data isolation · Please do not reply directly to this automated email.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ------------------------------------------------------------------------------------------------ 1. OTP EMAIL
export function otpEmail({ recipientName, otpCode, hospitalName, expiryMinutes = 5 }) {
  const subject = `MedStock AI Verification Code: ${otpCode}`;

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hello <strong>${escapeHtml(recipientName || 'Staff Member')}</strong>,</p>
    <p style="margin: 0 0 20px 0;">
      A sign-in request was initiated for your MedStock AI account. Enter the verification code below to complete your authentication session:
    </p>

    <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0;">
      <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">
        Authentication Code
      </div>
      <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #0f172a; padding: 4px 0;">
        ${escapeHtml(otpCode)}
      </div>
      <div style="font-size: 12px; color: #0d9488; font-weight: 600; margin-top: 8px;">
        Valid for ${expiryMinutes} minutes · Single-use
      </div>
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #fffbeb; border: 1px solid #fef3c7; border-radius: 6px; padding: 12px; margin-top: 16px;">
      <tr>
        <td style="font-size: 12px; color: #92400e; line-height: 1.5;">
          <strong>Security Notice:</strong> Never share this verification code with anyone. MedStock AI administrators or support personnel will never request your one-time code. If you did not attempt to sign in, please alert your hospital administrator immediately.
        </td>
      </tr>
    </table>
  `;

  const text = `MedStock AI - Authentication Code

Hello ${recipientName || 'Staff Member'},

Your verification code for MedStock AI is: ${otpCode}

This code is valid for ${expiryMinutes} minutes and can only be used once.

Security Notice: Never share this code with anyone. If you did not initiate this login attempt, please notify your hospital administrator immediately.

Hospital: ${hospitalName || 'MedStock AI Network'}`;

  return {
    subject,
    html: renderBaseLayout({
      title: 'Sign-in Verification Code',
      subtitle: 'Mandatory Two-Factor Authentication',
      hospitalName,
      contentHtml,
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 1b. PASSWORD CHANGE OTP EMAIL
export function passwordChangeOtpEmail({ recipientName, otpCode, hospitalName, expiryMinutes = 5 }) {
  const subject = `MedStock AI Password Change Verification Code: ${otpCode}`;

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hello <strong>${escapeHtml(recipientName || 'Staff Member')}</strong>,</p>
    <p style="margin: 0 0 20px 0;">
      A request to change your account password was initiated from your MedStock AI profile. Enter the verification code below to authorize this password update:
    </p>

    <div style="background-color: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; padding: 20px; text-align: center; margin: 24px 0;">
      <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 8px;">
        Password Change Authorization Code
      </div>
      <div style="font-family: 'Courier New', Courier, monospace; font-size: 34px; font-weight: 800; letter-spacing: 8px; color: #0f172a; padding: 4px 0;">
        ${escapeHtml(otpCode)}
      </div>
      <div style="font-size: 12px; color: #0d9488; font-weight: 600; margin-top: 8px;">
        Valid for ${expiryMinutes} minutes · Single-use
      </div>
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color: #fef2f2; border: 1px solid #fee2e2; border-radius: 6px; padding: 12px; margin-top: 16px;">
      <tr>
        <td style="font-size: 12px; color: #991b1b; line-height: 1.5;">
          <strong>Important Security Notice:</strong> If you did not request this password change, your credentials may be compromised. Please notify your hospital administrator immediately to lock and review your account.
        </td>
      </tr>
    </table>
  `;

  const text = `MedStock AI - Password Change Authorization Code

Hello ${recipientName || 'Staff Member'},

Your verification code to change your password in MedStock AI is: ${otpCode}

This code is valid for ${expiryMinutes} minutes and can only be used once.

Security Notice: If you did not request this password change, notify your hospital administrator immediately.
`;

  return {
    subject,
    html: renderBaseLayout({
      title: 'Authorize Password Change',
      subtitle: 'Two-factor account security verification',
      hospitalName,
      contentHtml,
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 2. PASSWORD RESET
export function passwordResetEmail({ recipientName, resetUrl, hospitalName, expiryMinutes = 15 }) {
  const subject = 'MedStock AI: Password Reset Request';

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hello <strong>${escapeHtml(recipientName || 'Staff Member')}</strong>,</p>
    <p style="margin: 0 0 16px 0;">
      A password reset request was received for your MedStock AI account at <strong>${escapeHtml(hospitalName || 'your hospital')}</strong>.
    </p>
    <p style="margin: 0 0 20px 0;">
      Click the button below to set a new password. This link is secure and time-limited to <strong>${expiryMinutes} minutes</strong>.
    </p>

    <div style="margin: 24px 0;">
      <a href="${escapeHtml(resetUrl)}" style="background-color: #0f172a; color: #ffffff; text-decoration: none; padding: 12px 24px; border-radius: 6px; font-weight: 600; font-size: 14px; display: inline-block;">
        Reset Account Password &rarr;
      </a>
    </div>

    <p style="font-size: 12px; color: #64748b; margin: 20px 0 0 0;">
      If the button above does not work, copy and paste this URL into your browser:<br>
      <span style="color: #0d9488; word-break: break-all;">${escapeHtml(resetUrl)}</span>
    </p>

    <div style="margin-top: 24px; background-color: #f8fafc; border-left: 3px solid #cbd5e1; padding: 12px 16px; font-size: 12px; color: #64748b;">
      If you did not request a password reset, you can safely ignore this email. Your current password remains unchanged.
    </div>
  `;

  const text = `MedStock AI - Password Reset Request

Hello ${recipientName || 'Staff Member'},

A password reset was requested for your account at ${hospitalName || 'MedStock AI'}.

Reset link (valid for ${expiryMinutes} minutes):
${resetUrl}

If you did not request this change, please ignore this email.`;

  return {
    subject,
    html: renderBaseLayout({
      title: 'Password Reset Request',
      subtitle: 'Account Security Management',
      hospitalName,
      contentHtml,
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 3. SECURITY ALERTS
export function securityAlertEmail({ recipientName, hospitalName, alertType, details, timestamp = new Date(), ipAddress, userAgent }) {
  const titles = {
    password_changed: 'Account Password Changed',
    status_changed: 'Account Status Modified',
    suspicious_login: 'Suspicious Authentication Activity Detected',
    otp_failed_limit: 'Multiple Failed Verification Attempts',
    totp_enabled: 'Google Authenticator 2FA Enabled',
    totp_disabled: 'Google Authenticator 2FA Disabled',
    totp_recovery_used: 'Backup Recovery Code Used for Sign-In',
    totp_failed_limit: 'Multiple Failed 2FA Verification Attempts',
  };

  const title = titles[alertType] || 'Account Security Alert';
  const subject = `MedStock AI Security Notice: ${title}`;

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hello <strong>${escapeHtml(recipientName || 'Staff Member')}</strong>,</p>
    <p style="margin: 0 0 16px 0;">
      This is a security alert regarding your MedStock AI account at <strong>${escapeHtml(hospitalName || 'your hospital')}</strong>.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; width: 140px; border-bottom: 1px solid #e2e8f0;">Security Event</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #0f172a; font-weight: 700; border-bottom: 1px solid #e2e8f0;">${escapeHtml(title)}</td>
      </tr>
      <tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Event Details</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">${escapeHtml(details || 'Account parameters were updated.')}</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Timestamp</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">${formatDateTime(timestamp)}</td>
      </tr>
      ${
        ipAddress
          ? `<tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569;">Origin IP</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155;">${escapeHtml(ipAddress)}</td>
      </tr>`
          : ''
      }
    </table>

    <div style="background-color: #fef2f2; border: 1px solid #fee2e2; border-radius: 6px; padding: 12px 16px; margin-top: 16px; font-size: 13px; color: #991b1b;">
      <strong>Action Required:</strong> If you did not authorize this change or recognize this activity, contact your hospital system administrator immediately to lock your credentials.
    </div>
  `;

  const text = `MedStock AI Security Notice: ${title}

Hello ${recipientName || 'Staff Member'},

A security event occurred on your MedStock AI account at ${hospitalName || 'your hospital'}:
- Event: ${title}
- Details: ${details || 'Account status updated'}
- Timestamp: ${formatDateTime(timestamp)}
${ipAddress ? `- Origin IP: ${ipAddress}\n` : ''}
If you did not perform or authorize this action, contact your hospital administrator immediately.`;

  return {
    subject,
    html: renderBaseLayout({
      title,
      subtitle: 'Account Security Monitoring',
      hospitalName,
      contentHtml,
      actionLink: '/profile',
      actionText: 'Review Account Security',
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 4. MEDICINE ALERTS
export function medicineAlertEmail({ hospitalName, alerts = [] }) {
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length;
  const subject = `MedStock AI Inventory Alert: ${alerts.length} Medicine ${alerts.length === 1 ? 'Notice' : 'Notices'} (${criticalCount} Critical)`;

  const rowsHtml = alerts
    .map(
      (a) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px; font-weight: 600; color: #0f172a; font-size: 13px;">${escapeHtml(a.medicineName || a.title)}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #64748b;">${escapeHtml(a.batchNumber || '—')}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #334155;">${escapeHtml(a.details || a.message)}</td>
        <td style="padding: 10px 12px; font-size: 12px;">
          <span style="display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 11px; ${
            a.severity === 'critical'
              ? 'background-color: #fee2e2; color: #991b1b;'
              : 'background-color: #fef3c7; color: #92400e;'
          }">
            ${escapeHtml((a.severity || a.type || 'warning').toUpperCase())}
          </span>
        </td>
      </tr>`
    )
    .join('');

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Pharmacy &amp; Inventory Management Team,</p>
    <p style="margin: 0 0 16px 0;">
      The automated inventory monitor detected <strong>${alerts.length} medicine stock ${alerts.length === 1 ? 'condition' : 'conditions'}</strong> requiring clinical attention at <strong>${escapeHtml(hospitalName)}</strong>:
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; width: 100%;">
      <thead>
        <tr style="background-color: #f1f5f9; text-align: left; font-size: 12px; color: #475569; font-weight: 700; text-transform: uppercase; letter-spacing: 0.5px;">
          <th style="padding: 10px 12px;">Medicine</th>
          <th style="padding: 10px 12px;">Batch</th>
          <th style="padding: 10px 12px;">Status / Message</th>
          <th style="padding: 10px 12px;">Severity</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <p style="font-size: 13px; color: #64748b; margin-top: 16px;">
      Early intervention prevents stockouts and reduces drug wastage through first-expiry first-out (FEFO) dispensing or cross-hospital exchange.
    </p>
  `;

  const textLines = alerts.map((a) => `- [${(a.type || a.severity).toUpperCase()}] ${a.medicineName || a.title} (Batch: ${a.batchNumber || 'N/A'}): ${a.details || a.message}`).join('\n');
  const text = `MedStock AI Medicine Alert - ${hospitalName}\n\nAttention: Pharmacy Team\n\n${textLines}\n\nReview your inventory in MedStock AI.`;

  return {
    subject,
    html: renderBaseLayout({
      title: 'Medicine Inventory Alert',
      subtitle: 'Stock Level & Expiry Monitoring',
      hospitalName,
      contentHtml,
      actionLink: '/inventory',
      actionText: 'Review Pharmacy Stock',
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 5. BLOOD BANK ALERTS
export function bloodAlertEmail({ hospitalName, alerts = [], urgentRequest = null }) {
  const isUrgent = !!urgentRequest || alerts.some((a) => a.severity === 'critical');
  const subject = `MedStock AI Blood Bank Notice: ${isUrgent ? 'URGENT Blood Inventory Alert' : 'Blood Inventory Update'} - ${hospitalName}`;

  let urgentSection = '';
  if (urgentRequest) {
    urgentSection = `
      <div style="background-color: #fef2f2; border: 1px solid #fee2e2; border-left: 4px solid #ef4444; border-radius: 6px; padding: 14px 18px; margin-bottom: 20px;">
        <div style="font-weight: 700; color: #991b1b; font-size: 14px; margin-bottom: 6px;">
          CRITICAL / EMERGENCY BLOOD REQUEST: ${escapeHtml(urgentRequest.requestNumber || '')}
        </div>
        <div style="font-size: 13px; color: #7f1d1d; line-height: 1.5;">
          <strong>Requesting Hospital:</strong> ${escapeHtml(urgentRequest.requesterHospitalName || 'Partner Hospital')}<br>
          <strong>Blood Group &amp; Component:</strong> ${escapeHtml(urgentRequest.bloodGroup)} ${escapeHtml(urgentRequest.component)}<br>
          <strong>Quantity Required:</strong> ${escapeHtml(urgentRequest.quantity)} units<br>
          <strong>Clinical Reason:</strong> ${escapeHtml(urgentRequest.reason || 'Urgent transfusion requirement')}<br>
          <strong>Contact:</strong> ${escapeHtml(urgentRequest.contactName || '')} (${escapeHtml(urgentRequest.contactPhone || '')})
        </div>
      </div>
    `;
  }

  const rowsHtml = alerts
    .map(
      (a) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px; font-weight: 700; color: #0f172a; font-size: 14px;">${escapeHtml(a.bloodGroup || '—')}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #475569;">${escapeHtml(a.component || 'Whole / Packed')}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #334155;">${escapeHtml(a.message || a.details)}</td>
        <td style="padding: 10px 12px; font-size: 12px;">
          <span style="display: inline-block; padding: 3px 8px; border-radius: 4px; font-weight: 700; font-size: 11px; ${
            a.severity === 'critical' ? 'background-color: #fee2e2; color: #991b1b;' : 'background-color: #fef3c7; color: #92400e;'
          }">
            ${escapeHtml((a.severity || 'warning').toUpperCase())}
          </span>
        </td>
      </tr>`
    )
    .join('');

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Blood Bank Officers &amp; Staff,</p>
    ${urgentSection}
    ${
      alerts.length
        ? `
      <p style="margin: 0 0 16px 0;">
        Current blood storage checks flagged <strong>${alerts.length} blood inventory ${alerts.length === 1 ? 'alert' : 'alerts'}</strong> at <strong>${escapeHtml(hospitalName)}</strong>:
      </p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 16px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; width: 100%;">
        <thead>
          <tr style="background-color: #f1f5f9; text-align: left; font-size: 12px; color: #475569; font-weight: 700; text-transform: uppercase;">
            <th style="padding: 10px 12px;">Group</th>
            <th style="padding: 10px 12px;">Component</th>
            <th style="padding: 10px 12px;">Status</th>
            <th style="padding: 10px 12px;">Severity</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
        </tbody>
      </table>`
        : ''
    }
  `;

  const text = `MedStock AI Blood Bank Notice - ${hospitalName}\n\n${
    urgentRequest
      ? `URGENT BLOOD REQUEST: ${urgentRequest.requestNumber}\nRequester: ${urgentRequest.requesterHospitalName}\nGroup: ${urgentRequest.bloodGroup} ${urgentRequest.component} (${urgentRequest.quantity} units)\nReason: ${urgentRequest.reason}\n\n`
      : ''
  }${alerts.map((a) => `- ${a.bloodGroup} ${a.component}: ${a.message || a.details}`).join('\n')}`;

  return {
    subject,
    html: renderBaseLayout({
      title: isUrgent ? 'URGENT Blood Alert' : 'Blood Bank Status Notice',
      subtitle: 'Transfusion Safety & Stock Monitoring',
      hospitalName,
      contentHtml,
      actionLink: '/blood',
      actionText: 'Open Blood Bank System',
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 6. EMERGENCY RESOURCE EXCHANGE
export function exchangeEmail({ type, requestNumber, kind, resourceName, quantity, unit, urgency, hospitalName, otherHospitalName, actionUser, details, notes }) {
  const eventTitles = {
    new_request: 'New Resource Request Received',
    approved: 'Resource Request Approved',
    partially_approved: 'Resource Request Partially Approved',
    rejected: 'Resource Request Declined',
    ready_for_transfer: 'Stock Prepared & Ready for Transfer',
    dispatched: 'Stock Dispatched / In Transit',
    received: 'Transfer Receipt Confirmed',
    completed: 'Exchange Transfer Completed',
    cancelled: 'Exchange Request Cancelled',
  };

  const title = eventTitles[type] || `Resource Exchange: ${type}`;
  const subject = `MedStock AI Exchange [${requestNumber}]: ${title} (${urgency ? urgency.toUpperCase() : 'ROUTINE'})`;

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Clinical Resource Exchange Coordination,</p>
    <p style="margin: 0 0 20px 0;">
      An update occurred on Emergency Resource Exchange request <strong>${escapeHtml(requestNumber)}</strong> between <strong>${escapeHtml(hospitalName)}</strong> and <strong>${escapeHtml(otherHospitalName)}</strong>.
    </p>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; width: 140px; border-bottom: 1px solid #e2e8f0;">Request Number</td>
        <td style="padding: 10px 14px; font-size: 13px; font-weight: 700; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(requestNumber)}</td>
      </tr>
      <tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Resource</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #0f172a; font-weight: 600; border-bottom: 1px solid #e2e8f0;">
          ${escapeHtml(resourceName)} (${escapeHtml(kind)})
        </td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Quantity</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">
          <strong>${escapeHtml(quantity)}</strong> ${escapeHtml(unit || 'unit(s)')}
        </td>
      </tr>
      <tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Priority Level</td>
        <td style="padding: 10px 14px; font-size: 13px; border-bottom: 1px solid #e2e8f0;">
          <span style="display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; ${
            urgency === 'emergency' ? 'background-color: #fee2e2; color: #991b1b;' : urgency === 'urgent' ? 'background-color: #fef3c7; color: #92400e;' : 'background-color: #f1f5f9; color: #475569;'
          }">
            ${escapeHtml((urgency || 'routine').toUpperCase())}
          </span>
        </td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Updated Status</td>
        <td style="padding: 10px 14px; font-size: 13px; font-weight: 700; color: #0d9488; border-bottom: 1px solid #e2e8f0;">${escapeHtml(title)}</td>
      </tr>
      ${
        actionUser
          ? `<tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Action Recorded By</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">${escapeHtml(actionUser)}</td>
      </tr>`
          : ''
      }
      ${
        notes
          ? `<tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569;">Notes / Reason</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155;">${escapeHtml(notes)}</td>
      </tr>`
          : ''
      }
    </table>

    ${
      details
        ? `<div style="background-color: #f8fafc; border-left: 3px solid #0d9488; padding: 12px 16px; margin-top: 16px; font-size: 13px; color: #334155;">
      ${escapeHtml(details)}
    </div>`
        : ''
    }
  `;

  const text = `MedStock AI Exchange Update [${requestNumber}]
Status: ${title}
Resource: ${resourceName} (${quantity} ${unit || 'units'})
Urgency: ${urgency}
Between: ${hospitalName} and ${otherHospitalName}
Notes: ${notes || 'N/A'}`;

  return {
    subject,
    html: renderBaseLayout({
      title,
      subtitle: `Request Ref: ${requestNumber}`,
      hospitalName,
      contentHtml,
      actionLink: '/exchange',
      actionText: 'Open Resource Exchange',
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 7. PROCUREMENT EMAILS
export function procurementEmail({ type, poNumber, supplierName, hospitalName, items = [], totalAmount, expectedDate, notes, actionUser }) {
  const isSupplierPo = type === 'supplier_po';
  const isDelivery = type === 'delivery_update' || type === 'goods_received';

  const subject = isSupplierPo
    ? `PURCHASE ORDER [${poNumber}] - ${hospitalName}`
    : isDelivery
    ? `MedStock AI Procurement: Goods Received for PO ${poNumber}`
    : `MedStock AI Purchase Order Update: ${poNumber}`;

  const itemsTableHtml = `
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 16px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; width: 100%;">
      <thead>
        <tr style="background-color: #f1f5f9; text-align: left; font-size: 12px; color: #475569; font-weight: 700; text-transform: uppercase;">
          <th style="padding: 10px 12px;">Item / Medicine</th>
          <th style="padding: 10px 12px; text-align: center;">Quantity</th>
          ${!isDelivery ? '<th style="padding: 10px 12px; text-align: right;">Unit Price (₹)</th>' : ''}
          ${isDelivery ? '<th style="padding: 10px 12px;">Batch Recorded</th>' : ''}
          ${!isDelivery ? '<th style="padding: 10px 12px; text-align: right;">Line Total (₹)</th>' : ''}
        </tr>
      </thead>
      <tbody>
        ${items
          .map(
            (i) => `
          <tr style="border-bottom: 1px solid #e2e8f0;">
            <td style="padding: 10px 12px; font-weight: 600; color: #0f172a; font-size: 13px;">${escapeHtml(i.medicineName || i.name)}</td>
            <td style="padding: 10px 12px; text-align: center; font-size: 13px; color: #334155;"><strong>${escapeHtml(i.quantity)}</strong></td>
            ${!isDelivery ? `<td style="padding: 10px 12px; text-align: right; font-size: 13px; color: #334155;">₹${(Number(i.unitPrice) || 0).toFixed(2)}</td>` : ''}
            ${isDelivery ? `<td style="padding: 10px 12px; font-size: 13px; color: #0d9488; font-weight: 600;">${escapeHtml(i.batchNumber || 'Assigned')}</td>` : ''}
            ${!isDelivery ? `<td style="padding: 10px 12px; text-align: right; font-size: 13px; font-weight: 600; color: #0f172a;">₹${((Number(i.quantity) || 0) * (Number(i.unitPrice) || 0)).toFixed(2)}</td>` : ''}
          </tr>`
          )
          .join('')}
      </tbody>
    </table>
  `;

  const contentHtml = isSupplierPo
    ? `
    <p style="margin: 0 0 16px 0;">Dear <strong>${escapeHtml(supplierName)}</strong> Sales / Order Desk,</p>
    <p style="margin: 0 0 16px 0;">
      Please find the official purchase order <strong>${escapeHtml(poNumber)}</strong> issued by <strong>${escapeHtml(hospitalName)}</strong>:
    </p>

    <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px 18px; margin: 16px 0; font-size: 13px;">
      <strong>Purchase Order:</strong> ${escapeHtml(poNumber)}<br>
      <strong>Hospital Name:</strong> ${escapeHtml(hospitalName)}<br>
      <strong>Expected Delivery Date:</strong> ${formatDate(expectedDate)}<br>
      ${notes ? `<strong>Order Notes:</strong> ${escapeHtml(notes)}<br>` : ''}
    </div>

    ${itemsTableHtml}

    <div style="text-align: right; font-size: 15px; font-weight: 700; color: #0f172a; margin: 16px 0;">
      Total Order Amount: ₹${(Number(totalAmount) || 0).toFixed(2)}
    </div>

    <p style="font-size: 13px; color: #64748b; margin-top: 20px;">
      Please confirm receipt of this purchase order and notify us with shipping and tracking details once dispatched.
    </p>
  `
    : `
    <p style="margin: 0 0 16px 0;">Pharmacy &amp; Procurement Staff,</p>
    <p style="margin: 0 0 16px 0;">
      ${
        isDelivery
          ? `Goods from purchase order <strong>${escapeHtml(poNumber)}</strong> (${escapeHtml(supplierName)}) have been received and verified into stock.`
          : `Purchase order <strong>${escapeHtml(poNumber)}</strong> has been placed with supplier <strong>${escapeHtml(supplierName)}</strong>.`
      }
    </p>

    ${itemsTableHtml}

    <div style="background-color: #f8fafc; border-left: 3px solid #0d9488; padding: 12px 16px; margin-top: 16px; font-size: 13px;">
      ${actionUser ? `<strong>Authorized by:</strong> ${escapeHtml(actionUser)}<br>` : ''}
      <strong>Total Value:</strong> ₹${(Number(totalAmount) || 0).toFixed(2)}<br>
      ${expectedDate ? `<strong>Expected Date:</strong> ${formatDate(expectedDate)}<br>` : ''}
    </div>
  `;

  const text = `MedStock AI Purchase Order: ${poNumber}
Hospital: ${hospitalName}
Supplier: ${supplierName}
Total: ₹${(Number(totalAmount) || 0).toFixed(2)}
${items.map((i) => `- ${i.medicineName || i.name}: ${i.quantity} units`).join('\n')}`;

  return {
    subject,
    html: renderBaseLayout({
      title: isSupplierPo ? 'Official Purchase Order' : isDelivery ? 'Goods Receipt Notice' : 'Purchase Order Status',
      subtitle: `Reference: ${poNumber}`,
      hospitalName,
      contentHtml,
      actionLink: '/purchase-orders',
      actionText: 'View Purchase Order',
      footerNotice: isSupplierPo ? 'This is an official hospital procurement document generated by MedStock AI.' : undefined,
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 8. STOCK DISCREPANCY ALERTS
export function stockDiscrepancyEmail({ hospitalName, kind, countNumber, countedByName, varianceLines = [], totals = {} }) {
  const subject = `MedStock AI Alert: Physical Stock Discrepancy Detected (${varianceLines.length} Item${varianceLines.length === 1 ? '' : 's'}) - ${hospitalName}`;

  const rowsHtml = varianceLines
    .map(
      (l) => `
      <tr style="border-bottom: 1px solid #e2e8f0;">
        <td style="padding: 10px 12px; font-weight: 600; color: #0f172a; font-size: 13px;">${escapeHtml(l.medicineName || l.unitNumber || 'Item')}</td>
        <td style="padding: 10px 12px; font-size: 13px; color: #64748b;">${escapeHtml(l.batchNumber || l.bloodGroup || '—')}</td>
        <td style="padding: 10px 12px; text-align: center; font-size: 13px; color: #334155;">${escapeHtml(l.systemQty)}</td>
        <td style="padding: 10px 12px; text-align: center; font-size: 13px; color: #334155; font-weight: 600;">${escapeHtml(l.countedQty)}</td>
        <td style="padding: 10px 12px; text-align: center; font-size: 13px; font-weight: 700; ${
          l.variance < 0 ? 'color: #dc2626;' : 'color: #0d9488;'
        }">
          ${l.variance > 0 ? '+' : ''}${escapeHtml(l.variance)}
        </td>
      </tr>`
    )
    .join('');

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hospital Administrator &amp; Audit Supervisors,</p>
    <p style="margin: 0 0 16px 0;">
      A physical stock audit submitted by <strong>${escapeHtml(countedByName || 'Staff')}</strong> identified 
      <strong>${varianceLines.length} inventory variance line${varianceLines.length === 1 ? '' : 's'}</strong> at <strong>${escapeHtml(hospitalName)}</strong>:
    </p>

    <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 6px; padding: 12px 16px; margin: 16px 0; font-size: 13px; color: #9f1239;">
      <strong>Audit Summary:</strong> System Expected: ${escapeHtml(totals.systemQty || 0)} | Physical Counted: ${escapeHtml(totals.countedQty || 0)} | Net Variance: ${escapeHtml(totals.variance || 0)}
    </div>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 16px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden; width: 100%;">
      <thead>
        <tr style="background-color: #f1f5f9; text-align: left; font-size: 12px; color: #475569; font-weight: 700; text-transform: uppercase;">
          <th style="padding: 10px 12px;">Item</th>
          <th style="padding: 10px 12px;">Batch / Group</th>
          <th style="padding: 10px 12px; text-align: center;">System Qty</th>
          <th style="padding: 10px 12px; text-align: center;">Counted</th>
          <th style="padding: 10px 12px; text-align: center;">Variance</th>
        </tr>
      </thead>
      <tbody>
        ${rowsHtml}
      </tbody>
    </table>

    <p style="font-size: 13px; color: #64748b; margin-top: 16px;">
      Physical discrepancies require administrative review before inventory adjustments or write-offs are authorized.
    </p>
  `;

  const text = `MedStock AI Stock Discrepancy Alert - ${hospitalName}
Count Type: ${kind}
Submitted by: ${countedByName}
Variances: ${varianceLines.length} item(s)
${varianceLines.map((l) => `- ${l.medicineName || l.unitNumber}: Expected ${l.systemQty}, Counted ${l.countedQty} (Variance: ${l.variance})`).join('\n')}`;

  return {
    subject,
    html: renderBaseLayout({
      title: 'Physical Count Discrepancy',
      subtitle: `Audit Count Ref: ${countNumber || 'Stock Verification'}`,
      hospitalName,
      contentHtml,
      actionLink: '/approvals',
      actionText: 'Review Count in Approvals',
    }),
    text,
  };
}

// ------------------------------------------------------------------------------------------------ 9. AUTOMATED INVENTORY REPORT
export function inventoryReportEmail({ hospitalName, frequency = 'daily', period, summary = {} }) {
  const subject = `MedStock AI ${frequency === 'weekly' ? 'Weekly' : 'Daily'} Hospital Inventory Summary - ${hospitalName}`;

  const contentHtml = `
    <p style="margin: 0 0 16px 0;">Hospital Administration &amp; Clinical Management,</p>
    <p style="margin: 0 0 20px 0;">
      Please find the automated <strong>${escapeHtml(frequency)} inventory and stock health summary</strong> for <strong>${escapeHtml(hospitalName)}</strong> (${escapeHtml(period)}). A comprehensive PDF report is attached to this email.
    </p>

    <!-- KPI Metric Cards -->
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0;">
      <tr>
        <td width="32%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; text-align: center;">
          <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Total Stock Value</div>
          <div style="font-size: 20px; font-weight: 800; color: #0f172a; margin-top: 4px;">₹${(Number(summary.totalValue) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">${summary.totalMedicines || 0} medicines</div>
        </td>
        <td width="2%">&nbsp;</td>
        <td width="32%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; text-align: center;">
          <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Sellable Units</div>
          <div style="font-size: 20px; font-weight: 800; color: #0d9488; margin-top: 4px;">${(Number(summary.sellableUnits) || 0).toLocaleString()}</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">In-date &amp; verified</div>
        </td>
        <td width="2%">&nbsp;</td>
        <td width="32%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 6px; padding: 14px; text-align: center;">
          <div style="font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase;">Action Needed</div>
          <div style="font-size: 20px; font-weight: 800; color: ${summary.lowStockCount > 0 || summary.expiredCount > 0 ? '#dc2626' : '#0f172a'}; margin-top: 4px;">
            ${(summary.lowStockCount || 0) + (summary.expiredCount || 0)}
          </div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">${summary.lowStockCount || 0} low · ${summary.expiredCount || 0} expired</div>
        </td>
      </tr>
    </table>

    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin: 20px 0; border: 1px solid #e2e8f0; border-radius: 6px; overflow: hidden;">
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; width: 180px; border-bottom: 1px solid #e2e8f0;">Reporting Period</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #0f172a; border-bottom: 1px solid #e2e8f0;">${escapeHtml(period)}</td>
      </tr>
      <tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Active Categories</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">${escapeHtml(summary.categoryCount || 0)}</td>
      </tr>
      <tr style="background-color: #f8fafc;">
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569; border-bottom: 1px solid #e2e8f0;">Blood Bank Available Units</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #334155; border-bottom: 1px solid #e2e8f0;">${escapeHtml(summary.bloodAvailableUnits ?? 'N/A')}</td>
      </tr>
      <tr>
        <td style="padding: 10px 14px; font-weight: 600; font-size: 13px; color: #475569;">PDF Report Document</td>
        <td style="padding: 10px 14px; font-size: 13px; color: #0d9488; font-weight: 600;">Attached (${hospitalName.replace(/[^A-Za-z0-9]/g, '_')}_Inventory_Report.pdf)</td>
      </tr>
    </table>
  `;

  const text = `MedStock AI Inventory Report - ${hospitalName} (${period})
Total Value: ₹${(Number(summary.totalValue) || 0).toLocaleString()}
Sellable Units: ${summary.sellableUnits || 0}
Low Stock Items: ${summary.lowStockCount || 0}
Expired Batches: ${summary.expiredCount || 0}
Blood Units Available: ${summary.bloodAvailableUnits ?? 'N/A'}
See attached PDF for itemized breakdowns.`;

  return {
    subject,
    html: renderBaseLayout({
      title: `${frequency === 'weekly' ? 'Weekly' : 'Daily'} Inventory Summary`,
      subtitle: `Stock Health Report · ${period}`,
      hospitalName,
      contentHtml,
      actionLink: '/reports',
      actionText: 'View Online Reports',
    }),
    text,
  };
}
