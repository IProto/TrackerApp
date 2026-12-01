import { html, render } from '../vendor/preact-htm.js?v=0.5.0';
import { CONFIG, HIGH, TAG_NAME, TAG_TYPES, KEYWORDS, VERSION } from './config.js?v=0.5.0';
import { iso, today, plus, fmt, fmtLong, resolveDate, DATE_SHORTCUTS } from './dates.js?v=0.5.0';
import { parseLine, parseSub, serialize, mergeTags, parseTag, tagBase, tagStr, textSegments, SUB_OPTS } from './parse.js?v=0.5.0';
import {
  parseCond, filterKey, autoName, freeWords, derive,
  countFor, runView, groupBy, orderBetween, tagUse, tagInfo, usesOf,
} from './filter.js?v=0.5.0';
import * as store from './store.js?v=0.5.0';

// ---------- state ----------

const cleanView = (v) => ({
  groupBy: TAG_TYPES.some((t) => t.sigil === v.groupBy) ? v.groupBy : '',
  sort: ['due', 'priority'].includes(v.sort) ? v.sort : 'manual',
});
const savedView = store.loadView();
const lastView = savedView.last || {};

const S = {
  data: store.load(),
  conds: (Array.isArray(lastView.conds) ? lastView.conds : []).map(parseCond).filter(Boolean),
  ...cleanView(lastView), sideHidden: savedView.sideHidden,
  fDraft: '', draft: '',
  expandedId: null, editText: '', editBase: null, subDraft: '',
  deferId: null, showDeferred: false,
  acKey: null, acIndex: 0, acOff: false,
  armId: null, dragId: null, overKey: null,
  side: null, // sidebar drag: { kind, id, over: { kind, id }, where }
  editingFolder: null, folderDraft: '', showSettings: false,
  allSubs: false, subsOpen: {}, subEdit: null, subEditText: '', subDraftFor: null,
  agPop: null, agQuery: '', // open agenda popup: { key, left } of the row it belongs to
  calMonth: null, // 'YYYY-MM' the calendar was moved to, or null to follow the open item / today
  saveError: null, importError: null,
  focusGrip: null,
};
const refs = { grips: {} };

let queued = false;
function set(patch) {
  Object.assign(S, patch);
  if (patch.conds) {
    const v = store.loadView().views[filterKey(S.conds)];
    if (v) Object.assign(S, cleanView(v));
  }
  if (patch.conds || 'sideHidden' in patch) rememberView(false);
  if (!queued) {
    queued = true;
    queueMicrotask(() => {
      queued = false;
      draw();
    });
  }
}
// Saves where we are; `chosen` also records the grouping and order for this filter.
function rememberView(chosen) {
  const v = store.loadView();
  const { conds, groupBy, sort, sideHidden } = S;
  if (chosen) v.views[filterKey(conds)] = { groupBy, sort };
  store.saveView({ ...v, last: { conds, groupBy, sort }, sideHidden });
}
function setView(patch) {
  set(patch);
  rememberView(true);
}
function commit(dataPatch, uiPatch) {
  S.data = { ...S.data, ...dataPatch };
  const err = store.save(S.data);
  set({ ...(uiPatch || {}), saveError: err ? 'Not saved' : null });
}
const T = () => today();
const tIso = () => iso(T());
const newId = () => Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);

function patchItem(id, patch, ui) {
  commit({ items: S.data.items.map((x) => (x.id === id ? { ...x, ...patch } : x)) }, ui);
}
// Opens a view with its own grouping and order. Adding or removing a condition keeps
// the current ones instead, unless that filter has its own.
function go(conds) {
  set({ conds, groupBy: '', sort: 'manual', fDraft: '', expandedId: null, deferId: null, showDeferred: false, acKey: null });
}
function focusLater(name) {
  setTimeout(() => {
    const el = refs[name];
    if (el && el.focus) el.focus();
  }, 0);
}

// ---------- autocomplete ----------

const NAME_RE = new RegExp('^' + TAG_NAME + '$');
// The start of a date: '!' or a deferral ('>john:', '@sam:').
const DEFER_SIGILS = TAG_TYPES.filter((t) => t.deferrable).map((t) => t.sigil).join('');
const DATE_RE = new RegExp('^(!|[' + DEFER_SIGILS + ']' + TAG_NAME + ':)(\\S*)$');

function acList(text, mode) {
  const none = { items: [], isDate: false, pre: '' };
  const m = /(?:^|\s)(\S+)$/.exec(text);
  const last = m ? m[1] : '';
  if (!last) return none;
  const allowed = mode === 'sub' ? SUB_OPTS.sigils : TAG_TYPES.map((t) => t.sigil).join('');
  const sigils = allowed.split('').map((ch) => '\\' + ch).join('');
  let mm;
  if ((mm = new RegExp('^([' + sigils + '])((?:' + TAG_NAME + ')?)$').exec(last))) {
    const type = mm[1];
    const q = mm[2].toLowerCase();
    const reg = tagUse(S.data.items)[type];
    const names = Object.keys(reg).filter((n) => n.startsWith(q))
      .sort((a, b) => reg[b] - reg[a] || (a < b ? -1 : 1)).slice(0, 6);
    const items = names.map((n) => ({ label: type + n, hint: '' + reg[n], value: type + n }));
    if (mode !== 'filter' && q && !Object.hasOwn(reg, q)) {
      items.push({ label: type + q, hint: 'new', value: type + q });
    }
    return { items, isDate: false, pre: '' };
  }
  if (mode === 'sub' && !allowed.includes(last[0])) return none;
  if (mode === 'filter') {
    const lo = last.toLowerCase();
    if (lo.length < 2 || !lo.startsWith('is')) return none;
    const keys = KEYWORDS.map((k) => 'is:' + k).filter((k) => k.startsWith(lo));
    return { items: keys.map((k) => ({ label: k, hint: '', value: k })), isDate: false, pre: '' };
  }
  if ((mm = DATE_RE.exec(last))) {
    const pre = mm[1].toLowerCase();
    const q = mm[2].toLowerCase();
    let items = DATE_SHORTCUTS.filter((k) => k.startsWith(q)).map((k) => {
      const d = resolveDate(k, T());
      return { label: pre + k, hint: fmtLong(d), value: pre + d };
    });
    if (!items.length) {
      const d = resolveDate(q, T());
      if (d) items = [{ label: pre + q, hint: fmtLong(d), value: pre + d }];
    }
    const high = HIGH.startsWith(last) ? [{ label: HIGH, hint: 'High priority', value: HIGH }] : [];
    return { items: items.concat(high), isDate: last !== HIGH, pre };
  }
  return none;
}
function acState(key, text, mode) {
  if (S.acKey !== key || S.acOff) return { items: [], isDate: false, pre: '' };
  return acList(text, mode);
}
function acVM(key, text, mode, apply) {
  const a = acState(key, text, mode);
  const idx = a.items.length ? Math.min(S.acIndex, a.items.length - 1) : 0;
  return {
    open: a.items.length > 0 || a.isDate,
    isDate: a.isDate,
    items: a.items.map((o, i) => ({ ...o, active: i === idx, pick: () => apply(o.value) })),
    onPickDate: (e) => {
      if (e.target.value) apply(a.pre + e.target.value);
    },
  };
}
function acKeys(key, getText, mode, apply, onEnter, onEmptyBackspace) {
  return (e) => {
    const text = getText();
    const a = acState(key, text, mode);
    if (a.items.length) {
      const idx = Math.min(S.acIndex, a.items.length - 1);
      if (e.key === 'ArrowDown') { e.preventDefault(); set({ acIndex: (idx + 1) % a.items.length }); return; }
      if (e.key === 'ArrowUp') { e.preventDefault(); set({ acIndex: (idx + a.items.length - 1) % a.items.length }); return; }
      // Enter on a token already typed in full saves rather than re-accepting it.
      const typed = (/(\S+)$/.exec(text) || [])[1] || '';
      const complete = typed.toLowerCase() === a.items[idx].label.toLowerCase();
      if (e.key === 'Tab' || (e.key === 'Enter' && !complete)) { e.preventDefault(); apply(a.items[idx].value); return; }
    }
    if (e.key === 'Escape') { set({ acOff: true }); return; }
    if (e.key === 'Enter') { e.preventDefault(); if (onEnter) onEnter(); return; }
    if (e.key === 'Backspace' && onEmptyBackspace && !text) onEmptyBackspace();
  };
}
const replaceLast = (text, value) => text.replace(/\S+$/, () => value + ' ');

