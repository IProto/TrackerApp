import { SIGILS, TAG_TYPES, typeOf } from './config.js?v=0.3.0';
import { resolveDate, fmt, today } from './dates.js?v=0.3.0';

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

// What a line may contain: all tag types and a due date (items), or a subset (sub-topics).
const ITEM_OPTS = { sigils: SIGILS, dates: true };
export const SUB_OPTS = { sigils: TAG_TYPES.filter((t) => t.onSubs).map((t) => t.sigil).join(''), dates: false };

function tok(p, t, opts = ITEM_OPTS) {
  const m = TAG_RE.exec(p);
  if (m && opts.sigils.includes(m[1])) {
    if (m[3] !== undefined && !typeOf(m[1]).deferrable) return { kind: 'text', raw: p };
    let defer = null;
    if (m[3] !== undefined) {
      defer = resolveDate(m[3], t);
      if (!defer) return { kind: 'text', raw: p };
    }
    return { kind: 'tag', tag: tagStr({ sigil: m[1], name: m[2].toLowerCase(), defer }), name: m[2].toLowerCase() };
  }
  const d = opts.dates && /^!(\S+)$/.exec(p);
  if (d) {
    const date = resolveDate(d[1], t);
    if (date) return { kind: 'date', date };
  }
  return { kind: 'text', raw: p };
}

// A token may carry trailing punctuation ("@john," "!fri."), which stays with its word.
function tokP(p, t, opts) {
  const k = tok(p, t, opts);
  if (k.kind !== 'text') return { ...k, suffix: '' };
  const m = /^(.+?)([.,;:!?)]+)$/.exec(p);
  if (m) {
    const core = tok(m[1], t, opts);
    if (core.kind !== 'text') return { ...core, suffix: m[2] };
  }
  return k;
}

// One entry line -> { text, tags, due }.
// With a period followed only by tokens ("text. @sam #x !fri"), everything before the
// period stays in the text (tags leave their name) and tokens after it are labels only.
// Without one, tokens at the start or end are dropped and tokens between words leave
// their word behind.
export function parseLine(raw, t = today(), opts = ITEM_OPTS) {
  const strs = String(raw).trim().split(/\s+/).filter(Boolean);
  let split = -1;
  for (let i = strs.length - 1; i >= 0; i--) {
    if (strs[i].endsWith('.')) {
      split = i;
      break;
    }
    if (tokP(strs[i], t, opts).kind === 'text') break;
  }
  if (split >= 0) {
    strs[split] = strs[split].slice(0, -1);
    if (!strs[split]) strs.splice(split--, 1);
  }
  const parts = strs.map((p) => tokP(p, t, opts));
  let first = -1;
  let last = -1;
  parts.forEach((k, i) => {
    if (k.kind === 'text') {
      if (first < 0) first = i;
      last = i;
    }
  });
  const keepWord = (i) => (split >= 0 ? i <= split : i > first && i < last);
  const words = [];
  let tags = [];
  let due = null;
  parts.forEach((k, i) => {
    if (k.kind === 'tag') {
      tags = mergeTags(tags, [k.tag]);
      if (keepWord(i)) words.push(k.name + k.suffix);
    } else if (k.kind === 'date') {
      due = k.date;
      if (keepWord(i)) words.push(fmt(k.date) + k.suffix);
    } else {
      words.push(k.raw);
    }
  });
  return { text: words.join(' '), tags, due };
}

// The edit line: text, then a period and the tags and due date.
export function serialize(it) {
  const toks = (it.tags || []).concat(it.due ? ['!' + it.due] : []);
  return toks.length ? it.text + '. ' + toks.join(' ') : it.text;
}

// A sub-topic line: text plus @person and #topic tags, no agenda or due date.
export function parseSub(raw, t = today()) {
  const p = parseLine(raw, t, SUB_OPTS);
  return { text: p.text, tags: p.tags };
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
