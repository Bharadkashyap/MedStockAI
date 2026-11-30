import PDFDocument from 'pdfkit';

/**
 * Generates a clean, professional PDF summary report of hospital inventory.
 * Uses PDFKit to stream into an in-memory buffer.
 *
 * @param {Object} data
 * @param {string} data.hospitalName
 * @param {string} data.hospitalCode
 * @param {string} data.period
 * @param {Object} data.summary
 * @param {Array} data.categories
 * @param {Array} data.attentionItems
 * @param {Array} data.bloodSummary
 * @returns {Promise<Buffer>}
 */
export function generateInventoryPdf({
  hospitalName = 'Hospital Inventory Report',
  hospitalCode = '',
  period = new Date().toISOString().slice(0, 10),
  summary = {},
  categories = [],
  attentionItems = [],
  bloodSummary = [],
}) {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 40,
        info: {
          Title: `MedStock AI Inventory Report - ${hospitalName}`,
          Author: 'MedStock AI Medical Management',
          Subject: 'Hospital Inventory & Stock Summary',
        },
      });

      const chunks = [];
      doc.on('data', (chunk) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (err) => reject(err));

      const navy = '#0f172a';
      const teal = '#0d9488';
      const slate = '#475569';
      const lightGray = '#f1f5f9';
      const borderGray = '#cbd5e1';
      const darkText = '#1e293b';

      // ---------------- Header ----------------
      doc.rect(40, 40, 515, 60).fill(navy);

      doc.fillColor('#ffffff').fontSize(16).font('Helvetica-Bold')
        .text('MEDSTOCK AI', 56, 52);

      doc.fillColor(teal).fontSize(9).font('Helvetica-Bold')
        .text('HOSPITAL RESOURCE MANAGEMENT', 56, 72);

      doc.fillColor('#ffffff').fontSize(12).font('Helvetica-Bold')
        .text(hospitalName.toUpperCase(), 250, 52, { width: 290, align: 'right' });

      doc.fillColor('#94a3b8').fontSize(9).font('Helvetica')
        .text(`Report Period: ${period} ${hospitalCode ? '| Code: ' + hospitalCode : ''}`, 250, 72, { width: 290, align: 'right' });

      let y = 118;

      // ---------------- Section: Executive Summary ----------------
      doc.fillColor(navy).fontSize(12).font('Helvetica-Bold').text('Executive Inventory Summary', 40, y);
      y += 18;

      // KPI boxes (3 boxes across)
      const boxWidth = 163;
      const boxHeight = 52;

      // Box 1: Stock Value
      doc.rect(40, y, boxWidth, boxHeight).fillAndStroke(lightGray, borderGray);
      doc.fillColor(slate).fontSize(8).font('Helvetica-Bold').text('TOTAL STOCK VALUE', 48, y + 8);
      doc.fillColor(navy).fontSize(14).font('Helvetica-Bold')
        .text(`INR ${(Number(summary.totalValue) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`, 48, y + 22);
      doc.fillColor(slate).fontSize(8).font('Helvetica')
        .text(`${summary.totalMedicines || 0} active catalog medicines`, 48, y + 38);

      // Box 2: Sellable Units
      doc.rect(40 + boxWidth + 12, y, boxWidth, boxHeight).fillAndStroke(lightGray, borderGray);
      doc.fillColor(slate).fontSize(8).font('Helvetica-Bold').text('SELLABLE UNITS IN STOCK', 40 + boxWidth + 20, y + 8);
      doc.fillColor(teal).fontSize(14).font('Helvetica-Bold')
        .text((Number(summary.sellableUnits) || 0).toLocaleString(), 40 + boxWidth + 20, y + 22);
      doc.fillColor(slate).fontSize(8).font('Helvetica')
        .text('In-date and verified stock', 40 + boxWidth + 20, y + 38);

      // Box 3: Attention Items
      doc.rect(40 + (boxWidth + 12) * 2, y, boxWidth, boxHeight).fillAndStroke(lightGray, borderGray);
      doc.fillColor(slate).fontSize(8).font('Helvetica-Bold').text('ACTION REQUIRED', 40 + (boxWidth + 12) * 2 + 8, y + 8);
      const actionCount = (summary.lowStockCount || 0) + (summary.expiredCount || 0);
      doc.fillColor(actionCount > 0 ? '#b91c1c' : navy).fontSize(14).font('Helvetica-Bold')
        .text(actionCount.toString(), 40 + (boxWidth + 12) * 2 + 8, y + 22);
      doc.fillColor(slate).fontSize(8).font('Helvetica')
        .text(`${summary.lowStockCount || 0} low stock | ${summary.expiredCount || 0} expired`, 40 + (boxWidth + 12) * 2 + 8, y + 38);

      y += boxHeight + 22;

      // ---------------- Section: Category Breakdown ----------------
      if (categories && categories.length > 0) {
        doc.fillColor(navy).fontSize(11).font('Helvetica-Bold').text('Stock Valuation by Category', 40, y);
        y += 14;

        // Table Header
        doc.rect(40, y, 515, 18).fill(navy);
        doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
        doc.text('CATEGORY', 46, y + 5, { width: 180 });
        doc.text('MEDICINES', 230, y + 5, { width: 80, align: 'center' });
        doc.text('UNITS IN STOCK', 315, y + 5, { width: 100, align: 'center' });
        doc.text('VALUATION (INR)', 420, y + 5, { width: 125, align: 'right' });
        y += 18;

        const maxCat = Math.min(categories.length, 6);
        for (let i = 0; i < maxCat; i++) {
          const c = categories[i];
          const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
          doc.rect(40, y, 515, 16).fill(bg);
          doc.fillColor(darkText).fontSize(8).font('Helvetica');
          doc.text(c.category || 'Uncategorised', 46, y + 4, { width: 180, ellipsis: true });
          doc.text((c.medicines || 0).toString(), 230, y + 4, { width: 80, align: 'center' });
          doc.text((c.units || 0).toLocaleString(), 315, y + 4, { width: 100, align: 'center' });
          doc.text(`INR ${(Number(c.value) || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`, 420, y + 4, { width: 125, align: 'right' });
          y += 16;
        }
        y += 16;
      }

      // ---------------- Section: Attention Items (Low stock / Expiry) ----------------
      if (attentionItems && attentionItems.length > 0) {
        doc.fillColor(navy).fontSize(11).font('Helvetica-Bold').text('Critical Stock Alerts (Low Stock / Expiring)', 40, y);
        y += 14;

        doc.rect(40, y, 515, 18).fill(navy);
        doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
        doc.text('MEDICINE NAME', 46, y + 5, { width: 180 });
        doc.text('CATEGORY', 230, y + 5, { width: 100 });
        doc.text('CURRENT STOCK', 335, y + 5, { width: 85, align: 'center' });
        doc.text('REORDER LEVEL', 425, y + 5, { width: 60, align: 'center' });
        doc.text('STATUS', 490, y + 5, { width: 60, align: 'right' });
        y += 18;

        const maxAtt = Math.min(attentionItems.length, 6);
        for (let i = 0; i < maxAtt; i++) {
          const item = attentionItems[i];
          const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
          doc.rect(40, y, 515, 16).fill(bg);
          doc.fillColor(darkText).fontSize(8).font('Helvetica');
          doc.text(item.name || 'Medicine', 46, y + 4, { width: 180, ellipsis: true });
          doc.text(item.category || 'General', 230, y + 4, { width: 100, ellipsis: true });
          doc.text((item.sellable || 0).toString(), 335, y + 4, { width: 85, align: 'center' });
          doc.text((item.reorderLevel || 0).toString(), 425, y + 4, { width: 60, align: 'center' });

          const statusColor = item.sellable === 0 ? '#b91c1c' : item.sellable <= item.reorderLevel ? '#d97706' : darkText;
          doc.fillColor(statusColor).fontSize(8).font('Helvetica-Bold')
            .text(item.sellable === 0 ? 'OUT' : 'LOW', 490, y + 4, { width: 60, align: 'right' });
          y += 16;
        }
        y += 16;
      }

      // ---------------- Section: Blood Bank Overview (if bloodSummary exists) ----------------
      if (bloodSummary && bloodSummary.length > 0) {
        doc.fillColor(navy).fontSize(11).font('Helvetica-Bold').text('Blood Bank Available Inventory', 40, y);
        y += 14;

        doc.rect(40, y, 515, 18).fill(navy);
        doc.fillColor('#ffffff').fontSize(8).font('Helvetica-Bold');
        doc.text('BLOOD GROUP', 46, y + 5, { width: 140 });
        doc.text('AVAILABLE UNITS', 190, y + 5, { width: 110, align: 'center' });
        doc.text('QUARANTINED', 305, y + 5, { width: 100, align: 'center' });
        doc.text('RESERVED', 410, y + 5, { width: 140, align: 'right' });
        y += 18;

        for (let i = 0; i < bloodSummary.length; i++) {
          const b = bloodSummary[i];
          const bg = i % 2 === 0 ? '#ffffff' : '#f8fafc';
          doc.rect(40, y, 515, 16).fill(bg);
          doc.fillColor(darkText).fontSize(8).font('Helvetica');
          doc.text(b.group || 'O+', 46, y + 4, { width: 140 });
          doc.text((b.available || 0).toString(), 190, y + 4, { width: 110, align: 'center' });
          doc.text((b.quarantined || 0).toString(), 305, y + 4, { width: 100, align: 'center' });
          doc.text((b.reserved || 0).toString(), 410, y + 4, { width: 140, align: 'right' });
          y += 16;
        }
        y += 16;
      }

      // ---------------- Footer ----------------
      const footerY = 750;
      doc.rect(40, footerY, 515, 1).fill(borderGray);

      doc.fillColor(slate).fontSize(8).font('Helvetica')
        .text('CONFIDENTIAL MEDICAL RECORD - MEDSTOCK AI SECURE REPORTING', 40, footerY + 8);

      doc.fillColor(slate).fontSize(8).font('Helvetica')
        .text(`Generated: ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`, 320, footerY + 8, { width: 235, align: 'right' });

      doc.end();
    } catch (err) {
      reject(err);
    }
  });
}
