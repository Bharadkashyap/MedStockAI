export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export function validateBillingQty(raw) {
  if (raw === '' || raw === null || raw === undefined || typeof raw === 'boolean') {
    return { valid: false, qty: 0, error: 'Quantity is required' };
  }
  const n = Number(raw);
  if (!Number.isFinite(n)) {
    return { valid: false, qty: 0, error: 'Enter a valid number' };
  }
  if (!Number.isInteger(n)) {
    return { valid: false, qty: 0, error: 'Quantity must be a whole number' };
  }
  if (n <= 0) {
    return { valid: false, qty: 0, error: 'Quantity must be at least 1' };
  }
  return { valid: true, qty: n, error: '' };
}

export function getMedUnitPricing(med) {
  const allowLoose = Boolean(med?.allowLooseSale && Number(med?.unitsPerStrip) >= 1);
  const baseUnit = (med?.baseUnit || 'Tablet').toLowerCase();
  const unitsPerStrip = allowLoose ? Math.max(1, Math.floor(Number(med.unitsPerStrip) || 1)) : 1;

  const rawStrip = med?.stripSellingPrice ?? med?.mrp;
  const stripPrice =
    rawStrip !== undefined && rawStrip !== null && rawStrip !== '' && Number.isFinite(Number(rawStrip))
      ? round2(Number(rawStrip))
      : 0;

  const hasExplicitTabletPrice =
    med?.tabletSellingPrice !== undefined &&
    med?.tabletSellingPrice !== null &&
    med?.tabletSellingPrice !== '' &&
    Number.isFinite(Number(med.tabletSellingPrice));

  const tabletPrice = hasExplicitTabletPrice
    ? round2(Number(med.tabletSellingPrice))
    : allowLoose
    ? round2(stripPrice / unitsPerStrip)
    : stripPrice;

  return { allowLoose, baseUnit, unitsPerStrip, stripPrice, tabletPrice };
}

export function getPoolAvail(batches = [], pinnedBatchId = '') {
  const pool = pinnedBatchId ? batches.filter((b) => String(b._id) === String(pinnedBatchId)) : batches;
  return pool.reduce(
    (sum, b) => sum + (b.availableQuantity ?? Math.max(0, (Number(b.quantity) || 0) - (Number(b.reservedQuantity) || 0))),
    0
  );
}

// Mirrors the server's sequential FEFO allocation across cart lines sharing a medicine/batch pool
export function allocatePoolLines(cartItems = []) {
  const poolState = new Map();
  for (const item of cartItems) {
    const qCheck = validateBillingQty(item.qty);
    const safeQty = qCheck.valid ? qCheck.qty : 0;
    const poolKey = `${item.med._id}|${item.batchId || ''}`;
    if (!poolState.has(poolKey)) {
      const filteredBatches = item.batchId
        ? (item.batches || []).filter((b) => String(b._id) === String(item.batchId))
        : item.batches || [];
      poolState.set(poolKey, {
        batches: filteredBatches,
        remaining: filteredBatches.map(
          (b) => b.availableQuantity ?? Math.max(0, (Number(b.quantity) || 0) - (Number(b.reservedQuantity) || 0))
        ),
        poolAvail: getPoolAvail(item.batches || [], item.batchId),
        totalRequestedBase: 0,
      });
    }
    const pkg = getMedUnitPricing(item.med);
    const baseNeeded = item.billingUnit === 'strip' && pkg.allowLoose ? safeQty * pkg.unitsPerStrip : safeQty;
    poolState.get(poolKey).totalRequestedBase += baseNeeded;
  }

  return cartItems.map((item) => {
    const qCheck = validateBillingQty(item.qty);
    const safeQty = qCheck.valid ? qCheck.qty : 0;
    const pkg = getMedUnitPricing(item.med);
    const isStrip = item.billingUnit === 'strip';
    const isTablet = item.billingUnit === 'tablet' && pkg.allowLoose;
    const baseNeeded = isStrip && pkg.allowLoose ? safeQty * pkg.unitsPerStrip : safeQty;
    const poolKey = `${item.med._id}|${item.batchId || ''}`;
    const pool = poolState.get(poolKey);

    let rem = baseNeeded;
    const lines = [];
    for (let i = 0; i < pool.batches.length && rem > 0; i++) {
      const avail = pool.remaining[i];
      if (avail <= 0) continue;
      const take = Math.min(avail, rem);
      pool.remaining[i] -= take;
      rem -= take;
      lines.push({ batch: pool.batches[i], qty: take });
    }

    const unitPrice = !pkg.allowLoose
      ? round2(lines[0]?.batch?.mrp ?? item.batches?.[0]?.mrp ?? item.med.mrp)
      : isTablet
      ? pkg.tabletPrice
      : pkg.stripPrice;

    // Integer paise pricing prevents floating-point inaccuracies
    const totalPaise = qCheck.valid ? Math.round(unitPrice * 100) * safeQty : 0;
    const lineTotal = round2(totalPaise / 100);

    return {
      ...item,
      safeQty,
      invalidQty: !qCheck.valid,
      qtyError: qCheck.error,
      pkg,
      baseNeeded,
      unitPrice,
      lines,
      short: rem,
      poolAvail: pool.poolAvail,
      poolOverAllocated: pool.totalRequestedBase > pool.poolAvail,
      poolRequestedBase: pool.totalRequestedBase,
      total: lineTotal,
    };
  });
}

export function computeBillSummary(pricedLines = [], discountInput = 0) {
  const subtotalPaise = pricedLines.reduce((s, c) => s + Math.round(Number(c.total || 0) * 100), 0);
  const subtotal = round2(subtotalPaise / 100);
  const disc = Math.min(Math.max(round2(Number(discountInput) || 0), 0), subtotal);
  const total = round2((subtotalPaise - Math.round(disc * 100)) / 100);
  return { subtotalPaise, subtotal, discount: disc, total };
}

export function formatInvoiceLineDisplay(l = {}) {
  const isStrip = l.billingUnit === 'strip';
  const isTablet = l.billingUnit === 'tablet';
  const billed = l.billedQuantity ?? l.quantity;
  const rawUnit = l.unitLabel || (isStrip ? 'strip' : isTablet ? 'tablet' : 'unit');
  const splitSuffix = rawUnit.endsWith(' (strip split)') ? ' (strip split)' : '';
  const baseUnitWord = splitSuffix ? rawUnit.slice(0, -splitSuffix.length) : rawUnit;
  const capUnit = baseUnitWord.charAt(0).toUpperCase() + baseUnitWord.slice(1);
  const pluralUnit = billed === 1 ? `${capUnit}${splitSuffix}` : `${capUnit}s${splitSuffix}`;
  const displayQty =
    isStrip || isTablet
      ? `${billed} ${pluralUnit}${isStrip && l.unitsPerStrip > 1 ? ` (${l.quantity} tabs)` : ''}`
      : String(l.quantity ?? billed ?? '');
  const packLabel = (isStrip || isTablet) && l.unitsPerStrip > 1 ? `Pack: ${l.unitsPerStrip}/strip` : '';
  const rate = l.unitPrice ?? l.mrp ?? 0;
  return {
    displayQty,
    packLabel,
    rate,
    lineTotal: l.lineTotal ?? round2(Number(rate) * Number(billed || 0)),
    sellingUnit: capUnit,
  };
}
