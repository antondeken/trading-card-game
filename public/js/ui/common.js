import { store } from '../store.js';

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);

export function factionOf(key) {
  return store.rules.factions[key] || { name: key, color: '#8a94a6', identity: '' };
}

export function factionKeys() {
  return Object.keys(store.rules.factions);
}

export function toast(msg, kind = 'info') {
  const host = document.getElementById('toasts');
  if (!host) return;
  const el = document.createElement('div');
  el.className = 'toast toast-' + kind;
  el.textContent = msg;
  host.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3100);
}

export function pct(x, digits = 1) {
  return x == null || Number.isNaN(x) ? '–' : (x * 100).toFixed(digits) + '%';
}

export function signedPct(x, digits = 1) {
  return x == null || Number.isNaN(x) ? '–' : (x >= 0 ? '+' : '−') + Math.abs(x * 100).toFixed(digits) + '%';
}

export function download(filename, text, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const storage = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('cardlab.' + key);
      return v == null ? fallback : JSON.parse(v);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem('cardlab.' + key, JSON.stringify(value));
    } catch {
      /* storage unavailable: ignore */
    }
  },
};

export function slugify(name) {
  return String(name).toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'card';
}