function AcDrop({ ac, cls }) {
  if (!ac.open) return null;
  return html`<div class=${'drop ' + (cls || '')} role="listbox" aria-label="Suggestions">
    ${ac.items.map((o) => html`<button class=${'opt' + (o.active ? ' on' : '')} role="option" aria-selected=${o.active}
        onMouseDown=${(e) => e.preventDefault()} onClick=${o.pick}>
      <span>${o.label}</span><span class="hint">${o.hint}</span></button>`)}
    ${ac.isDate && html`<input class="sel datepick" type="date" aria-label="Pick a date" onChange=${ac.onPickDate} />`}
  </div>`;
}
// Closes the list when focus leaves the input and its list.
const acBlur = (e) => {
  if (!e.currentTarget.contains(e.relatedTarget)) set({ acKey: null });
};

// ---------- items ----------

function addItem() {
  const p = parseLine(S.draft, T());
  if (!p.text) return;
  const tags = mergeTags(p.tags, S.conds.filter((c) => !c.startsWith('is:')));
  const min = S.data.items.reduce((acc, x) => Math.min(acc, x.order), Infinity);
  const d = tIso();
  const item = {
    id: newId(), text: p.text, tags, due: p.due, high: p.high || S.conds.includes('is:high'), state: 'open', subs: [], note: '',
    order: (isFinite(min) ? min : 0) - 1, created: d, touched: d, closed: null,
  };
  commit({ items: [item].concat(S.data.items) }, { draft: '', acIndex: 0, acOff: false, acKey: null });
}

function moveBy(list, i, dir) {
  const j = i + dir;
  if (j < 0 || j >= list.length) return;
  const rest = list.filter((_, k) => k !== i);
  const order = dir < 0 ? orderBetween(rest[j - 1], rest[j]) : orderBetween(rest[j - 1], rest[j]);
  patchItem(list[i].item.id, { order }, { focusGrip: list[i].item.id });
}
function dropOn(list, i) {
  const id = S.dragId;
  const clear = { armId: null, dragId: null, overKey: null };
  const B = list[i];
  if (!id || !B || B.item.id === id) return set(clear);
  const ai = list.findIndex((D) => D.item.id === id);
  const after = ai >= 0 && ai < i;
  const rest = list.filter((D) => D.item.id !== id);
  const bi = rest.findIndex((D) => D.item.id === B.item.id);
  const order = after ? orderBetween(rest[bi], rest[bi + 1]) : orderBetween(rest[bi - 1], rest[bi]);
  patchItem(id, { order }, clear);
}

function dueView(D, warnDays) {
  const it = D.item;
  if (!it.due) return null;
  const n = D.dueDiff;
  if (!D.open || n > warnDays) return { label: fmt(it.due), cls: 'due' };
  if (n < 0) return { label: -n + 'd late', cls: 'due late' };
  return { label: n === 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + 'd', cls: 'due soon' };
}

const tagPill = (k) => (k.deferred
  ? { label: k.base + ', ' + fmt(k.defer), cls: 'pill deferred', aria: 'Filter by ' + k.base + ', deferred until ' + fmt(k.defer), base: k.base }
  : { label: k.base, cls: 'pill' + (k.sigil === '>' ? ' agenda' : ''), aria: 'Filter by ' + k.base, base: k.base });

function pillsFor(D, hideBase) {
  const pills = [];
  TAG_TYPES.filter((type) => !type.grouped && !type.leading).forEach((type) => {
    D.tags.filter((k) => k.sigil === type.sigil).forEach((k) => {
      if (k.base === hideBase && !k.deferred) return;
      pills.push(tagPill(k));
    });
  });
  return pills;
}

const LEADING = TAG_TYPES.filter((t) => t.leading).map((t) => t.sigil);
// Leaves out tags the view already shows: the active filter's, or all of the type when grouped by it.
// The Deferred group has no headings, so grouping does not apply there.
const leadingTags = (D, deferredRow) => D.tags.filter((k) => LEADING.includes(k.sigil)
  && !S.conds.includes(k.base) && (deferredRow || k.sigil !== S.groupBy));

// One pill for all of an item's agendas; it opens a checklist of every agenda.
function agendaPill(D, hide) {
  const tags = D.tags.filter((k) => k.sigil === '>' && k.name !== hide);
  if (!tags.length) return { label: '>', cls: 'pill agenda-empty', aria: 'Agendas' };
  const live = tags.filter((k) => !k.deferred);
  const lead = live[0] || tags[0];
  const more = tags.length - 1;
  const label = lead.deferred ? lead.base + ', ' + fmt(lead.defer) : lead.base;
  return {
    label: label + (more ? ' +' + more : ''),
    cls: 'pill' + (live.length ? ' agenda' : ' deferred'),
    aria: 'Agendas: ' + tags.map((k) => k.name).join(', '),
  };
}

