// The only module that reads or writes persistent data. Swap the backend here.
import { CONFIG } from './config.js?v=0.3.1';

const VERSION = 1;

export const emptyData = () => ({ version: VERSION, items: [], filters: [], folders: [], lastExport: null, settings: { jiraUrl: '' } });

// Reorder needs distinct order values; spread out any duplicates, keeping the sequence.
function fixOrder(items) {
  const orders = items.map((it) => it.order);
  if (orders.every((o) => typeof o === 'number') && new Set(orders).size === orders.length) return items;
  const seq = items.map((it, i) => ({ it, i })).sort((a, b) => (a.it.order || 0) - (b.it.order || 0) || a.i - b.i);
  const pos = new Map(seq.map((x, k) => [x.it, k]));
  return items.map((it) => ({ ...it, order: pos.get(it) }));
}

function normalize(d) {
  const base = emptyData();
  if (!d || typeof d !== 'object') return base;
  return {
    version: VERSION,
    items: Array.isArray(d.items) ? fixOrder(d.items) : [],
    filters: Array.isArray(d.filters) ? d.filters : [],
    folders: Array.isArray(d.folders) ? d.folders : [],
    lastExport: d.lastExport || null,
    settings: { ...base.settings, ...(d.settings || {}) },
  };
}

export function load() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    return raw ? normalize(JSON.parse(raw)) : emptyData();
  } catch (e) {
    console.error('load failed', e);
    return emptyData();
  }
}

let lastError = null;
export function save(data) {
  try {
    localStorage.setItem(CONFIG.storageKey, JSON.stringify(data));
    lastError = null;
  } catch (e) {
    lastError = e;
    console.error('save failed', e);
  }
  return lastError;
}

// How this browser shows the list, kept apart from the data so it is not exported:
// the last view, the grouping and order chosen in each view, and the sidebar state.
export function loadView() {
  const base = { last: null, views: {}, sideHidden: false };
  try {
    const p = JSON.parse(localStorage.getItem(CONFIG.viewKey));
    if (!p || typeof p !== 'object') return base;
    return { last: p.last || null, views: p.views || {}, sideHidden: !!p.sideHidden };
  } catch (e) {
    return base;
  }
}
export function saveView(view) {
  try {
    localStorage.setItem(CONFIG.viewKey, JSON.stringify(view));
  } catch (e) {
    console.error('view save failed', e);
  }
}

export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist && !(await navigator.storage.persisted())) {
      await navigator.storage.persist();
    }
  } catch (e) {
    /* not available */
  }
}

export function exportFile(data, dateIso) {
  const blob = new Blob([JSON.stringify({ ...data, lastExport: dateIso }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'tracker-' + dateIso + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Reads a picked file and returns normalized data, or throws.
export async function importFile(file) {
  const d = JSON.parse(await file.text());
  if (!d || !Array.isArray(d.items)) throw new Error('Not a tracker export');
  return normalize(d);
}
