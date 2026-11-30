import { SIGILS, typeOf } from './config.js';
import { resolveDate, fmt, today } from './dates.js';

const esc = (s) => s.replace(/[-[\]{}()*+?.,\\^$|#\s]/g, '\\$&');
const TAG_RE = new RegExp('^([' + esc(SIGILS) + '])([A-Za-z][A-Za-z0-9-]*)(?::(\\S+))?$');

// '>john:2026-12-06' -> { sigil: '>', name: 'john', defer: '2026-12-06' }
export function parseTag(str) {
  const m = TAG_RE.exec(str);
  if (!m) return null;
  return { sigil: m[1], name: m[2].toLowerCase(), defer: m[3] || null };
}
export const tagStr = (k) => k.sigil + k.name + (k.defer ? ':' + k.defer : '');
// The tag without its deferral date: '>john'.
export const tagBase = (str) => str.replace(/:.*$/, '');

// Adds tags to a list, matching on sigil + name. A deferral date on an added tag wins.
export function mergeTags(base, add) {
  const out = base.slice();
  add.forEach((s) => {
    const k = parseTag(s);
    const i = out.findIndex((x) => tagBase(x) === k.sigil + k.name);
    if (i < 0) out.push(s);
    else if (k.defer) out[i] = s;
  });
  return out;
}

function tok(p, t) {
  const m = TAG_RE.exec(p);
  if (m) {
    if (m[3] !== undefined && !typeOf(m[1]).deferrable) return { kind: 'text', raw: p };
    let defer = null;
    if (m[3] !== undefined) {
      defer = resolveDate(m[3], t);
      if (!defer) return { kind: 'text', raw: p };
    }
    return { kind: 'tag', tag: tagStr({ sigil: m[1], name: m[2].toLowerCase(), defer }), name: m[2].toLowerCase() };
  }
  const d = /^!(\S+)$/.exec(p);
  if (d) {
    const date = resolveDate(d[1], t);
    if (date) return { kind: 'date', date };
  }
  return { kind: 'text', raw: p };
}

// One entry line -> { text, tags, due }. Tokens at the start or end are dropped from
// the text; tokens between words leave their word behind.
export function parseLine(raw, t = today()) {
  const parts = String(raw).trim().split(/\s+/).filter(Boolean).map((p) => tok(p, t));
  let first = -1;
  let last = -1;
  parts.forEach((k, i) => {
    if (k.kind === 'text') {
      if (first < 0) first = i;
      last = i;
    }
  });
  const words = [];
  let tags = [];
  let due = null;
  parts.forEach((k, i) => {
    const inside = i > first && i < last;
    if (k.kind === 'tag') {
      tags = mergeTags(tags, [k.tag]);
      if (inside) words.push(k.name);
    } else if (k.kind === 'date') {
      due = k.date;
      if (inside) words.push(fmt(k.date));
    } else {
      words.push(k.raw);
    }
  });
  return { text: words.join(' '), tags, due };
}

export function serialize(it) {
  return [it.text].concat(it.tags, it.due ? ['!' + it.due] : []).join(' ');
}

// Splits text into plain runs and ticket keys like PROJ-123.
export function textSegments(text) {
  const segs = [];
  let buf = '';
  text.split(/(\s+)/).forEach((w) => {
    if (/^[A-Z][A-Z0-9]+-\d+[.,;:)]?$/.test(w)) {
      if (buf) segs.push({ key: false, text: buf });
      buf = '';
      segs.push({ key: true, text: w });
    } else {
      buf += w;
    }
  });
  if (buf) segs.push({ key: false, text: buf });
  return segs;
}