function AgendaPopup({ it, D, hide, left, set1 }) {
  const known = Object.keys(tagUse(S.data.items)['>']);
  const mine = Object.fromEntries(D.tags.filter((k) => k.sigil === '>').map((k) => [k.name, k]));
  const q = S.agQuery.trim().toLowerCase().replace(/^>/, '');
  const names = [...new Set(known.concat(Object.keys(mine)))]
    .filter((n) => n !== hide && n.startsWith(q))
    .sort();
  const toggle = (name) => {
    const on = !!mine[name];
    set1({ tags: on ? it.tags.filter((s) => tagBase(s) !== '>' + name) : it.tags.concat(['>' + name]) });
  };
  const close = () => set({ agPop: null, agQuery: '' });
  return html`<div class="agpop" role="dialog" aria-label="Agendas" style=${{ left: left + 'px' }}
      onKeyDown=${(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
    <input class="box agq" type="text" aria-label="Find or add agenda" placeholder="Agenda" autocomplete="off" spellcheck="false"
      value=${S.agQuery} ref=${(el) => { refs.agq = el; }}
      onInput=${(e) => set({ agQuery: e.target.value })}
      onKeyDown=${(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        if (names.length) toggle(names[0]);
        else if (NAME_RE.test(q)) toggle(q);
        else return;
        set({ agQuery: '' });
      }} />
    <div class="aglist">
      ${names.map((n) => {
        const k = mine[n];
        return html`<div class="agrow" key=${n}>
          <label class="agcheck">
            <input class="ck" type="checkbox" checked=${!!k} onChange=${() => toggle(n)} />
            <span>${'>' + n}</span>
            ${k && k.deferred && html`<span class="hint">${fmt(k.defer)}</span>`}
          </label>
          <button class="x" aria-label=${'Open >' + n} onClick=${() => { close(); go(['>' + n]); }}>
            <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" class="icon"><path d="M3.5 2 6.5 5 3.5 8"></path></svg>
          </button>
        </div>`;
      })}
      ${!names.length && NAME_RE.test(q) && html`<button class="opt" onClick=${() => { toggle(q); set({ agQuery: '' }); }}>
        <span>${'>' + q}</span><span class="hint">new</span></button>`}
    </div>
  </div>`;
}

// Closes the agenda popup on a click outside it.
document.addEventListener('mousedown', (e) => {
  if (S.agPop && !e.target.closest('.agpop') && !e.target.closest('.agtrigger')) set({ agPop: null, agQuery: '' });
});

const X = (size = 10) => html`<svg aria-hidden="true" width=${size} height=${size} viewBox="0 0 10 10" class="icon"><path d="M2 2l6 6"></path><path d="M8 2l-6 6"></path></svg>`;
const PLUS = html`<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" class="icon"><path d="M6 2v8"></path><path d="M2 6h8"></path></svg>`;
const CHEV = (open) => html`<svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" class=${'icon chev' + (open ? ' open' : '')}><path d="M3.5 2 6.5 5 3.5 8"></path></svg>`;

// Jira link prefix from settings, or null when unset or not an http(s) URL.
const jiraBase = () => {
  const u = ((S.data.settings || {}).jiraUrl || '').trim();
  return /^https?:\/\/\S+$/i.test(u) ? u : null;
};
function TicketKey(word) {
  const base = jiraBase();
  if (!base) return html`<span class="tkey">${word}</span>`;
  const m = /^(.*?)([.,;:)]?)$/.exec(word);
  return html`<a class="tkey link" href=${base + m[1]} target="_blank" rel="noopener noreferrer"
    onClick=${(e) => e.stopPropagation()} onKeyDown=${(e) => e.stopPropagation()}>${m[1]}</a>${m[2]}`;
}

function Settings() {
  const url = (S.data.settings || {}).jiraUrl || '';
  const bad = url.trim() !== '' && !jiraBase();
  return html`<div class="settings">
    <label class="setlabel" for="jira-url">Jira URL</label>
    <input id="jira-url" class="box setinput" type="text" autocomplete="off" spellcheck="false"
      placeholder="https://company.atlassian.net/browse/" value=${url}
      onInput=${(e) => commit({ settings: { ...S.data.settings, jiraUrl: e.target.value } })} />
    ${bad && html`<div class="err">Invalid URL</div>`}
    <div class="meta">v${VERSION}</div>
  </div>`;
}

const TextWithKeys = (text) => textSegments(text).map((s) => (s.key ? TicketKey(s.text) : html`<span>${s.text}</span>`));

// Sub-topic checklist with in-place editing, plus the add line.
function SubList({ it, set1 }) {
  const subs = it.subs || [];
  const addKey = 'subadd:' + it.id;
  const draft = S.subDraftFor === it.id ? S.subDraft : '';
  const saveSub = (si, line) => {
    const p = parseSub(line, T());
    if (!p.text) return set({ subEdit: null, acKey: null });
    set1({ subs: subs.map((y, j) => (j === si ? { ...y, text: p.text, tags: p.tags } : y)) }, { subEdit: null, acKey: null });
  };
  const addSub = () => {
    const p = parseSub(draft, T());
    if (p.text) set1({ subs: subs.concat([{ text: p.text, tags: p.tags, done: false }]) }, { subDraft: '', acKey: null });
  };
  const addApply = (value) => {
    set({ subDraft: replaceLast(draft, value), subDraftFor: it.id, acIndex: 0, acOff: false, acKey: addKey });
    focusLater('subAdd:' + it.id);
  };
  return html`
    ${subs.map((x, si) => {
      const editing = S.subEdit && S.subEdit.id === it.id && S.subEdit.idx === si;
      const startEdit = () => {
        set({ subEdit: { id: it.id, idx: si }, subEditText: serialize({ text: x.text, tags: x.tags || [] }), acKey: null });
        focusLater('subEdit');
      };
      const editApply = (value) => {
        set({ subEditText: replaceLast(S.subEditText, value), acIndex: 0, acOff: false, acKey: 'subedit' });
        focusLater('subEdit');
      };
      const editKeys = acKeys('subedit', () => S.subEditText, 'sub', editApply, () => saveSub(si, S.subEditText));
      return html`<div class="subrow" key=${si}>
        <input class="ck" type="checkbox" checked=${x.done} aria-label=${(x.done ? 'Reopen: ' : 'Done: ') + x.text}
          onChange=${() => set1({ subs: subs.map((y, j) => (j === si ? { ...y, done: !y.done } : y)) })} />
        ${editing
          ? html`<div class="acwrap box subedit"
                onFocusOut=${(e) => { if (!e.currentTarget.contains(e.relatedTarget) && S.subEdit) saveSub(si, S.subEditText); }}>
              <input class="bare" type="text" aria-label="Edit sub-topic" autocomplete="off" value=${S.subEditText}
                ref=${(el) => { if (el) refs.subEdit = el; }}
                onInput=${(e) => set({ subEditText: e.target.value, acKey: 'subedit', acIndex: 0, acOff: false })}
                onKeyDown=${(e) => {
                  const listOpen = acState('subedit', S.subEditText, 'sub').items.length > 0;
                  if (e.key === 'Escape' && !listOpen) { set({ subEdit: null, acKey: null }); return; }
                  editKeys(e);
                }} />
              <${AcDrop} ac=${acVM('subedit', S.subEditText, 'sub', editApply)} />
            </div>`
          : html`<div class=${'subtext' + (x.done ? ' done' : '')} role="button" tabindex="0" aria-label=${'Edit: ' + x.text}
              onClick=${startEdit} onKeyDown=${(e) => { if (e.key === 'Enter') { e.preventDefault(); startEdit(); } }}>${TextWithKeys(x.text)}</div>
            ${(x.tags || []).map((s) => tagPill(tagInfo(s, T()))).map((p) => html`<button class=${p.cls} aria-label=${p.aria} onClick=${() => go([p.base])}>${p.label}</button>`)}`}
        <button class="x" aria-label=${'Remove: ' + x.text} onClick=${() => set1({ subs: subs.filter((_, j) => j !== si) }, { subEdit: null })}>${X()}</button>
      </div>`;
    })}
    <div class="subadd acwrap" onFocusOut=${acBlur}>
      ${PLUS}
      <input class="bare" type="text" aria-label="Add sub-topic" autocomplete="off" placeholder="Add sub-topic"
        value=${draft} ref=${(el) => { if (el) refs['subAdd:' + it.id] = el; }}
        onInput=${(e) => set({ subDraft: e.target.value, subDraftFor: it.id, acKey: addKey, acIndex: 0, acOff: false })}
        onKeyDown=${acKeys(addKey, () => (S.subDraftFor === it.id ? S.subDraft : ''), 'sub', addApply, addSub)} />
      <${AcDrop} ac=${acVM(addKey, draft, 'sub', addApply)} />
    </div>`;
}

