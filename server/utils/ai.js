// ---------------------------------------------------------------------------
// MedStock AI engine - transparent, explainable forecasting (no black box).
//
// 1. Demand forecasting  : Holt's damped-trend exponential smoothing on WEEKLY sales.
//                          (level + trend, the classic method for short retail series)
// 2. Safety stock        : z * sigma * sqrt(lead time)   (z = 1.28 -> ~90% service level)
// 3. Reorder suggestion  : order-up-to level = demand over (lead time + horizon) + safety stock
//                          minus (stock on hand + stock already on order)
// 4. Stock-out risk      : days of stock left vs supplier lead time
// 5. Expiry risk         : simulate FEFO selling at the forecast rate and see how many units
//                          of each batch will still be unsold on the expiry date
// 6. Slow movers         : very low sales relative to the stock that is held
//
// If a medicine has < 28 days of history or < 8 selling days, the engine does NOT pretend:
// it switches to a rule-based fallback and says so in the explanation.
// ---------------------------------------------------------------------------
import Sale from '../models/Sale.js';
import Medicine from '../models/Medicine.js';
import Batch from '../models/Batch.js';
import PurchaseOrder from '../models/PurchaseOrder.js';
import { DAY, TZ, dayKey, round2 } from './helpers.js';
import { getSettings, getStockSummaryMap, emptySummary } from './inventory.js';

const HISTORY_DAYS = 120;
const MIN_DATA_DAYS = 28;
const MIN_SALE_DAYS = 8;
const Z = 1.28;
const ALPHA = 0.5; // level smoothing
const BETA = 0.2; // trend smoothing
const PHI = 0.85; // trend damping (stops the trend from running away)

const sum = (a) => a.reduce((x, y) => x + y, 0);
const mean = (a) => (a.length ? sum(a) / a.length : 0);
const std = (a) => {
  if (a.length < 2) return 0;
  const m = mean(a);
  return Math.sqrt(sum(a.map((x) => (x - m) ** 2)) / (a.length - 1));
};

// ---- data loading ---------------------------------------------------------
async function loadDailySeries() {
  const since = new Date(Date.now() - HISTORY_DAYS * DAY);
  const rows = await Sale.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $unwind: '$items' },
    { $group: { _id: { m: '$items.medicine', d: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt', timezone: TZ } } }, qty: { $sum: '$items.quantity' } } },
  ]);
  const keys = Array.from({ length: HISTORY_DAYS }, (_, i) => dayKey(Date.now() - (HISTORY_DAYS - 1 - i) * DAY));
  const byMed = new Map();
  for (const r of rows) {
    const id = String(r._id.m);
    if (!byMed.has(id)) byMed.set(id, new Map());
    byMed.get(id).set(r._id.d, r.qty);
  }
  return { keys, seriesOf: (id) => keys.map((k) => byMed.get(String(id))?.get(k) || 0) };
}

// ---- Holt damped trend ----------------------------------------------------
function holt(y) {
  const n = y.length;
  const k = Math.min(3, n - 1);
  let level = y[0];
  let trend = k > 0 ? (y[k] - y[0]) / k : 0;
  const errors = [];
  for (let t = 1; t < n; t++) {
    const pred = level + PHI * trend;
    errors.push(y[t] - pred);
    const prev = level;
    level = ALPHA * y[t] + (1 - ALPHA) * (level + PHI * trend);
    trend = BETA * (level - prev) + (1 - BETA) * PHI * trend;
  }
  const forecastWeek = (h) => {
    let damp = 0;
    for (let i = 1; i <= h; i++) damp += PHI ** i;
    return Math.max(0, level + trend * damp);
  };
  return { forecastWeek, errors };
}

function weeklyTotals(series, weeks) {
  const out = [];
  for (let i = 0; i < weeks; i++) {
    const start = series.length - (weeks - i) * 7;
    out.push(sum(series.slice(start, start + 7)));
  }
  return out;
}

