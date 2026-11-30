import Hospital from '../models/Hospital.js';
import Setting from '../models/Setting.js';
import { sendInventoryReportEmail } from './emailService.js';
import { unscoped } from '../lib/tenant.js';

const DAY = 24 * 60 * 60 * 1000;

/**
 * Checks all approved hospitals and sends automated daily/weekly inventory summary
 * emails with attached PDF reports when they become due.
 */
export async function runAutomatedReportsScan() {
  try {
    const hospitals = await unscoped(() =>
      Hospital.find({ status: 'approved' }).select('_id name code').lean()
    );

    const now = Date.now();

    for (const hosp of hospitals) {
      try {
        const setting = await unscoped(() =>
          Setting.findOne({ hospital: hosp._id }).lean()
        );

        const config = setting?.emailNotifications?.automatedReports;
        // If explicitly disabled, skip
        if (config && config.enabled === false) continue;
        if (setting?.emailNotifications && setting.emailNotifications.enabled === false) continue;

        const frequency = config?.frequency === 'weekly' ? 'weekly' : 'daily';
        const requiredInterval = frequency === 'weekly' ? 7 * DAY : DAY;

        const lastSent = config?.lastSentAt ? new Date(config.lastSentAt).getTime() : 0;

        if (!lastSent || now - lastSent >= requiredInterval) {
          await sendInventoryReportEmail({
            hospitalId: hosp._id,
            frequency,
          });
        }
      } catch (hospErr) {
        console.error(`[ReportScheduler] Failed for ${hosp.name}:`, hospErr.message);
      }
    }
  } catch (err) {
    console.error('[ReportScheduler] Scan error:', err.message);
  }
}