function Row({ D, i, list, c, gkey, deferredRow }) {
  const it = D.item;
  const set1 = (patch, ui) => patchItem(it.id, { ...patch, touched: tIso() }, ui);
  // The view's agenda or person tag; the item or one of its open sub-topics has it.
  const deferTag = D.open ? c.deferTag : null;
  const who = deferTag && deferTag.slice(1);
  const inAgenda = !!deferTag && deferTag[0] === '>' && !deferredRow;
  const inPerson = !!deferTag && deferTag[0] === '@' && !deferredRow;
  const expanded = S.expandedId === it.id;
  const deferOpen = (inAgenda || inPerson) && S.deferId === it.id;
  const isDone = !D.open;
  const canMove = c.manual && !deferredRow && !isDone;
  const key = gkey + ':' + it.id;
  const base = serialize(it);
  const editText = expanded && S.editBase === base ? S.editText : base;
  const due = dueView(D, CONFIG.warnDays);
  const subs = it.subs || [];
  const subsDone = subs.filter((x) => x.done).length;
  const subsShown = !expanded && subs.length > 0 && (S.subsOpen[it.id] ?? S.allSubs);
  const hideAgenda = deferTag && deferTag[0] === '>' ? who : null;
  const ag = agendaPill(D, hideAgenda);
  const agOpen = !!S.agPop && S.agPop.key === gkey + ':' + it.id;

  // Sets (or clears) the return date on that tag, on the item and its open sub-topics.
  const datedTags = (tags, dateIso) => tags.map((s) => (tagBase(s) === deferTag ? tagStr({ ...parseTag(s), defer: dateIso }) : s));
  const deferPatch = (dateIso) => ({
    tags: datedTags(it.tags, dateIso),
    subs: subs.map((x) => (x.done ? x : { ...x, tags: datedTags(x.tags || [], dateIso) })),
  });
  const deferTo = (dateIso) => set1(deferPatch(dateIso), { deferId: null });
  // Adds a line to the note, once.
  const noted = (line) => {
    const lines = it.note ? it.note.split('\n') : [];
    return lines.includes(line) ? it.note : lines.concat([line]).join('\n');
  };
  const doneUntil = (dateIso) => set1({
    ...deferPatch(dateIso),
    note: noted('Done for now (' + who + '), ' + fmt(tIso())),
  }, { deferId: null });
  const pickDefer = inPerson ? doneUntil : deferTo;
  const saveEdit = () => {
    const p = parseLine(editText, T());
    if (!p.text) return;
    set1({ text: p.text, tags: p.tags, due: p.due, high: p.high }, { acKey: null });
  };
  const editApply = (value) => {
    const cur = S.editBase === base ? S.editText : base;
    set({ editText: replaceLast(cur, value), editBase: base, acIndex: 0, acOff: false, acKey: 'edit' });
    focusLater('edit');
  };
  const editAc = expanded ? acVM('edit', editText, 'entry', editApply) : { open: false };
  const toggleOpen = () => set({ expandedId: expanded ? null : it.id, editBase: null, subDraft: '', subEdit: null, acKey: null, calMonth: null });

  const pills = pillsFor(D, deferTag);
  // Set aside through sub-topics only: show the first return date, which the item has no pill for.
  if (deferTag && deferredRow && !D.tags.some((k) => k.base === deferTag)) {
    pills.unshift(tagPill(usesOf(D, deferTag).reduce((a, b) => (b.defer < a.defer ? b : a))));
  }

  let shadow = '';
  if (canMove && S.dragId && S.dragId !== it.id && S.overKey === key) {
    const ai = list.findIndex((x) => x.item.id === S.dragId);
    shadow = ai >= 0 && ai < i ? ' drop-below' : ' drop-above';
  }

  const row = html`<div class=${'row' + shadow + (S.dragId === it.id ? ' dragging' : '')}
      draggable=${canMove && S.armId === it.id}
      onDragStart=${(e) => {
        if (!canMove || S.armId !== it.id) { e.preventDefault(); return; }
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', it.id);
        setTimeout(() => set({ dragId: it.id }), 0);
      }}
      onDragOver=${(e) => {
        if (!S.dragId || !canMove) return;
        e.preventDefault();
        if (S.overKey !== key) set({ overKey: key });
      }}
      onDrop=${(e) => { e.preventDefault(); dropOn(list, i); }}
      onDragEnd=${() => set({ armId: null, dragId: null, overKey: null })}>
    ${canMove
      ? html`<button class="grip" aria-label="Reorder" ref=${(el) => { refs.grips[it.id] = el; }}
          onMouseDown=${() => set({ armId: it.id })} onMouseUp=${() => set({ armId: null })}
          onKeyDown=${(e) => {
            if (e.key === 'ArrowUp') { e.preventDefault(); moveBy(list, i, -1); }
            else if (e.key === 'ArrowDown') { e.preventDefault(); moveBy(list, i, 1); }
          }}>
          <svg aria-hidden="true" width="8" height="14" viewBox="0 0 8 14" class="dots"><circle cx="2" cy="2" r="1.2"></circle><circle cx="6" cy="2" r="1.2"></circle><circle cx="2" cy="7" r="1.2"></circle><circle cx="6" cy="7" r="1.2"></circle><circle cx="2" cy="12" r="1.2"></circle><circle cx="6" cy="12" r="1.2"></circle></svg>
        </button>`
      : html`<span class="nogrip"></span>`}
    <input class="ck" type="checkbox" checked=${isDone} aria-label=${(isDone ? 'Reopen: ' : 'Done: ') + it.text}
      onChange=${() => (isDone
        ? set1({ state: 'open', closed: null })
        : set1({ state: 'done', closed: tIso() }, { deferId: null }))} />
    <button class=${'flag' + (it.high ? ' on' : '')} aria-pressed=${!!it.high} aria-label=${'High priority: ' + it.text}
      title=${it.high ? 'Remove high priority' : 'High priority'} onClick=${() => set1({ high: !it.high })}>
      <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" class="icon"><path d="M3.5 12.5V2"></path><path class="cloth" d="M3.5 2.2h7.5l-2 2.6 2 2.6H3.5"></path></svg>
    </button>
    ${leadingTags(D, deferredRow).map((k) => html`<button class="area" title=${k.base} aria-label=${'Filter by ' + k.base} onClick=${() => go([k.base])}>${k.base}</button>`)}
    <div class=${'ttl' + (isDone ? ' done' : '') + (expanded ? ' expanded' : '')} role="button" tabindex="0" aria-expanded=${expanded}
      onClick=${toggleOpen} onKeyDown=${(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleOpen(); } }}>
      ${TextWithKeys(it.text)}
    </div>
    ${it.note && html`<svg role="img" aria-label="Has notes" width="12" height="12" viewBox="0 0 12 12" class="icon note"><path d="M2 3h8"></path><path d="M2 6h8"></path><path d="M2 9h5"></path></svg>`}
    ${subs.length > 0 && html`<button class=${'subcount' + (subsShown ? ' on' : '')} aria-pressed=${subsShown}
      aria-label=${subsDone + ' of ' + subs.length + ' sub-topics done'}
      onClick=${() => set({ subsOpen: { ...S.subsOpen, [it.id]: !subsShown } })}>${subsDone}/${subs.length}</button>`}
    <div class="tags">
      <button class=${ag.cls + ' agtrigger'} aria-label=${ag.aria} aria-expanded=${agOpen} aria-haspopup="dialog"
        onClick=${(e) => {
          if (agOpen) return set({ agPop: null, agQuery: '' });
          const rowEl = e.currentTarget.closest('.row');
          const left = Math.max(8, Math.min(e.currentTarget.getBoundingClientRect().left - rowEl.getBoundingClientRect().left, rowEl.clientWidth - 248));
          set({ agPop: { key, left }, agQuery: '' });
          focusLater('agq');
        }}>${ag.label}</button>
      ${pills.map((p) => html`<button class=${p.cls} aria-label=${p.aria} onClick=${() => go([p.base])}>${p.label}</button>`)}
      ${inAgenda && html`
        <button class="gh" onClick=${() => {
          set1({
            tags: it.tags.filter((s) => tagBase(s) !== deferTag),
            note: noted('Discussed with ' + who + ', ' + fmt(tIso())),
          }, { deferId: null });
        }}>Discussed</button>
        <button class="gh" aria-expanded=${deferOpen} onClick=${() => set({ deferId: deferOpen ? null : it.id })}>Defer</button>`}
      ${inPerson && html`<span class="split">
        <button class="gh" title="Back tomorrow" onClick=${() => doneUntil(iso(plus(T(), 1)))}>Done for now</button>
        <button class="gh" aria-label="Done for now until" title="Done for now until" aria-expanded=${deferOpen}
          onClick=${() => set({ deferId: deferOpen ? null : it.id })}>
          <svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" class="icon"><path d="M2 3.5 5 6.5 8 3.5"></path></svg>
        </button></span>`}
      ${deferTag && deferredRow && html`<button class="gh" onClick=${() => deferTo(null)}>Bring back</button>`}
      ${c.staleView && D.stale && html`<span class="meta">${D.age}d</span><button class="gh" onClick=${() => set1({})}>Keep</button>`}
      ${due && html`<span class=${due.cls}>${due.label}</span>`}
    </div>
    ${agOpen && html`<${AgendaPopup} it=${it} D=${D} hide=${hideAgenda} left=${S.agPop.left} set1=${set1} />`}
  </div>`;

  const deferRow = deferOpen && html`<div class="deferrow" role="group" aria-label=${inPerson ? 'Done for now until' : 'Defer'}>
    ${inPerson && html`<span class="hint">Done for now, back in</span>`}
    ${[[1, '1 day'], [3, '3 days'], [7, '1 week']].map(([n, label]) =>
      html`<button class="gh" onClick=${() => pickDefer(iso(plus(T(), n)))}>${label}</button>`)}
    <input class="sel" type="date" aria-label=${inPerson ? 'Done for now until date' : 'Defer until date'} onChange=${(e) => e.target.value && pickDefer(e.target.value)} />
  </div>`;

  const open = expanded && html`<div class="openitem">
    <${SubList} it=${it} set1=${set1} />
    <textarea class="box notes" aria-label="Notes" placeholder="Notes" rows="2" value=${it.note}
      onInput=${(e) => set1({ note: e.target.value })}></textarea>
    <div class="editline">
      <div class="acwrap box" onFocusOut=${acBlur}>
        <input class="bare" type="text" aria-label="Edit item" autocomplete="off" value=${editText}
          ref=${(el) => { refs.edit = el; }}
          onInput=${(e) => set({ editText: e.target.value, editBase: base, acKey: 'edit', acIndex: 0, acOff: false })}
          onKeyDown=${acKeys('edit', () => (S.editBase === base ? S.editText : base), 'entry', editApply, saveEdit)} />
        <${AcDrop} ac=${editAc} />
      </div>
      <button class="gh tall" disabled=${editText === base} onClick=${saveEdit}>Save</button>
      <button class="x big" aria-label="Delete item"
        onClick=${() => commit({ items: S.data.items.filter((x) => x.id !== it.id) }, { expandedId: null, deferId: null })}>
        <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" class="icon"><path d="M2.5 4h9"></path><path d="M5.5 4V2.5h3V4"></path><path d="M3.5 4l.6 7.5h5.8L10.5 4"></path></svg>
      </button>
    </div>
  </div>`;

  const subsOnly = subsShown && html`<div class="openitem subsonly"><${SubList} it=${it} set1=${set1} /></div>`;

  return html`${row}${deferRow}${open}${subsOnly}`;
}

