/**
 * AI Configuration & Safe Environment Validation
 * Validates Gemini configuration without exposing credentials or throwing fatal errors on missing keys.
 */

export const getAiConfig = () => {
  const rawKey = (process.env.GEMINI_API_KEY || '').trim();
  const isPlaceholder = !rawKey || rawKey === 'your_gemini_api_key_here' || rawKey.includes('<') || rawKey.length < 10;
  const isConfigured = !isPlaceholder;

  const model = (process.env.GEMINI_MODEL || 'gemini-3.5-flash').trim();
  const rpmLimit = Math.max(1, parseInt(process.env.GEMINI_RPM_LIMIT, 10) || 5);
  const timeoutMs = Math.max(1000, parseInt(process.env.GEMINI_TIMEOUT_MS, 10) || 12000);
  const cacheTtlMinutes = Math.max(1, parseInt(process.env.GEMINI_CACHE_TTL_MINUTES, 10) || 360);

  return {
    apiKey: isConfigured ? rawKey : null,
    isConfigured,
    model,
    rpmLimit,
    timeoutMs,
    cacheTtlMinutes,
    provider: 'Google Gemini'
  };
};

/**
 * Returns a sanitized status representation safe to expose in logs or admin health checks.
 */
export const getAiStatus = () => {
  const config = getAiConfig();
  return {
    provider: config.provider,
    model: config.model,
    isConfigured: config.isConfigured,
    rpmLimit: config.rpmLimit,
    timeoutMs: config.timeoutMs,
    cacheTtlMinutes: config.cacheTtlMinutes,
    status: config.isConfigured ? 'READY' : 'UNCONFIGURED_DETERMINISTIC_FALLBACK'
  };
};
