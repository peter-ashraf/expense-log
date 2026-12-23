import React from 'react';
import { Check } from 'lucide-react';
import { EXISTING_STYLES, REDESIGN_STYLES, isRedesignStyle } from '../lib/styles';

function StyleCard({ style, active, isRedesignActive, onSelect }) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      data-style-option={style.id}
      onClick={() => onSelect(style.id)}
      className={`tt-style-card ${active ? 'active' : ''}`}
      style={
        !isRedesignActive
          ? {
              border: active ? '2px solid var(--accent)' : '1px solid var(--border-subtle)',
              background: active ? 'var(--accent-soft)' : 'var(--bg-card)',
              borderRadius: 14,
              padding: 10,
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              cursor: 'pointer',
              textAlign: 'left',
              color: 'var(--text-primary)',
            }
          : undefined
      }
    >
      <div className="flex items-center justify-between gap-1.5 w-full">
        <span className="tt-swatches">
          {style.swatches.map((color) => (
            <span
              key={color}
              className="tt-swatch"
              style={{
                width: 13,
                height: 13,
                borderRadius: '9999px',
                background: color,
                border: '1px solid rgba(128,128,128,0.3)',
                display: 'inline-block',
              }}
            />
          ))}
        </span>
        {active && (
          <Check
            size={13}
            strokeWidth={3}
            style={{ color: isRedesignActive ? 'var(--tt-accent)' : 'var(--accent)' }}
            aria-hidden="true"
          />
        )}
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, lineHeight: 1.2 }}>{style.name}</div>
      <div style={{ fontSize: 10.5, opacity: 0.72, lineHeight: 1.2 }}>{style.desc}</div>
    </button>
  );
}

export default function StylePicker({ value, onChange, compact = false }) {
  const isRedesignActive = isRedesignStyle(value);

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3.5'}>
      <div>
        <div
          className={compact ? 'text-[10px] font-bold uppercase tracking-wider mb-1.5 px-0.5' : 'set-label px-1 mb-1.5'}
          style={{ color: isRedesignActive ? 'var(--tt-text-3)' : 'var(--text-muted)' }}
        >
          New Redesign Styles
        </div>
        <div className="tt-style-grid" role="radiogroup" aria-label="Redesign theme styles">
          {REDESIGN_STYLES.map((style) => (
            <StyleCard
              key={style.id}
              style={style}
              active={value === style.id}
              isRedesignActive={isRedesignActive}
              onSelect={onChange}
            />
          ))}
        </div>
      </div>

      <div>
        <div
          className={compact ? 'text-[10px] font-bold uppercase tracking-wider mb-1.5 px-0.5' : 'set-label px-1 mb-1.5'}
          style={{ color: isRedesignActive ? 'var(--tt-text-3)' : 'var(--text-muted)' }}
        >
          Existing Styles
        </div>
        <div
          className="grid grid-cols-3 gap-2"
          role="radiogroup"
          aria-label="Existing theme styles"
        >
          {EXISTING_STYLES.map((style) => (
            <StyleCard
              key={style.id}
              style={style}
              active={value === style.id}
              isRedesignActive={isRedesignActive}
              onSelect={onChange}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
