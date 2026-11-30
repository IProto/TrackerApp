const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const pad = (n) => (n < 10 ? '0' + n : '' + n);

export const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
export const parseIso = (s) => {
  const p = s.split('-');
  return new Date(+p[0], +p[1] - 1, +p[2]);
};
export const today = (now = new Date()) => new Date(now.getFullYear(), now.getMonth(), now.getDate());
export const plus = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
// Whole days from b to a.
export const diff = (a, b) => Math.round((a.getTime() - b.getTime()) / 86400000);
export const daysFrom = (isoStr, t) => diff(parseIso(isoStr), t);

export const fmt = (s) => {
  const d = parseIso(s);
  return MONTHS[d.getMonth()] + ' ' + d.getDate();
};
export const fmtLong = (s) => DAYS[parseIso(s).getDay()] + ' ' + fmt(s);

const WEEKDAY = /^(sun(day)?|mon(day)?|tue(s|sday)?|wed(nesday)?|thu(r|rs|rsday)?|fri(day)?|sat(urday)?)$/;

// Resolves a date word to an ISO date, or null. `t` is today at midnight.
export function resolveDate(raw, t = today()) {
  if (!raw) return null;
  const v = String(raw).toLowerCase();
  let m;
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    const d = parseIso(v);
    return isNaN(d.getTime()) || iso(d) !== v ? null : v;
  }
  if (v === 'today') return iso(t);
  if (v === 'tomorrow' || v === 'tom') return iso(plus(t, 1));
  if ((m = /^\+(\d{1,3})d$/.exec(v))) return iso(plus(t, +m[1]));
  if ((m = /^\+(\d{1,2})w$/.exec(v))) return iso(plus(t, 7 * +m[1]));
  if (WEEKDAY.test(v)) {
    const i = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(v.slice(0, 3));
    let n = (i - t.getDay() + 7) % 7;
    if (n === 0) n = 7;
    return iso(plus(t, n));
  }
  return null;
}

export const DATE_SHORTCUTS = ['today', 'tomorrow', 'fri', 'mon', '+3d', '+1w', '+2w'];