// ---------- calendar ----------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
// First day of the week from the browser locale (0 = Sunday), Sunday if unknown.
const WEEK_START = (() => {
  try {
    const loc = new Intl.Locale(navigator.language);
    const info = loc.getWeekInfo ? loc.getWeekInfo() : loc.weekInfo;
    return info && info.firstDay ? info.firstDay % 7 : 0;
  } catch (e) {
    return 0;
  }
})();

function Calendar() {
  const todayIso = tIso();
  const open = S.expandedId && S.data.items.find((x) => x.id === S.expandedId);
  const mark = open && open.due ? open.due : null;
  const ym = S.calMonth || (mark || todayIso).slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const first = new Date(y, m - 1, 1);
  const lead = (first.getDay() - WEEK_START + 7) % 7;
  const days = new Date(y, m, 0).getDate();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(null);
  for (let d = 1; d <= days; d++) cells.push(iso(new Date(y, m - 1, d)));
  const shift = (n) => {
    const d = new Date(y, m - 1 + n, 1);
    set({ calMonth: iso(d).slice(0, 7) });
  };
  const order = [0, 1, 2, 3, 4, 5, 6].map((i) => (i + WEEK_START) % 7);
  return html`<div class="cal">
    <div class="calhead">
      <button class="x" aria-label="Previous month" onClick=${() => shift(-1)}><svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" class="icon"><path d="M6.5 2 3.5 5 6.5 8"></path></svg></button>
      <button class="calmonth" aria-label=${'Show current month'} onClick=${() => set({ calMonth: null })}>${MONTH_NAMES[m - 1]} ${y}</button>
      <button class="x" aria-label="Next month" onClick=${() => shift(1)}><svg aria-hidden="true" width="10" height="10" viewBox="0 0 10 10" class="icon"><path d="M3.5 2 6.5 5 3.5 8"></path></svg></button>
    </div>
    <div class="calgrid" role="grid" aria-label=${MONTH_NAMES[m - 1] + ' ' + y}>
      ${order.map((i) => html`<span class="calwd" aria-hidden="true">${DAY_LETTERS[i]}</span>`)}
      ${cells.map((d) => (d
        ? html`<span role="gridcell" class=${'calday' + (d === todayIso ? ' today' : '') + (d === mark ? ' mark' : '')}
            aria-label=${DAY_NAMES[new Date(y, m - 1, +d.slice(8)).getDay()] + ' ' + fmt(d)} aria-current=${d === todayIso ? 'date' : null}>${+d.slice(8)}</span>`
        : html`<span></span>`))}
    </div>
  </div>`;
}

