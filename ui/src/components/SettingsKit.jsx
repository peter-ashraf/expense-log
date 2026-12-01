import React from 'react';
import { ChevronRight } from 'lucide-react';
import SlidingHighlight from './SlidingHighlight';

// Shared building blocks for the grouped-list Settings screens.

export function PageHeader({ title, subtitle, action }) {
  return (
    <div className="flex items-center justify-between gap-3 px-1 pt-1 pb-1">
      <div className="min-w-0">
        <h2 className="font-display text-[24px] leading-[1.15] font-bold tracking-tight truncate" style={{ color: 'var(--text-primary)' }}>
          {title}
        </h2>
        {subtitle && (
          <p className="text-[12.5px] mt-1 leading-snug" style={{ color: 'var(--text-secondary)' }}>
            {subtitle}
          </p>
        )}
      </div>
      {action}
    </div>
  );
}

export function HeaderAction({ children, onClick, icon: Icon, ...rest }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 inline-flex items-center gap-1 h-8 px-3 rounded-full text-[13px] font-semibold active:scale-95 transition-transform"
      style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}
      {...rest}
    >
      {Icon && <Icon size={15} strokeWidth={2.4} />}
      <span>{children}</span>
    </button>
  );
}

export function Section({ title, footer, children, className = '', action }) {
  return (
    <section className={className}>
      {(title || action) && (
        <div className="flex items-center justify-between px-4 mb-1.5">
          {title && <div className="set-label">{title}</div>}
          {action}
        </div>
      )}
      <div className="surface-card set-group">{children}</div>
      {footer && (
        <p className="px-4 mt-2 text-[12px] leading-snug" style={{ color: 'var(--text-muted)' }}>
          {footer}
        </p>
      )}
    </section>
  );
}

export function IconTile({ icon: Icon, color, size = 30 }) {
  return (
    <span className="set-icon" style={{ width: size, height: size, backgroundColor: color }}>
      <Icon size={Math.round(size * 0.55)} strokeWidth={2.2} color="#fff" />
    </span>
  );
}

// One list row. Clickable when onClick is given; `right` replaces the value/chevron area.
export function Row({ icon, color, label, sub, value, badge, onClick, chevron, right, danger, accent, center, testId, disabled, children }) {
  const Comp = onClick ? 'button' : 'div';
  const hasIcon = Boolean(icon);
  return (
    <Comp
      type={onClick ? 'button' : undefined}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
      className={`set-row ${onClick ? 'set-row-btn' : ''} ${hasIcon ? 'set-row-icon' : ''} ${center ? 'justify-center' : ''}`}
    >
      {hasIcon && <IconTile icon={icon} color={color} />}
      {!center ? (
        <div className="flex-1 min-w-0 text-left">
          <div
            className="text-[15px] leading-tight font-medium truncate"
            style={{ color: danger ? 'var(--negative)' : accent ? 'var(--accent)' : 'var(--text-primary)' }}
          >
            {label}
          </div>
          {sub && (
            <div className="text-[12.5px] leading-snug mt-0.5 truncate" style={{ color: 'var(--text-secondary)' }}>
              {sub}
            </div>
          )}
          {children}
        </div>
      ) : (
        <div className="text-[15px] font-semibold" style={{ color: danger ? 'var(--negative)' : 'var(--accent)' }}>
          {label}
        </div>
      )}
      {right}
      {value != null && value !== '' && (
        <span className="text-[14px] tabular-nums shrink-0 max-w-[62%] truncate" style={{ color: 'var(--text-secondary)' }}>
          {value}
        </span>
      )}
      {badge != null && badge !== '' && <span className="set-badge">{badge}</span>}
      {(chevron ?? (onClick && !center && !right)) && (
        <ChevronRight size={17} className="shrink-0 -mr-1" style={{ color: 'var(--text-muted)' }} />
      )}
    </Comp>
  );
}

export function Toggle({ checked, onChange, label, disabled }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={!!checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className="set-toggle shrink-0 disabled:opacity-50"
      data-on={checked ? '1' : '0'}
    >
      <span />
    </button>
  );
}

export function Segmented({ value, options, onChange, size = 'md', className = '' }) {
  return (
    <SlidingHighlight
      activeKey={value}
      onSelect={onChange}
      className={`grid p-[3px] rounded-[11px] ${className || 'w-full'}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))`, backgroundColor: 'var(--bg-pill)' }}
      pillClassName="rounded-[8px]"
      pillStyle={{ backgroundColor: 'var(--accent)' }}
    >
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          data-hl={o.id}
          onClick={() => onChange(o.id)}
          className={`relative z-10 rounded-[8px] font-semibold transition-colors whitespace-nowrap ${size === 'sm' ? 'h-7 px-2 text-[12px]' : 'h-8 px-2 text-[13px]'}`}
          style={{ color: value === o.id ? 'var(--accent-fg)' : 'var(--text-secondary)' }}
        >
          {o.label}
        </button>
      ))}
    </SlidingHighlight>
  );
}

// A row with a label on the left and a compact field on the right.
export function FieldRow({ label, sub, htmlFor, children }) {
  return (
    <div className="set-row">
      <label htmlFor={htmlFor} className="flex-1 min-w-0">
        <div className="text-[15px] leading-tight font-medium" style={{ color: 'var(--text-primary)' }}>
          {label}
        </div>
        {sub && (
          <div className="text-[12px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
            {sub}
          </div>
        )}
      </label>
      <div className="shrink-0 flex items-center gap-1.5">{children}</div>
    </div>
  );
}

// A block inside a group (for segmented controls, sliders, buttons) with the same padding as rows.
export function Block({ label, sub, children, className = '' }) {
  return (
    <div className={`set-row flex-col items-stretch gap-2.5 ${className}`}>
      {(label || sub) && (
        <div>
          {label && (
            <div className="text-[15px] leading-tight font-medium" style={{ color: 'var(--text-primary)' }}>
              {label}
            </div>
          )}
          {sub && (
            <div className="text-[12px] leading-snug mt-0.5" style={{ color: 'var(--text-muted)' }}>
              {sub}
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  );
}

export function TextButton({ children, onClick, danger, disabled, type = 'button' }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className="shrink-0 h-8 px-3 rounded-full text-[13px] font-semibold active:scale-95 transition-transform disabled:opacity-40"
      style={{
        backgroundColor: danger ? 'color-mix(in srgb, var(--negative) 12%, transparent)' : 'var(--accent-soft)',
        color: danger ? 'var(--negative)' : 'var(--accent)',
      }}
    >
      {children}
    </button>
  );
}

export function PrimaryButton({ children, onClick, type = 'button', disabled, icon: Icon, className = '' }) {
  return (
    <button
      type={type}
      onClick={onClick}
      disabled={disabled}
      className={`w-full h-11 rounded-[13px] text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-50 ${className}`}
      style={{ backgroundColor: 'var(--accent)', color: 'var(--accent-fg)' }}
    >
      {Icon && <Icon size={16} />}
      <span>{children}</span>
    </button>
  );
}

export function SecondaryButton({ children, onClick, icon: Icon, danger, className = '' }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`w-full h-11 rounded-[13px] text-[14px] font-semibold inline-flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform ${className}`}
      style={{
        backgroundColor: danger ? 'color-mix(in srgb, var(--negative) 12%, transparent)' : 'var(--bg-pill)',
        color: danger ? 'var(--negative)' : 'var(--text-primary)',
      }}
    >
      {Icon && <Icon size={16} />}
      <span>{children}</span>
    </button>
  );
}
