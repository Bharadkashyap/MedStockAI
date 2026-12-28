import { useMemo } from 'react';
import { INDIAN_STATES, getCitiesForState } from '../data/indianStatesCities';
import SearchableSelect from './SearchableSelect';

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

  // Ensure an existing city from the database is preserved in options if not in the list
  const cityOptions = useMemo(() => {
    if (!city || cities.includes(city)) return cities;
    return [city, ...cities];
  }, [cities, city]);

  const handleStateChange = (nextState) => {
    if (onChange) {
      onChange({ state: nextState, city: '' });
    } else {
      onStateChange?.(nextState);
      onCityChange?.('');
    }
  };

  const handleCityChange = (nextCity) => {
    if (onChange) {
      onChange({ state, city: nextCity });
    } else {
      onCityChange?.(nextCity);
    }
  };

  return (
    <div className={`grid grid-cols-1 gap-4 sm:grid-cols-2 ${className}`}>
      {/* Searchable State Dropdown */}
      <SearchableSelect
        label="State / UT"
        value={state || ''}
        options={INDIAN_STATES}
        onChange={handleStateChange}
        placeholder="Select State / UT..."
        searchPlaceholder="Type to search state..."
        error={stateError}
        disabled={disabled}
        required={required}
      />

      {/* Searchable City Dropdown (Dependent) */}
      <SearchableSelect
        label="City"
        value={city || ''}
        options={cityOptions}
        onChange={handleCityChange}
        placeholder={!state ? 'Select State first...' : 'Select City...'}
        searchPlaceholder="Type to search city..."
        error={cityError}
        disabled={disabled || !state}
        required={required}
      />
    </div>
  );
}
