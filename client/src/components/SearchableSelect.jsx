import { useState, useRef, useEffect, useMemo } from 'react';
import { Search, ChevronDown, X, Check } from 'lucide-react';

/**
 * Standard Searchable Dropdown for MedStock AI.
 * Supports strings or objects { value, label, subtext }.
 * Displays real-time matching with best matches on top and "No results found".
 */
export default function SearchableSelect({
  label,
  options = [],
  value = '',
  onChange,
  placeholder = 'Select an option...',
  searchPlaceholder = 'Type to search...',
  error = '',
  hint = '',
  disabled = false,
  required = false,
  allowClear = false,
  className = '',
  id,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const containerRef = useRef(null);
  const searchInputRef = useRef(null);
  const listRef = useRef(null);

  // Normalize options to { value: string, label: string, subtext?: string }
  const normalizedOptions = useMemo(() => {
    return options.map((opt) => {
      if (typeof opt === 'string' || typeof opt === 'number') {
        return { value: String(opt), label: String(opt) };
      }
      if (opt && typeof opt === 'object') {
        return {
          value: String(opt.value !== undefined ? opt.value : opt._id || ''),
          label: String(opt.label || opt.name || opt.title || opt.value || ''),
          subtext: opt.subtext || opt.description || '',
        };
      }
      return { value: '', label: '' };
    });
  }, [options]);

  // Current selected option label
  const selectedOption = useMemo(() => {
    return normalizedOptions.find((opt) => String(opt.value) === String(value));
  }, [normalizedOptions, value]);

  // Dynamic search filtering with best matches ranked at the top:
  // 1. Exact match (score = 3)
  // 2. Starts with query (score = 2)
  // 3. Contains query (score = 1)
  const filteredOptions = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return normalizedOptions;

    const scored = [];
    for (const opt of normalizedOptions) {
      const lbl = opt.label.toLowerCase();
      const val = opt.value.toLowerCase();
      const sub = (opt.subtext || '').toLowerCase();

      if (lbl === q || val === q) {
        scored.push({ opt, score: 3 });
      } else if (lbl.startsWith(q) || val.startsWith(q)) {
        scored.push({ opt, score: 2 });
      } else if (lbl.includes(q) || val.includes(q) || sub.includes(q)) {
        scored.push({ opt, score: 1 });
      }
    }

    // Sort descending by score, maintaining order within score
    return scored.sort((a, b) => b.score - a.score).map((s) => s.opt);
  }, [normalizedOptions, search]);

  // Close dropdown on outside click
  useEffect(() => {
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    }
    if (isOpen) {
      document.addEventListener('mousedown', handleOutsideClick);
      document.addEventListener('touchstart', handleOutsideClick);
    }
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
    };
  }, [isOpen]);

  // Auto-focus search input and reset highlight when menu opens
  useEffect(() => {
    if (isOpen) {
      setSearch('');
      setHighlightedIndex(0);
      setTimeout(() => {
        searchInputRef.current?.focus();
      }, 50);
    } else {
      setSearch('');
      setHighlightedIndex(-1);
    }
  }, [isOpen]);

  // Scroll highlighted item into view
  useEffect(() => {
    if (isOpen && highlightedIndex >= 0 && listRef.current) {
      const item = listRef.current.children[highlightedIndex];
      if (item) {
        item.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleSelect = (val) => {
    onChange?.(val);
    setIsOpen(false);
  };

  const handleClear = (e) => {
    e.stopPropagation();
    onChange?.('');
    setIsOpen(false);
  };

  // Keyboard navigation
  const handleKeyDown = (e) => {
    if (disabled) return;

    if (!isOpen) {
      if (['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
        e.preventDefault();
        setIsOpen(true);
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setIsOpen(false);
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < filteredOptions.length - 1 ? prev + 1 : 0));
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredOptions.length - 1));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIndex >= 0 && highlightedIndex < filteredOptions.length) {
        handleSelect(filteredOptions[highlightedIndex].value);
      }
    }
  };

  return (
    <div className={`relative ${className}`} ref={containerRef}>
      {label && (
        <label className="label" htmlFor={id}>
          {label} {required && <span className="text-red-500 font-bold">*</span>}
        </label>
      )}

      {/* Trigger Button */}
      <div
        id={id}
        tabIndex={disabled ? -1 : 0}
        role="combobox"
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        aria-disabled={disabled}
        onClick={() => !disabled && setIsOpen((prev) => !prev)}
        onKeyDown={handleKeyDown}
        className={`input flex items-center justify-between cursor-pointer select-none transition ${
          disabled ? 'bg-ink-100/60 cursor-not-allowed text-ink-400' : 'bg-white hover:border-brand-300'
        } ${error ? 'input-error' : ''} ${isOpen ? 'ring-2 ring-brand-100 border-brand-400' : ''}`}
      >
        <span className={`truncate text-sm ${!selectedOption ? 'text-ink-400' : 'text-ink-900 font-medium'}`}>
          {selectedOption ? selectedOption.label : placeholder}
        </span>

        <div className="flex items-center gap-1 shrink-0 ml-2">
          {allowClear && selectedOption && !disabled && (
            <button
              type="button"
              onClick={handleClear}
              className="p-0.5 text-ink-400 hover:text-ink-600 rounded"
              title="Clear selection"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronDown
            className={`h-4 w-4 text-ink-400 transition-transform duration-200 ${isOpen ? 'rotate-180 text-brand-600' : ''}`}
          />
        </div>
      </div>

      {/* Dropdown Menu */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 mt-1 rounded-xl bg-white border border-ink-200/90 shadow-dropdown overflow-hidden anim-pop">
          {/* Search Input Box */}
          <div className="p-2 border-b border-ink-100 bg-ink-50/60">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-400" />
              <input
                ref={searchInputRef}
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                placeholder={searchPlaceholder}
                className="w-full rounded-lg border border-ink-200 bg-white py-1.5 pl-8 pr-7 text-xs sm:text-[13px] text-ink-900 placeholder:text-ink-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-100"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 text-ink-400 hover:text-ink-700"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Options List */}
          <div
            ref={listRef}
            role="listbox"
            className="max-h-56 overflow-y-auto p-1 text-sm space-y-0.5"
          >
            {filteredOptions.length === 0 ? (
              <div className="px-3 py-6 text-center">
                <p className="text-xs sm:text-sm font-semibold text-ink-600">No results found</p>
                <p className="mt-0.5 text-xs text-ink-400">Try typing a different search term</p>
              </div>
            ) : (
              filteredOptions.map((opt, idx) => {
                const isSelected = String(opt.value) === String(value);
                const isHighlighted = idx === highlightedIndex;

                return (
                  <div
                    key={opt.value || idx}
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => handleSelect(opt.value)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`flex items-center justify-between px-3 py-2 cursor-pointer rounded-lg transition-colors text-xs sm:text-sm ${
                      isSelected
                        ? 'bg-brand-50 text-brand-900 font-semibold'
                        : isHighlighted
                        ? 'bg-ink-100/70 text-ink-900'
                        : 'text-ink-700 hover:bg-ink-50'
                    }`}
                  >
                    <div className="truncate mr-2">
                      <div className="truncate">{opt.label}</div>
                      {opt.subtext && <div className="text-[11px] text-ink-400 truncate">{opt.subtext}</div>}
                    </div>
                    {isSelected && <Check className="h-4 w-4 shrink-0 text-brand-600" />}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Error or Hint message */}
      {hint && !error && <p className="mt-1 text-xs text-ink-500">{hint}</p>}
      {error && <p className="mt-1 text-xs font-medium text-red-600">{error}</p>}
    </div>
  );
}