// ---------- sidebar ----------

const byPos = (a, b) => a.pos - b.pos;
function topEntries(data) {
  return data.folders.map((f) => ({ kind: 'folder', id: f.id, pos: f.pos }))
    .concat(data.filters.filter((f) => !f.folder).map((f) => ({ kind: 'filter', id: f.id, pos: f.pos })))
    .sort(byPos);
}
const folderEntries = (data, fid) =>
  data.filters.filter((f) => f.folder === fid).sort(byPos).map((f) => ({ kind: 'filter', id: f.id }));

// Writes positions for one container (top level or a folder) from an ordered entry list.
function applyOrder(data, entries, folder) {
  const pos = {};
  entries.forEach((e, i) => { pos[e.kind + e.id] = i; });
  return {
    filters: data.filters.map((f) => (pos['filter' + f.id] !== undefined ? { ...f, pos: pos['filter' + f.id], folder } : f)),
    folders: data.folders.map((f) => (pos['folder' + f.id] !== undefined ? { ...f, pos: pos['folder' + f.id] } : f)),
  };
}
const maxPos = (data) => Math.max(-1, ...data.filters.map((f) => f.pos), ...data.folders.map((f) => f.pos));

function sideDrop() {
  const d = S.side;
  set({ side: null });
  if (!d || !d.over) return;
  const { over, where } = d;
  const data = S.data;
  if (d.kind === 'filter' && over.kind === 'folder' && where === 'into') {
    const list = folderEntries(data, over.id).filter((e) => e.id !== d.id).concat([{ kind: 'filter', id: d.id }]);
    const next = applyOrder(data, list, over.id);
    next.folders = next.folders.map((f) => (f.id === over.id ? { ...f, collapsed: false } : f));
    return commit(next);
  }
  if (over.kind === 'end') {
    const list = topEntries(data).filter((e) => !(e.kind === d.kind && e.id === d.id)).concat([{ kind: d.kind, id: d.id }]);
    return commit(applyOrder(data, list, null));
  }
  if (over.kind === d.kind && over.id === d.id) return;
  const container = over.kind === 'filter' ? (data.filters.find((f) => f.id === over.id) || {}).folder || null : null;
  if (d.kind === 'folder' && container) return;
  const list = (container ? folderEntries(data, container) : topEntries(data)).filter((e) => !(e.kind === d.kind && e.id === d.id));
  let idx = list.findIndex((e) => e.kind === over.kind && e.id === over.id);
  if (idx < 0) return;
  if (where === 'after') idx += 1;
  list.splice(idx, 0, { kind: d.kind, id: d.id });
  commit(applyOrder(data, list, container));
}

function sideDnD(kind, id, target) {
  return {
    draggable: S.editingFolder !== id,
    onDragStart: (e) => {
      e.stopPropagation();
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', kind + ':' + id);
      set({ side: { kind, id, over: null, where: null } });
    },
    onDragOver: (e) => {
      const d = S.side;
      if (!d) return;
      if (d.kind === 'folder' && target.kind === 'filter' && target.inFolder) return;
      e.preventDefault();
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      const y = (e.clientY - r.top) / r.height;
      let where = y < 0.5 ? 'before' : 'after';
      if (d.kind === 'filter' && target.kind === 'folder' && y > 0.25 && y < 0.75) where = 'into';
      if (!d.over || d.over.id !== target.id || d.over.kind !== target.kind || d.where !== where) {
        set({ side: { ...d, over: target, where } });
      }
    },
    onDrop: (e) => { e.preventDefault(); e.stopPropagation(); sideDrop(); },
    onDragEnd: () => set({ side: null }),
  };
}
const dropCls = (kind, id) => {
  const d = S.side;
  if (!d || !d.over || d.over.kind !== kind || d.over.id !== id) return '';
  return ' drop-' + d.where;
};

function NavRow({ label, conds, saved, alert, all, words, fkey, dnd, inFolder }) {
  const on = !words.length && filterKey(conds) === fkey;
  const n = countFor(all, conds);
  return html`<div class=${'srow' + (on ? ' on' : '') + (inFolder ? ' infolder' : '') + (saved ? dropCls('filter', saved.id) : '')} ...${dnd || {}}>
    <button class="sb" aria-pressed=${on} onClick=${() => go(conds.slice())}>
      <span class="sbl">${label}</span>
      <span class=${'count' + (n && alert ? ' ' + alert : '')}>${n || ''}</span>
    </button>
    ${on && saved && html`<button class="x" aria-label=${'Remove ' + label} onClick=${() => commit({ filters: S.data.filters.filter((f) => f.id !== saved.id) })}>${X()}</button>`}
  </div>`;
}

function selectFolderName() {
  setTimeout(() => {
    const el = document.querySelector('.folderinput');
    if (el) {
      el.focus();
      el.select();
    }
  }, 0);
}

