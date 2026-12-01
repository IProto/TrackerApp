import { CONFIG, KEYWORDS, SIGILS, TAG_NAME, TAG_TYPES } from './config.js?v=0.5.0';
import { daysFrom, diff, parseIso } from './dates.js?v=0.5.0';
import { parseTag } from './parse.js?v=0.5.0';

// A filter is a list of condition strings: '>john', '#platform', 'is:done'.
const COND_RE = new RegExp('^(?:is:(' + KEYWORDS.join('|') + ')|([' + SIGILS.replace(/[\]\\^-]/g, '\\$&') + '])(' + TAG_NAME + '))$');

export function parseCond(str) {
  const m = COND_RE.exec(String(str).toLowerCase());
  if (!m) return null;
  return m[1] ? 'is:' + m[1] : m[2] + m[3];
}

export const filterKey = (conds) => conds.slice().sort().join(' ');

const KEYWORD_NAMES = { high: 'High priority', done: 'Done', overdue: 'Overdue', stale: 'Stale', due: 'Due' };
export const autoName = (conds) => conds.map((c) => (c.startsWith('is:') ? KEYWORD_NAMES[c.slice(3)] : c)).join(' ');

// The tag a view sets items aside for: its only agenda, or else its only person.
export function deferTagOf(conds) {
  for (const type of TAG_TYPES.filter((t) => t.deferrable)) {
    const a = conds.filter((c) => c[0] === type.sigil);
    if (a.length === 1) return a[0];
  }
  return null;
}

// Free-text words typed in the filter box (anything that is not a condition token).
export const freeWords = (draft) =>
  draft.toLowerCase().split(/\s+/).filter((w) => w && !SIGILS.includes(w[0]) && !w.startsWith('is:') && w !== 'is');

// A stored tag's parts, and whether its return date is still ahead.
export function tagInfo(s, t) {
  const k = parseTag(s);
  return { ...k, base: k.sigil + k.name, deferred: !!k.defer && daysFrom(k.defer, t) > 0 };
}

// Computed facts about an item for today `t`.
export function derive(item, t, cfg = CONFIG) {
  const tags = item.tags.map((s) => tagInfo(s, t));
  // Tags on open sub-topics also count when matching a tag condition.
  const subTags = (item.subs || []).filter((x) => !x.done).flatMap((x) => x.tags || []).map((s) => tagInfo(s, t));
  const open = item.state !== 'done';
  const dueDiff = item.due ? daysFrom(item.due, t) : null;
  const age = diff(t, parseIso(item.touched));
  const stale = open && age >= cfg.staleDays && !(item.due && dueDiff >= 0) && !tags.concat(subTags).some((k) => k.deferred);
  return { item, tags, subTags, open, dueDiff, age, stale };
}

// The item's own and open sub-topics' uses of a tag. It is deferred while all of them are.
export const usesOf = (D, base) => D.tags.concat(D.subTags).filter((k) => k.base === base);
export function isDeferredFor(D, base) {
  const uses = usesOf(D, base);
  return D.open && uses.length > 0 && uses.every((k) => k.deferred);
}

export function pass(D, conds, words = []) {
  if (!conds.includes('is:done') && !D.open) return false;
  for (const c of conds) {
    if (c === 'is:done') {
      if (D.open) return false;
    } else if (c === 'is:high') {
      if (!D.item.high) return false;
    } else if (c === 'is:overdue') {
      if (!(D.open && D.item.due && D.dueDiff < 0)) return false;
    } else if (c === 'is:stale') {
      if (!D.stale) return false;
    } else if (c === 'is:due') {
      if (!D.item.due) return false;
    } else if (!usesOf(D, c).length) {
      return false;
    }
  }
  if (words.length) {
    const subs = (D.item.subs || []).map((x) => x.text + ' ' + (x.tags || []).join(' '));
    const hay = [D.item.text, ...D.tags.map((k) => k.base), ...subs].join(' ').toLowerCase();
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
}

// Sidebar count: open matches, not counting entries deferred on the filter's agenda or person.
export function countFor(all, conds) {
  const tag = deferTagOf(conds);
  return all.filter((D) => D.open && pass(D, conds) && !isDeferredFor(D, tag)).length;
}

const byOrder = (a, b) => a.item.order - b.item.order;
function byDue(a, b) {
  const x = a.item.due;
  const y = b.item.due;
  if (x && y) return x < y ? -1 : x > y ? 1 : byOrder(a, b);
  if (x) return -1;
  if (y) return 1;
  return byOrder(a, b);
}
const byPriority = (a, b) => !!b.item.high - !!a.item.high || byOrder(a, b);
function byClosed(a, b) {
  const x = a.item.closed || '';
  const y = b.item.closed || '';
  return x < y ? 1 : x > y ? -1 : byOrder(a, b);
}

// Runs a view: returns { main, deferred } lists of derived items, sorted.
export function runView(all, conds, words, sort) {
  const deferTag = deferTagOf(conds);
  const matched = all.filter((D) => pass(D, conds, words));
  const main = matched.filter((D) => !isDeferredFor(D, deferTag));
  const deferred = matched.filter((D) => isDeferredFor(D, deferTag));
  if (conds.includes('is:done')) main.sort(byClosed);
  else if (sort === 'due') main.sort(byDue);
  else if (sort === 'priority') main.sort(byPriority);
  else main.sort(byOrder);
  deferred.sort(byOrder);
  return { main, deferred, deferTag };
}

// Splits a list into groups by tag type. An item appears under each matching tag.
export function groupBy(list, sigil) {
  if (!sigil) return [{ title: '', list }];
  const map = {};
  const none = [];
  list.forEach((D) => {
    const names = [...new Set(D.tags.filter((k) => k.sigil === sigil).map((k) => k.name))];
    if (!names.length) none.push(D);
    names.forEach((n) => (map[n] = map[n] || []).push(D));
  });
  const groups = Object.keys(map).sort().map((n) => ({ title: sigil + n, list: map[n] }));
  if (none.length) groups.push({ title: TAG_TYPES.find((t) => t.sigil === sigil).none, list: none });
  return groups;
}

// Order value for an item dropped between two neighbours (either may be missing).
export function orderBetween(prev, next) {
  if (prev && next) return (prev.item.order + next.item.order) / 2;
  if (prev) return prev.item.order + 1;
  if (next) return next.item.order - 1;
  return 0;
}

// Tag usage counts by sigil, for autocomplete.
export function tagUse(items) {
  const use = {};
  for (const s of SIGILS) use[s] = {};
  const add = (s) => {
    const k = parseTag(s);
    use[k.sigil][k.name] = (use[k.sigil][k.name] || 0) + 1;
  };
  items.forEach((it) => {
    it.tags.forEach(add);
    (it.subs || []).forEach((x) => (x.tags || []).forEach(add));
  });
  return use;
}
