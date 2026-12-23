import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

/**
 * Polished animated dropdown matching TimeTrackerApp-V0.2 RedesignSelect.jsx:
 * - Uniform 40px trigger height
 * - Inset focus ring (never clips inside overflow containers)
 * - Floating menu elevated cleanly above sibling cards/calendars (z-index: 250)
 */
export default function RedesignSelect({
  options = [],
  value,
  onChange,
  id,
  name,
  disabled = false,
  placeholder = 'Select an option',
  dropUp = false,
  className = '',
  ariaLabel,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  const selectedOption = options.find((opt) => String(opt.value) === String(value)) || null;

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleOutsideClick = (event) => {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    const handleKey = (event) => {
      if (event.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('touchstart', handleOutsideClick, { passive: true });
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('touchstart', handleOutsideClick);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isOpen]);

  const handleToggle = () => {
    if (!disabled) setIsOpen((prev) => !prev);
  };

  const handleSelect = (optionValue) => {
    onChange?.({ target: { name, value: optionValue } });
    setIsOpen(false);
  };

  return (
    <div
      ref={containerRef}
      id={id}
      className={['tt-dd', isOpen ? 'open' : '', disabled ? 'disabled' : '', dropUp ? 'drop-up' : '', className]
        .filter(Boolean)
        .join(' ')}
    >
      <button
        type="button"
        className="tt-dd-btn"
        onClick={handleToggle}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label={ariaLabel}
      >
        <span className="truncate">{selectedOption ? selectedOption.label : placeholder}</span>
        <span className="tt-dd-chev shrink-0">
          <ChevronDown size={15} className={isOpen ? 'rotated' : ''} aria-hidden="true" />
        </span>
      </button>

      <div className="tt-dd-menu" role="listbox">
        {options.map((option) => {
          const isSelected = String(option.value) === String(value) && !option.disabled;
          if (option.disabled) {
            return (
              <div key={String(option.value)} className="tt-dd-group" role="presentation">
                {option.label}
              </div>
            );
          }
          return (
            <button
              key={String(option.value)}
              type="button"
              role="option"
              aria-selected={isSelected}
              className={`tt-dd-item ${isSelected ? 'sel' : ''}`}
              onClick={() => handleSelect(option.value)}
            >
              <span className="truncate">{option.label}</span>
              {isSelected && <Check size={14} className="shrink-0" aria-hidden="true" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