function FolderRow({ f }) {
  const editing = S.editingFolder === f.id;
  const finish = (keep) => {
    const name = S.folderDraft.trim();
    if (keep && name) commit({ folders: S.data.folders.map((x) => (x.id === f.id ? { ...x, name } : x)) }, { editingFolder: null });
    else set({ editingFolder: null });
  };
  return html`<div class=${'srow folder' + dropCls('folder', f.id)} ...${sideDnD('folder', f.id, { kind: 'folder', id: f.id })}>
    <button class="x chevbtn" aria-label=${(f.collapsed ? 'Expand ' : 'Collapse ') + f.name} aria-expanded=${!f.collapsed}
      onClick=${() => commit({ folders: S.data.folders.map((x) => (x.id === f.id ? { ...x, collapsed: !x.collapsed } : x)) })}>${CHEV(!f.collapsed)}</button>
    ${editing
      ? html`<input class="folderinput" type="text" aria-label="Folder name" value=${S.folderDraft}
          onInput=${(e) => set({ folderDraft: e.target.value })}
          onKeyDown=${(e) => { if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); }}
          onBlur=${() => finish(true)} />`
      : html`<span class="foldername" onDblClick=${() => { set({ editingFolder: f.id, folderDraft: f.name }); selectFolderName(); }}>${f.name}</span>`}
    <button class="x hoverx" aria-label=${'Remove folder ' + f.name} onClick=${() => {
      const top = topEntries(S.data);
      const idx = top.findIndex((e) => e.kind === 'folder' && e.id === f.id);
      const list = top.slice(0, idx).concat(folderEntries(S.data, f.id), top.slice(idx + 1));
      const next = applyOrder({ ...S.data, folders: S.data.folders.filter((x) => x.id !== f.id) }, list, null);
      commit(next);
    }}>${X()}</button>
  </div>`;
}

function Sidebar({ all, words, fkey, savedMatch }) {
  const data = S.data;
  const filterById = Object.fromEntries(data.filters.map((f) => [f.id, f]));
  const folderById = Object.fromEntries(data.folders.map((f) => [f.id, f]));
  const savedRow = (f, inFolder) => html`<${NavRow} key=${f.id} label=${f.name} conds=${f.conds} saved=${f} all=${all} words=${words} fkey=${fkey}
    inFolder=${inFolder} dnd=${sideDnD('filter', f.id, { kind: 'filter', id: f.id, inFolder })} />`;
  const canSave = S.conds.length > 0 && !savedMatch && !words.length;
  const importRef = (el) => { refs.importInput = el; };

  return html`<nav class="side" aria-label="Filters">
    <div class="sgroup">
      <${NavRow} label="All open" conds=${[]} all=${all} words=${words} fkey=${fkey} />
      ${topEntries(data).map((e) => {
        if (e.kind === 'filter') return savedRow(filterById[e.id], false);
        const f = folderById[e.id];
        return html`<${FolderRow} key=${'f' + f.id} f=${f} />
          ${!f.collapsed && folderEntries(data, f.id).map((x) => savedRow(filterById[x.id], true))}`;
      })}
      <div class=${'endzone' + dropCls('end', 'end')}
        onDragOver=${(e) => { if (S.side) { e.preventDefault(); if (!S.side.over || S.side.over.kind !== 'end') set({ side: { ...S.side, over: { kind: 'end', id: 'end' }, where: 'before' } }); } }}
        onDrop=${(e) => { e.preventDefault(); sideDrop(); }}></div>
      <button class="sb action" disabled=${!canSave} onClick=${() => commit({
        filters: data.filters.concat([{ id: newId(), name: autoName(S.conds), conds: S.conds.slice(), folder: null, pos: maxPos(data) + 1 }]),
      })}>${PLUS}Save filter</button>
      <button class="sb action" onClick=${() => {
        const id = newId();
        commit({ folders: data.folders.concat([{ id, name: 'New folder', pos: maxPos(data) + 1, collapsed: false }]) },
          { editingFolder: id, folderDraft: 'New folder' });
        selectFolderName();
      }}>${PLUS}New folder</button>
    </div>
    <div class="sgroup">
      <${NavRow} label="Overdue" conds=${['is:overdue']} alert="late" all=${all} words=${words} fkey=${fkey} />
      <${NavRow} label="Stale" conds=${['is:stale']} alert="soon" all=${all} words=${words} fkey=${fkey} />
    </div>
    <div class="sfoot">
      ${S.showSettings && html`<${Settings} />`}
      ${S.saveError && html`<div class="err">${S.saveError}</div>`}
      ${S.importError && html`<div class="err">${S.importError}</div>`}
      <${Calendar} />
      <div class="io">
        <button class="gh" onClick=${() => {
          const d = tIso();
          store.exportFile(S.data, d);
          commit({ lastExport: d });
        }}>Export</button>
        <button class="gh" onClick=${() => refs.importInput && refs.importInput.click()}>Import</button>
        <span class="meta">${S.data.lastExport ? fmt(S.data.lastExport) : ''}</span>
        <button class=${'x gear' + (S.showSettings ? ' on' : '')} aria-label="Settings" aria-expanded=${!!S.showSettings}
          onClick=${() => set({ showSettings: !S.showSettings })}>
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 14 14" class="icon"><circle cx="7" cy="7" r="2"></circle><path d="M7 1.5v1.6M7 10.9v1.6M1.5 7h1.6M10.9 7h1.6M3.1 3.1l1.1 1.1M9.8 9.8l1.1 1.1M3.1 10.9l1.1-1.1M9.8 4.2l1.1-1.1"></path></svg>
        </button>
        <input type="file" accept="application/json,.json" hidden ref=${importRef} onChange=${async (e) => {
          const file = e.target.files[0];
          e.target.value = '';
          if (!file) return;
          try {
            const data = await store.importFile(file);
            if (!window.confirm('Replace all data with ' + file.name + '?')) return;
            S.data = data;
            const err = store.save(S.data);
            set({ conds: [], groupBy: '', sort: 'manual', fDraft: '', expandedId: null, importError: null, saveError: err ? 'Not saved' : null });
          } catch (err) {
            set({ importError: 'Import failed' });
          }
        }} />
      </div>
    </div>
  </nav>`;
}

// ---------- main ----------