// ---- forecast for ONE medicine ----------------------------------------------
export function buildForecast(med, series, keys, settings) {
  const H = settings.forecastHorizonDays;
  const observedDays = Math.min(HISTORY_DAYS, Math.max(1, Math.ceil((Date.now() - new Date(med.createdAt)) / DAY)));
  const window = series.slice(series.length - observedDays);
  const total = sum(window);
  const saleDays = window.filter((v) => v > 0).length;
  const lastIdx = (() => { for (let i = series.length - 1; i >= 0; i--) if (series[i] > 0) return i; return -1; })();
  const daysSinceLastSale = lastIdx === -1 ? null : series.length - 1 - lastIdx;
  const recent28 = sum(series.slice(-28)) / 28;
  const base = { medicineId: med._id, name: med.name, observedDays, totalSold: total, saleDays, daysSinceLastSale, avgDaily28: round2(recent28), horizonDays: H };

  const enough = observedDays >= MIN_DATA_DAYS && saleDays >= MIN_SALE_DAYS;
  if (!enough) {
    // ---- transparent rule-based fallback ----
    const rate = total > 0 ? total / Math.max(observedDays, 7) : 0;
    const why = total > 0
      ? `Only ${observedDays} day(s) of history and ${saleDays} selling day(s) - not enough for statistical forecasting (needs ${MIN_DATA_DAYS} days and ${MIN_SALE_DAYS} selling days). Using the simple average of ${round2(rate)} units/day.`
      : `No sales recorded yet, so no forecast is possible. Falling back to the reorder-level rule: reorder when stock reaches ${med.reorderLevel}.`;
    return { ...base, method: 'rule', confidence: 'Low', trend: 'unknown', forecastDaily: round2(rate), forecastTotal: Math.round(rate * H), sigmaDaily: rate * 0.3, explanation: why, chart: null };
  }

  const weeks = Math.floor(observedDays / 7);
  const w = weeklyTotals(series, weeks);
  const { forecastWeek, errors } = holt(w);
  const sigmaWeekly = std(errors);
  const mae = mean(errors.map(Math.abs));
  const avgWeekly = mean(w) || 1;

  let forecastTotal = 0;
  for (let d = 1; d <= H; d++) forecastTotal += forecastWeek(Math.ceil(d / 7)) / 7;
  const forecastDaily = forecastTotal / H;

  const errPct = mae / avgWeekly;
  const confidence = errPct < 0.25 ? 'High' : errPct < 0.5 ? 'Medium' : 'Low';

  let trend = 'stable';
  let change = 0;
  if (weeks >= 8) {
    const last4 = sum(w.slice(-4));
    const prev4 = sum(w.slice(-8, -4));
    change = prev4 > 0 ? ((last4 - prev4) / prev4) * 100 : 0;
    trend = change > 10 ? 'rising' : change < -10 ? 'falling' : 'stable';
  }

  const explanation =
    `Based on ${weeks} weeks of sales (${total} units sold). Demand is ${trend}` +
    (weeks >= 8 ? ` (${change >= 0 ? '+' : ''}${Math.round(change)}% vs the previous 4 weeks)` : '') +
    `. Holt exponential smoothing predicts about ${Math.round(forecastTotal)} units over the next ${H} days (~${round2(forecastDaily)}/day). ` +
    `Confidence is ${confidence}: the model's typical weekly error is ${round2(mae)} units (${Math.round(errPct * 100)}% of average weekly demand).`;

  // chart data: weekly history + 4 forecast weeks with an uncertainty band
  const labels = [];
  for (let i = 0; i < weeks; i++) labels.push(keys[series.length - (weeks - i) * 7]);
  const chart = labels.map((label, i) => ({ week: label, actual: w[i] }));
  const lastActual = chart[chart.length - 1];
  lastActual.forecast = lastActual.actual; // connect the lines
  for (let h = 1; h <= 4; h++) {
    const f = forecastWeek(h);
    const band = Z * sigmaWeekly * Math.sqrt(h);
    const date = dayKey(Date.now() + h * 7 * DAY - 6 * DAY);
    chart.push({ week: date, forecast: round2(f), low: round2(Math.max(0, f - band)), high: round2(f + band) });
  }

  return { ...base, method: 'holt', confidence, trend, changePct: Math.round(change), forecastDaily: round2(forecastDaily), forecastTotal: Math.round(forecastTotal), sigmaDaily: sigmaWeekly / Math.sqrt(7), maeWeekly: round2(mae), explanation, chart };
}

