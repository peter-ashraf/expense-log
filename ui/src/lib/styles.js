import { useEffect, useState } from 'react';

export const REDESIGN_STYLE_IDS = ['daybreak', 'atelier', 'sage', 'slate'];
export const CLASSIC_STYLE_IDS = ['obsidian', 'kinetic', 'editorial'];
export const ALL_STYLE_IDS = [...CLASSIC_STYLE_IDS, ...REDESIGN_STYLE_IDS];

export const isRedesignStyle = (id) => REDESIGN_STYLE_IDS.includes(id);

export const EXISTING_STYLES = [
  {
    id: 'obsidian',
    name: 'Obsidian',
    desc: 'Glass & specular glow',
    swatches: ['#06070C', '#6366F1', '#22D3EE'],
  },
  {
    id: 'kinetic',
    name: 'Kinetic',
    desc: 'Account-adaptive bold',
    swatches: ['#090B10', '#4F46E5', '#059669'],
  },
  {
    id: 'editorial',
    name: 'Editorial',
    desc: 'Warm print & serif',
    swatches: ['#FAF8F4', '#B45309', '#15803D'],
  },
];

export const REDESIGN_STYLES = [
  {
    id: 'daybreak',
    name: 'Daybreak',
    desc: 'Native iOS craft',
    swatches: ['#F2F3F7', '#007AFF', '#16A34A'],
  },
  {
    id: 'atelier',
    name: 'Atelier',
    desc: 'Editorial ledger',
    swatches: ['#F6F2EB', '#C24D2C', '#2A6F4E'],
  },
  {
    id: 'sage',
    name: 'Sage',
    desc: 'Nordic botanical calm',
    swatches: ['#F3F5F2', '#1F6F54', '#B86E08'],
  },
  {
    id: 'slate',
    name: 'Slate',
    desc: 'Pro studio tabular',
    swatches: ['#F5F6FA', '#2563EB', '#059669'],
  },
];

export function normalizeStyle(raw) {
  return ALL_STYLE_IDS.includes(raw) ? raw : 'obsidian';
}

export function useIsRedesign() {
  const [on, setOn] = useState(
    () => typeof document !== 'undefined' && document.documentElement.getAttribute('data-redesign') === 'on'
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const html = document.documentElement;
    const sync = () => setOn(html.getAttribute('data-redesign') === 'on');
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(html, { attributes: true, attributeFilter: ['data-redesign'] });
    return () => mo.disconnect();
  }, []);

  return on;
}

export function useActiveStyle() {
  const [style, setStyle] = useState(
    () => (typeof document !== 'undefined' && document.documentElement.getAttribute('data-style')) || 'obsidian'
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const html = document.documentElement;
    const sync = () => setStyle(html.getAttribute('data-style') || 'obsidian');
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(html, { attributes: true, attributeFilter: ['data-style'] });
    return () => mo.disconnect();
  }, []);

  return style;
}