function App() {
  const t = T();
  const all = S.data.items.map((it) => derive(it, t));
  const words = freeWords(S.fDraft);
  const { main, deferred, deferTag } = runView(all, S.conds, words, S.sort);
  const wantsDone = S.conds.includes('is:done');
  const c = { deferTag, staleView: S.conds.includes('is:stale'), manual: !wantsDone && S.sort === 'manual' };
  const fkey = filterKey(S.conds);
  const savedMatch = words.length ? null : S.data.filters.find((f) => filterKey(f.conds) === fkey) || null;

  const capApply = (value) => {
    set({ draft: replaceLast(S.draft, value), acIndex: 0, acOff: false, acKey: 'cap' });
    focusLater('cap');
  };
  const addCond = (cond) => {
    const has = S.conds.includes(cond);
    set({ conds: has ? S.conds : S.conds.concat([cond]), expandedId: null, deferId: null, showDeferred: false });
  };
  const filApply = (value) => {
    const cond = parseCond(value);
    if (!cond) return;
    addCond(cond);
    set({ fDraft: S.fDraft.replace(/\S+$/, ''), acIndex: 0, acOff: false });
    focusLater('fil');
  };
  // Enter in the filter box turns any typed condition tokens into conditions.
  const filEnter = () => {
    const keep = [];
    const add = [];
    S.fDraft.split(/\s+/).filter(Boolean).forEach((w) => {
      const cond = parseCond(w);
      if (cond) add.push(cond);
      else keep.push(w);
    });
    if (!add.length) return;
    set({ conds: [...new Set(S.conds.concat(add))], fDraft: keep.join(' '), expandedId: null, deferId: null, showDeferred: false });
  };

  const groups = groupBy(main, S.groupBy);
  const cap = acVM('cap', S.draft, 'entry', capApply);
  const fil = acVM('fil', S.fDraft, 'filter', filApply);

  return html`<div class="app">
    ${!S.sideHidden && html`<${Sidebar} all=${all} words=${words} fkey=${fkey} savedMatch=${savedMatch} />`}
    <main class="main">
      <header class="head">
        <button class="x sidetoggle" aria-label=${S.sideHidden ? 'Show sidebar' : 'Hide sidebar'} title=${S.sideHidden ? 'Show sidebar' : 'Hide sidebar'}
          aria-expanded=${!S.sideHidden} onClick=${() => set({ sideHidden: !S.sideHidden })}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" class="icon"><rect x="2" y="3" width="12" height="10" rx="1.5"></rect><path d="M6 3v10"></path></svg>
        </button>
        ${S.sideHidden && S.saveError && html`<span class="err">${S.saveError}</span>`}
        <h1>${savedMatch ? savedMatch.name : S.conds.length ? autoName(S.conds) : 'All open'}</h1>
        <span class="meta">${main.length}</span>
        <div class="acwrap box filterbox" onFocusOut=${acBlur}>
          ${S.conds.map((cond, i) => html`<span class="ftok">${cond}<button class="x" aria-label=${'Remove ' + cond}
            onClick=${() => set({ conds: S.conds.filter((_, j) => j !== i), expandedId: null, deferId: null, showDeferred: false })}>${X(8)}</button></span>`)}
          <input class="bare" type="text" aria-label="Filter" autocomplete="off" placeholder="Filter" value=${S.fDraft}
            ref=${(el) => { refs.fil = el; }}
            onInput=${(e) => set({ fDraft: e.target.value, acKey: 'fil', acIndex: 0, acOff: false })}
            onKeyDown=${acKeys('fil', () => S.fDraft, 'filter', filApply, filEnter, () => {
              if (S.conds.length) set({ conds: S.conds.slice(0, -1), expandedId: null, deferId: null, showDeferred: false });
            })} />
          ${(S.conds.length > 0 || S.fDraft !== '') && html`<button class="x" aria-label="Clear filter" onClick=${() => go([])}>${X()}</button>`}
          <${AcDrop} ac=${fil} />
        </div>
        <button class=${'gh iconbtn' + (S.allSubs ? ' on' : '')} aria-pressed=${S.allSubs}
          aria-label=${S.allSubs ? 'Hide sub-topics' : 'Show sub-topics'} title=${S.allSubs ? 'Hide sub-topics' : 'Show sub-topics'}
          onClick=${() => set({ allSubs: !S.allSubs, subsOpen: {} })}>
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16" class="icon"><path d="M2 3.5h.01M5 3.5h9M5 8h.01M8 8h6M8 12.5h.01M11 12.5h3"></path></svg>
        </button>
        <select class="sel" aria-label="Group by" value=${S.groupBy} onChange=${(e) => setView({ groupBy: e.target.value })}>
          <option value="">No grouping</option>
          ${TAG_TYPES.map((tt) => html`<option value=${tt.sigil}>By ${tt.label}</option>`)}
        </select>
        <select class="sel" aria-label="Order" value=${S.sort} onChange=${(e) => setView({ sort: e.target.value })}>
          <option value="manual">Manual</option>
          <option value="due">Due date</option>
          <option value="priority">Priority</option>
        </select>
      </header>

      <div class="cap acwrap" onFocusOut=${acBlur}>
        ${PLUS}
        <input class="bare" type="text" aria-label="Add item" autocomplete="off" placeholder="Add item   ~area @person #topic >agenda !date"
          value=${S.draft} ref=${(el) => { refs.cap = el; }}
          onInput=${(e) => set({ draft: e.target.value, acKey: 'cap', acIndex: 0, acOff: false })}
          onKeyDown=${acKeys('cap', () => S.draft, 'entry', capApply, addItem)} />
        <${AcDrop} ac=${cap} cls="capdrop" />
      </div>

      <div class="list">
        ${groups.map((g, gi) => html`
          ${g.title && html`<h2 class="ghead">${g.title}<span class="meta">${g.list.length}</span></h2>`}
          ${g.list.map((D, i) => html`<${Row} key=${gi + ':' + D.item.id} D=${D} i=${i} list=${g.list} c=${c} gkey=${gi} deferredRow=${false} />`)}
        `)}
        ${deferred.length > 0 && html`
          <button class="grp" aria-expanded=${S.showDeferred} onClick=${() => set({ showDeferred: !S.showDeferred })}>
            ${CHEV(S.showDeferred)}${TAG_TYPES.find((tt) => tt.sigil === deferTag[0]).aside}<span class="meta">${deferred.length}</span>
          </button>
          ${S.showDeferred && deferred.map((D, i) => html`<${Row} key=${'d:' + D.item.id} D=${D} i=${i} list=${deferred} c=${c} gkey="d" deferredRow=${true} />`)}
        `}
        ${main.length === 0 && html`<p class="empty">No items</p>`}
      </div>
    </main>
  </div>`;
}

const root = document.getElementById('app');
function draw() {
  render(html`<${App} />`, root);
  if (S.focusGrip) {
    const el = refs.grips[S.focusGrip];
    S.focusGrip = null;
    if (el) el.focus();
  }
}
draw();
store.requestPersistence();

// Re-render when the day changes so deferred entries return and due labels move on.
let shownDay = tIso();
const tick = () => {
  if (tIso() !== shownDay) {
    shownDay = tIso();
    draw();
  }
};
setInterval(tick, 60000);
window.addEventListener('focus', tick);
// Another tab saved: pick up its data.
window.addEventListener('storage', (e) => {
  if (e.key === CONFIG.storageKey) set({ data: store.load() });
});
