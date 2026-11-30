import { useMemo } from 'react';
import { INDIAN_STATES, getCitiesForState } from '../data/indianStatesCities';

export default function StateCitySelect({
  state = '',
  city = '',
  onChange,
  onStateChange,
  onCityChange,
  stateError = '',
  cityError = '',
  disabled = false,
  required = false,
  className = '',
}) {
  const cities = useMemo(() => getCitiesForState(state), [state]);

  const handleStateSelect = (e) => {
    const nextState = e.target.value;
    if (onChange) {
      onChange({ state: nextState, city: '' });
    } else {
      onStateChange?.(nextState);
      onCityChange?.('');
    }
  };

  const handleCitySelect = (e) => {
    const nextCity = e.target.value;
    if (onChange) {
      onChange({ state, city: nextCity });
    } else {
      onCityChange?.(nextCity);
    }
  };

  return (
    <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${className}`}>
      {/* State Dropdown */}
      <div>
        <label className="mb-1 block text-sm font-semibold text-ink-800">
          State / UT {required && <span className="text-red-500">*</span>}
        </label>
        <select
          value={state || ''}
          onChange={handleStateSelect}
          disabled={disabled}
          className={`input w-full ${stateError ? 'border-red-500 focus:border-red-500' : ''}`}
        >
          <option value="">Select State / UT...</option>
          {INDIAN_STATES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        {stateError && <p className="mt-1 text-xs text-red-600 font-medium">{stateError}</p>}
      </div>

      {/* City Dropdown (Dependent) */}
      <div>
        <label className="mb-1 block text-sm font-semibold text-ink-800">
          City {required && <span className="text-red-500">*</span>}
        </label>
        <select
          value={city || ''}
          onChange={handleCitySelect}
          disabled={disabled || !state}
          className={`input w-full ${!state ? 'bg-ink-100/60 cursor-not-allowed text-ink-400' : ''} ${
            cityError ? 'border-red-500 focus:border-red-500' : ''
          }`}
        >
          <option value="">{!state ? 'Select State first...' : 'Select City...'}</option>
          {/* Ensure existing city from database is preserved if not in predefined list */}
          {city && !cities.includes(city) && (
            <option value={city}>{city}</option>
          )}
          {cities.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {cityError && <p className="mt-1 text-xs text-red-600 font-medium">{cityError}</p>}
      </div>
    </div>
  );
}
