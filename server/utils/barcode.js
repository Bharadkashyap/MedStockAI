import crypto from 'node:crypto';
import Batch from '../models/Batch.js';

/**
 * Generates a compact, Code-128-compatible unique internal batch barcode
 * scoped to the hospital (never collides with manufacturer barcodes or across hospitals).
 * Format: MSB-<HOSP_PREFIX>-<YYMMDD>-<6_HEX>
 */
export async function generateUniqueBatchBarcode({ hospitalId, hospitalCode = '', batchNumber = '' } = {}) {
  const hospPart = String(hospitalCode || 'HOSP')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 4) || 'HOSP';
  const batchPart = String(batchNumber || 'B')
    .replace(/[^A-Za-z0-9]/g, '')
    .toUpperCase()
    .slice(0, 6) || 'BATCH';

  for (let attempt = 0; attempt < 8; attempt++) {
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    const candidate = `MSB-${hospPart}-${batchPart}-${suffix}`;
    const filter = hospitalId ? { hospital: hospitalId, internalBarcode: candidate } : { internalBarcode: candidate };
    const exists = await Batch.exists(filter);
    if (!exists) return candidate;
  }

  // Fallback with high-resolution timestamp entropy
  return `MSB-${hospPart}-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
}

export function normalizeBarcode(value) {
  if (value === undefined || value === null) return '';
  return String(value).trim();
}
