import { asyncHandler, ok, AppError } from '../utils/helpers.js';
import { computeInsights } from '../utils/ai.js';
import { getOrGenerateInsight, getDeterministicFallback } from '../services/geminiService.js';

// GET /api/ai/overview -> all insights for every medicine + intelligent executive briefing
export const overview = asyncHandler(async (req, res) => {
  const result = await computeInsights();

  try {
    const executiveSummary = await getOrGenerateInsight({
      insightType: 'overview',
      data: {
        stockoutCount: result.stockout.length,
        expiryCount: result.expiry.length,
        totalValueAtRisk: result.expiry.reduce((s, e) => s + e.valueAtRisk, 0),
        reorderCount: result.reorder.length,
        criticalReorders: result.reorder.filter((r) => r.priority === 'critical').length,
      },
      hospitalId: req.user?.hospital,
      userId: req.user?._id,
    });
    result.executiveSummary = executiveSummary;
  } catch {
    result.executiveSummary = getDeterministicFallback('overview', {
      stockoutCount: result.stockout.length,
      expiryCount: result.expiry.length,
      totalValueAtRisk: result.expiry.reduce((s, e) => s + e.valueAtRisk, 0),
    });
  }

  ok(res, result);
});

// GET /api/ai/forecast/:medicineId -> detailed forecast (with chart data) for one medicine
export const forecastOne = asyncHandler(async (req, res) => {
  const r = await computeInsights(req.params.medicineId);
  if (!r.forecasts.length) throw new AppError('Medicine not found or inactive', 404);
  const forecast = r.forecasts[0];
  const reorder = r.reorder[0] || null;
  const expiry = r.expiry;
  const stockout = r.stockout[0] || null;

  try {
    const aiExplanation = await getOrGenerateInsight({
      insightType: 'forecast',
      data: {
        name: forecast.name,
        dosageForm: forecast.dosageForm,
        strength: forecast.strength,
        ratePerDay: forecast.forecastDaily,
        dailyDemand: forecast.forecastDaily,
        currentStock: forecast.currentStock,
        daysOfStock: forecast.daysOfStock,
        method: forecast.method,
        trend: forecast.trend,
      },
      hospitalId: req.user?.hospital,
      userId: req.user?._id,
      medicineId: req.params.medicineId,
    });
    forecast.aiExplanation = aiExplanation;
  } catch {
    forecast.aiExplanation = getDeterministicFallback('forecast', {
      name: forecast.name,
      ratePerDay: forecast.forecastDaily,
      currentStock: forecast.currentStock,
      daysOfStock: forecast.daysOfStock,
      method: forecast.method,
      trend: forecast.trend,
    });
  }

  ok(res, { forecast, reorder, expiry, stockout });
});