// ---- everything together -----------------------------------------------------
export async function computeInsights(onlyMedicineId = null) {
  const settings = await getSettings();
  const filter = { isActive: true };
  if (onlyMedicineId) filter._id = onlyMedicineId;
  const [medicines, summary, daily, onOrderRows, lastBatches] = await Promise.all([
    Medicine.find(filter).populate('category', 'name').lean(),
    getStockSummaryMap(settings),
    loadDailySeries(),
    PurchaseOrder.aggregate([{ $match: { status: { $in: ['ordered', 'receiving'] } } }, { $unwind: '$items' }, { $group: { _id: '$items.medicine', qty: { $sum: { $subtract: ['$items.quantity', '$items.receivedQuantity'] } } } }]),
    Batch.aggregate([{ $sort: { receivedDate: -1 } }, { $group: { _id: '$medicine', supplier: { $first: '$supplier' }, purchasePrice: { $first: '$purchasePrice' } } }, { $lookup: { from: 'suppliers', localField: 'supplier', foreignField: '_id', as: 's' } }]),
  ]);
  const onOrder = new Map(onOrderRows.map((r) => [String(r._id), r.qty]));
  const lastInfo = new Map(lastBatches.map((r) => [String(r._id), { price: r.purchasePrice, lead: r.s?.[0]?.leadTimeDays, supplier: r.s?.[0]?.name }]));

  const batches = await Batch.find({ quantity: { $gt: 0 }, expiryDate: { $gt: new Date() }, ...(onlyMedicineId ? { medicine: onlyMedicineId } : {}) }).sort({ expiryDate: 1 }).lean();
  const batchesByMed = new Map();
  for (const b of batches) {
    const k = String(b.medicine);
    if (!batchesByMed.has(k)) batchesByMed.set(k, []);
    batchesByMed.get(k).push(b);
  }

  const out = { forecasts: [], reorder: [], stockout: [], expiry: [], slowMoving: [] };

  for (const med of medicines) {
    const id = String(med._id);
    const series = daily.seriesOf(id);
    const s = summary.get(id) || emptySummary;
    const stock = s.sellable;
    const info = lastInfo.get(id) || {};
    const leadTime = info.lead ?? settings.defaultLeadTimeDays;
    const pending = onOrder.get(id) || 0;
    const f = buildForecast(med, series, daily.keys, settings);
    const rate = f.forecastDaily;
    const daysOfStock = rate > 0 ? stock / rate : null;

    out.forecasts.push({ ...f, category: med.category?.name, unit: med.unit, currentStock: stock, onOrder: pending, daysOfStock: daysOfStock === null ? null : Math.round(daysOfStock), chart: onlyMedicineId ? f.chart : undefined });

    // ---- reorder suggestion ----
    const safety = Z * f.sigmaDaily * Math.sqrt(Math.max(leadTime, 1)); // safety stock
    const bufferDays = settings.safetyStockDays; // review buffer on top of the supplier lead time
    const reorderPoint = Math.max(rate * (leadTime + bufferDays), rate * leadTime + safety, med.reorderLevel);
    const position = stock + pending;
    let target = rate * (leadTime + settings.forecastHorizonDays) + safety;
    if (rate === 0) target = med.reorderLevel * 2; // rule-based: bring stock back to 2x the reorder level
    const qty = Math.ceil(Math.max(target - position, 0));
    if (position <= reorderPoint && qty > 0) {
      const priority = stock === 0 || (daysOfStock !== null && daysOfStock < leadTime) ? 'critical' : daysOfStock !== null && daysOfStock < leadTime + bufferDays ? 'high' : 'medium';
      const unitCost = info.price || round2(med.mrp * 0.75);
      out.reorder.push({
        medicineId: med._id, name: med.name, category: med.category?.name, unit: med.unit, currentStock: stock, onOrder: pending, reorderLevel: med.reorderLevel,
        suggestedQty: qty, unitCost, estimatedCost: round2(qty * unitCost), leadTimeDays: leadTime, supplier: info.supplier || null, priority, method: f.method, confidence: f.confidence,
        explanation: rate > 0
          ? `Selling ~${rate}/day, so your ${stock} units${pending ? ` (+${pending} on order)` : ''} cover about ${Math.floor(position / rate)} days. The supplier needs ${leadTime} days plus a ${bufferDays}-day buffer, so it is time to reorder. Order ${qty} units to cover the next ${settings.forecastHorizonDays} days after delivery (includes ${Math.round(safety)} safety units).`
          : f.method === 'rule'
            ? `Not enough sales history for a forecast. Stock (${stock}) is at or below the reorder level (${med.reorderLevel}), so the rule tops it up to ${med.reorderLevel * 2}.`
            : `Recent sales have dropped to almost zero, but stock (${stock}) is at or below the reorder level (${med.reorderLevel}). The rule tops it up to ${med.reorderLevel * 2}; review whether you still want to stock this item.`,
      });
    }

    // ---- stock-out risk ----
    if (rate > 0 || stock === 0) {
      const days = daysOfStock === null ? 0 : daysOfStock;
      const level = stock === 0 && rate > 0 ? 'high' : days <= leadTime ? 'high' : days <= leadTime + 14 ? 'medium' : 'low';
      if (level !== 'low' && (rate > 0)) {
        out.stockout.push({
          medicineId: med._id, name: med.name, unit: med.unit, currentStock: stock, dailyDemand: rate, daysOfStock: Math.floor(days), leadTimeDays: leadTime, risk: level,
          stockoutDate: stock === 0 ? null : dayKey(Date.now() + days * DAY), onOrder: pending,
          explanation: stock === 0 ? `Already out of stock while demand is ~${rate}/day.` : `At ~${rate}/day the ${stock} units last about ${Math.floor(days)} days; supplier lead time is ${leadTime} days${pending ? ` (${pending} units already on order)` : ''}.`,
        });
      }
    }

    // ---- expiry risk (FEFO simulation & calendar near-expiry) ----
    let ahead = 0;
    for (const b of batchesByMed.get(id) || []) {
      const daysLeft = Math.ceil((new Date(b.expiryDate) - Date.now()) / DAY);
      // Only skip distant batches when there is no sales history (avoid false alarms on batches expiring years ahead)
      if (rate === 0 && daysLeft > settings.nearExpiryDays) continue;

      const sellableBefore = Math.max(0, rate * Math.max(daysLeft, 0) - ahead);
      const unsold = Math.max(0, Math.min(b.quantity, b.quantity - sellableBefore));
      ahead += b.quantity;
      if (unsold <= 0) continue;
      const pct = unsold / b.quantity;
      const level = (daysLeft <= settings.criticalExpiryDays || pct >= 0.5) ? 'high' : (daysLeft <= settings.nearExpiryDays || pct >= 0.2) ? 'medium' : 'low';
      if (level === 'low' && daysLeft > 60) continue;

      const action = daysLeft <= 7
        ? 'URGENT: Expedite immediate dispensing (FEFO) or return to supplier today to prevent complete loss'
        : pct >= 0.5
        ? 'Ask the supplier for a return / offer a discount now'
        : 'Sell this batch first (FEFO) and avoid reordering until it clears';

      const explanation = rate > 0
        ? `At ~${rate}/day${ahead - b.quantity > 0 ? `, and ${ahead - b.quantity} units of earlier-expiring batches selling first,` : ''} about ${Math.round(sellableBefore)} units can be sold before ${new Date(b.expiryDate).toISOString().slice(0, 10)}. Roughly ${Math.ceil(unsold)} of ${b.quantity} may expire unsold.`
        : daysLeft <= 1
        ? `CRITICAL: Batch expires tomorrow (${new Date(b.expiryDate).toISOString().slice(0, 10)}) with ${b.quantity} units remaining in stock.`
        : `Batch expires in ${daysLeft} days (${new Date(b.expiryDate).toISOString().slice(0, 10)}) with ${b.quantity} units remaining and no recent sales velocity.`;

      out.expiry.push({
        medicineId: med._id, name: med.name, unit: med.unit, batchNumber: b.batchNumber, expiryDate: b.expiryDate, daysLeft, quantity: b.quantity,
        expectedUnsold: Math.ceil(unsold), riskPct: Math.round(pct * 100), valueAtRisk: round2(Math.ceil(unsold) * b.purchasePrice), risk: level,
        action,
        explanation,
      });
    }

    // ---- slow-moving ----
    if (stock > 0) {
      const sold60 = sum(series.slice(-60));
      const rate60 = sold60 / 60;
      const cover = rate60 > 0 ? stock / rate60 : null;
      const observed = f.observedDays;
      if (observed >= 30 && (sold60 === 0 || cover > 120)) {
        out.slowMoving.push({
          medicineId: med._id, name: med.name, category: med.category?.name, unit: med.unit, stock, sold60, daysSinceLastSale: f.daysSinceLastSale, coverDays: cover === null ? null : Math.round(cover),
          stockValue: round2(stock * (info.price || med.mrp * 0.75)),
          explanation: sold60 === 0 ? `No sales in the last 60 days while ${stock} units sit on the shelf.` : `Only ${sold60} units sold in 60 days; current stock would last about ${Math.round(cover)} days.`,
          action: 'Do not reorder. Consider discounting, returning to supplier or bundling with fast movers.',
        });
      }
    }
  }

  const prio = { critical: 0, high: 1, medium: 2 };
  out.reorder.sort((a, b) => prio[a.priority] - prio[b.priority] || a.currentStock - b.currentStock);
  out.stockout.sort((a, b) => a.daysOfStock - b.daysOfStock);
  out.expiry.sort((a, b) => b.valueAtRisk - a.valueAtRisk);
  out.slowMoving.sort((a, b) => b.stockValue - a.stockValue);
  out.meta = {
    generatedAt: new Date(),
    historyDays: HISTORY_DAYS,
    medicinesAnalysed: medicines.length,
    statistical: out.forecasts.filter((f) => f.method === 'holt').length,
    ruleBased: out.forecasts.filter((f) => f.method === 'rule').length,
    minDataDays: MIN_DATA_DAYS,
    minSaleDays: MIN_SALE_DAYS,
    horizonDays: settings.forecastHorizonDays,
  };
  return out;
}
