import { round2 } from './helpers.js';

/**
 * Pure packaging, conversion & exact paise pricing helpers for loose tablet/capsule billing.
 * Ensures zero floating-point drift and consistent base-unit (tablet/capsule) stock accounting.
 */

export function isLooseSaleEnabled(med) {
  return Boolean(med && med.allowLooseSale === true && Number(med.unitsPerStrip) >= 1);
}

export function getPackagingConfig(med = {}) {
  const allowLooseSale = Boolean(med.allowLooseSale);
  const baseUnit = med.baseUnit === 'Capsule' ? 'Capsule' : 'Tablet';
  const unitsPerStrip = allowLooseSale ? Math.max(1, Math.floor(Number(med.unitsPerStrip) || 1)) : 1;
  const stripsPerBox = med.stripsPerBox ? Math.max(1, Math.floor(Number(med.stripsPerBox))) : null;

  const rawStrip = med.stripSellingPrice ?? med.mrp;
  const stripPrice =
    rawStrip !== undefined && rawStrip !== null && rawStrip !== '' && Number.isFinite(Number(rawStrip))
      ? round2(Number(rawStrip))
      : 0;

  const hasExplicitTabletPrice =
    med.tabletSellingPrice !== undefined &&
    med.tabletSellingPrice !== null &&
    med.tabletSellingPrice !== '' &&
    Number.isFinite(Number(med.tabletSellingPrice));

  const tabletPrice = hasExplicitTabletPrice
    ? round2(Number(med.tabletSellingPrice))
    : allowLooseSale
    ? round2(stripPrice / unitsPerStrip)
    : round2(Number(med.mrp) || 0);

  return {
    allowLooseSale,
    baseUnit,
    unitsPerStrip,
    stripsPerBox,
    stripPrice,
    tabletPrice,
  };
}

/**
 * Converts a requested billing item ({ quantity, billingUnit }) into base inventory units (tablets)
 * and exact unit pricing in paise.
 *
 * @param {object} med - Medicine document
 * @param {object} item - { quantity, billingUnit?: 'strip' | 'tablet' | 'unit' }
 * @param {object|null} batch - Optional specific batch for fallback MRP on legacy non-loose items
 */
export function resolveBillingLineSpec(med, item, batch = null) {
  const rawQty = Number(item?.quantity);
  if (!Number.isInteger(rawQty) || rawQty <= 0) {
    const err = new Error('Every item needs a whole-number quantity above 0');
    err.statusCode = 400;
    throw err;
  }

  const reqUnit = item?.billingUnit ? String(item.billingUnit).toLowerCase().trim() : 'unit';
  const pkg = getPackagingConfig(med);

  if (reqUnit === 'tablet' || reqUnit === 'capsule' || reqUnit === 'loose') {
    if (!pkg.allowLooseSale) {
      const err = new Error(`${med.name} is not configured to allow loose tablet/capsule billing`);
      err.statusCode = 400;
      throw err;
    }
    const unitPrice = pkg.tabletPrice;
    const totalPaise = Math.round(unitPrice * 100) * rawQty;
    return {
      billingUnit: 'tablet',
      unitLabel: pkg.baseUnit.toLowerCase(),
      billedQuantity: rawQty,
      baseQuantity: rawQty,
      unitsPerStrip: pkg.unitsPerStrip,
      unitPrice,
      totalPaise,
      lineTotal: round2(totalPaise / 100),
    };
  }

  if (reqUnit === 'strip') {
    if (!pkg.allowLooseSale) {
      // Standard non-loose strip medicine: 1 unit in stock === 1 strip
      if (med.unit && med.unit !== 'strip') {
        const err = new Error(`${med.name} is sold by ${med.unit}, not strip`);
        err.statusCode = 400;
        throw err;
      }
      const unitPrice = round2(batch?.mrp ?? med.mrp ?? 0);
      const totalPaise = Math.round(unitPrice * 100) * rawQty;
      return {
        billingUnit: 'strip',
        unitLabel: 'strip',
        billedQuantity: rawQty,
        baseQuantity: rawQty,
        unitsPerStrip: 1,
        unitPrice,
        totalPaise,
        lineTotal: round2(totalPaise / 100),
      };
    }

    const baseQuantity = rawQty * pkg.unitsPerStrip;
    const unitPrice = pkg.stripPrice;
    const totalPaise = Math.round(unitPrice * 100) * rawQty;
    return {
      billingUnit: 'strip',
      unitLabel: 'strip',
      billedQuantity: rawQty,
      baseQuantity,
      unitsPerStrip: pkg.unitsPerStrip,
      unitPrice,
      totalPaise,
      lineTotal: round2(totalPaise / 100),
    };
  }

  if (reqUnit === 'unit') {
    // Default/legacy calls without explicit billingUnit:
    // - If allowLooseSale is true, base unit is individual tablet (consistent with Batch.quantity).
    // - If allowLooseSale is false, uses existing unit & batch.mrp || med.mrp untouched.
    if (pkg.allowLooseSale) {
      const unitPrice = pkg.tabletPrice;
      const totalPaise = Math.round(unitPrice * 100) * rawQty;
      return {
        billingUnit: 'tablet',
        unitLabel: pkg.baseUnit.toLowerCase(),
        billedQuantity: rawQty,
        baseQuantity: rawQty,
        unitsPerStrip: pkg.unitsPerStrip,
        unitPrice,
        totalPaise,
        lineTotal: round2(totalPaise / 100),
      };
    }

    const unitPrice = round2(batch?.mrp ?? med.mrp ?? 0);
    const totalPaise = Math.round(unitPrice * 100) * rawQty;
    return {
      billingUnit: 'unit',
      unitLabel: med.unit || 'unit',
      billedQuantity: rawQty,
      baseQuantity: rawQty,
      unitsPerStrip: 1,
      unitPrice,
      totalPaise,
      lineTotal: round2(totalPaise / 100),
    };
  }

  const err = new Error(`Invalid billing unit "${reqUnit}". Must be strip, tablet, or unit.`);
  err.statusCode = 400;
  throw err;
}

/**
 * Splits total line paise across multiple FEFO batch chunks so the sum matches exact integer paise.
 */
export function splitPaiseAcrossChunks(totalPaise, chunkQuantities) {
  const totalQty = chunkQuantities.reduce((s, q) => s + q, 0);
  if (totalQty <= 0) return chunkQuantities.map(() => 0);

  const out = [];
  let assigned = 0;
  for (let i = 0; i < chunkQuantities.length; i++) {
    if (i === chunkQuantities.length - 1) {
      out.push(totalPaise - assigned);
    } else {
      const share = Math.round((totalPaise * chunkQuantities[i]) / totalQty);
      out.push(share);
      assigned += share;
    }
  }
  return out;
}
