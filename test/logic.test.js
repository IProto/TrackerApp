import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseLine, parseSub, serialize, mergeTags, textSegments } from '../js/parse.js';
import { resolveDate, iso, plus } from '../js/dates.js';
import { derive, pass, countFor, runView, groupBy, parseCond, orderBetween, deferTagOf, tagUse } from '../js/filter.js';

// Monday 2026-11-30
const T = new Date(2026, 10, 30);
const d = (n) => iso(plus(T, n));

const item = (over) => ({
  id: 'x', text: 't', tags: [], due: null, state: 'open', subs: [], note: '',
  order: 0, created: d(0), touched: d(0), closed: null, ...over,
});

test('capture line with tags and weekday due', () => {
  const p = parseLine('Chase vendor. @sam >john !fri', T);
  assert.equal(p.text, 'Chase vendor');
  assert.deepEqual(p.tags, ['@sam', '>john']);
  assert.equal(p.due, '2026-12-04');
});

test('token between words leaves its word', () => {
  const p = parseLine('ask @Sam about it', T);
  assert.equal(p.text, 'ask sam about it');
  assert.deepEqual(p.tags, ['@sam']);
});

test('without a period every tag keeps its word', () => {
  let p = parseLine('#foobar do the thing for @person soon', T);
  assert.deepEqual([p.text, p.tags], ['foobar do the thing for person soon', ['#foobar', '@person']]);
  p = parseLine('do the thing for @person', T);
  assert.deepEqual([p.text, p.tags], ['do the thing for person', ['@person']]);
  p = parseLine('Chase vendor @sam >john:+1w !fri', T);
  assert.deepEqual([p.text, p.tags, p.due], ['Chase vendor sam john Dec 4', ['@sam', '>john:2026-12-07'], '2026-12-04']);
  p = parseLine('Did the thing. @sam to check it', T);
  assert.deepEqual([p.text, p.tags], ['Did the thing. sam to check it', ['@sam']]);
  // saving the edit line unchanged leaves the item alone
  const line = serialize(item(p));
  assert.equal(line, 'Did the thing. sam to check it. @sam');
  assert.deepEqual([parseLine(line, T).text, parseLine(line, T).tags], [p.text, p.tags]);
});

test('only tokens gives empty text', () => {
  for (const l of ['@sam >john', '@john.', '. @sam', '!fri']) assert.equal(parseLine(l, T).text, '');
});

test('deferred agenda tag and date forms', () => {
  assert.deepEqual(parseLine('x >john:+1w', T).tags, ['>john:2026-12-07']);
  assert.equal(resolveDate('today', T), '2026-11-30');
  assert.equal(resolveDate('tomorrow', T), '2026-12-01');
  assert.equal(resolveDate('mon', T), '2026-12-07');
  assert.equal(resolveDate('+3d', T), '2026-12-03');
  assert.equal(resolveDate('+2w', T), '2026-12-14');
  assert.equal(resolveDate('2026-02-30', T), null);
});

test('ticket keys stay in text', () => {
  assert.equal(parseLine('Fix PROJ-123 now. #x', T).text, 'Fix PROJ-123 now');
  assert.deepEqual(textSegments('Fix PROJ-123 now').map((s) => s.key), [false, true, false]);
});

test('edit round trip drops a removed tag', () => {
  const it = item({ text: 'Chase vendor', tags: ['@sam', '>john'], due: '2026-12-04' });
  const line = serialize(it);
  assert.equal(line, 'Chase vendor. @sam >john !2026-12-04');
  const p = parseLine(line.replace(' @sam', ''), T);
  assert.deepEqual([p.text, p.tags, p.due], ['Chase vendor', ['>john'], '2026-12-04']);
});

test('text before a period keeps tag words', () => {
  let p = parseLine('ABC-1234 being worked on by @john.', T);
  assert.deepEqual([p.text, p.tags], ['ABC-1234 being worked on by john', ['@john']]);
  p = parseLine('ABC-1234 being worked on by @john. #platform !fri', T);
  assert.deepEqual([p.text, p.tags, p.due], ['ABC-1234 being worked on by john', ['@john', '#platform'], '2026-12-04']);
  p = parseLine('Ask @sam, then @dana about it. >john', T);
  assert.deepEqual([p.text, p.tags], ['Ask sam, then dana about it', ['@sam', '@dana', '>john']]);
});

test('a period mid-text is not a separator', () => {
  const p = parseLine('Call J. Smith about it @sam', T);
  assert.deepEqual([p.text, p.tags], ['Call J. Smith about it sam', ['@sam']]);
});

test('period form round-trips through the edit line', () => {
  const p = parseLine('worked on by @john. #platform', T);
  const again = parseLine(serialize(item(p)), T);
  assert.deepEqual([again.text, again.tags], [p.text, p.tags]);
  assert.equal(serialize(item({ text: 'No tags' })), 'No tags');
});

test('mergeTags adds filter tags without duplicates', () => {
  assert.deepEqual(mergeTags(['>john'], ['>john', '#platform']), ['>john', '#platform']);
});

test('agenda deferral belongs to one agenda', () => {
  const D = derive(item({ tags: ['>john:' + d(7), '>dana'] }), T);
  const john = runView([D], ['>john'], [], 'manual');
  const dana = runView([D], ['>dana'], [], 'manual');
  assert.equal(john.main.length, 0);
  assert.equal(john.deferred.length, 1);
  assert.equal(dana.main.length, 1);
  assert.equal(countFor([D], ['>john']), 0);
  // returns when the date arrives
  const later = derive(D.item, plus(T, 7));
  assert.equal(runView([later], ['>john'], [], 'manual').main.length, 1);
});

test('a person tag can be done for now, in that person\'s filter only', () => {
  const it = item({ tags: ['@evan:' + d(1), '@sam'], subs: [{ text: 'a', tags: ['@evan:' + d(1)], done: false }], touched: d(-20) });
  const D = derive(it, T);
  const evan = runView([D], ['@evan'], [], 'manual');
  assert.deepEqual([evan.main.length, evan.deferred.length, evan.deferTag], [0, 1, '@evan']);
  assert.equal(countFor([D], ['@evan']), 0);
  assert.equal(countFor([D], ['@sam']), 1);
  assert.equal(countFor([D], []), 1);
  assert.ok(!D.stale);
  // back the next day
  assert.equal(countFor([derive(it, plus(T, 1))], ['@evan']), 1);
  // a filter for an agenda goes by the agenda's deferral
  assert.equal(runView([derive(item({ tags: ['>john', '@evan:' + d(1)] }), T)], ['>john', '@evan'], [], 'manual').main.length, 1);
  // a new sub-topic for that person brings it back
  const more = { ...it, subs: it.subs.concat([{ text: 'b', tags: ['@evan'], done: false }]) };
  assert.equal(countFor([derive(more, T)], ['@evan']), 1);
  // through sub-topics only; a done sub-topic doesn't count
  const only = item({ tags: [], subs: [{ text: 'a', tags: ['@evan:' + d(3)], done: false }, { text: 'b', tags: ['@evan'], done: true }], touched: d(-20) });
  const O = derive(only, T);
  assert.deepEqual([countFor([O], ['@evan']), runView([O], ['@evan'], [], 'manual').deferred.length, O.stale], [0, 1, false]);
  assert.equal(countFor([derive(only, plus(T, 3))], ['@evan']), 1);
  // entry line and round trip, also on sub-topics
  const p = parseLine('Send draft to @sam. @evan:+1d', T);
  assert.deepEqual([p.text, p.tags], ['Send draft to sam', ['@sam', '@evan:2026-12-01']]);
  assert.deepEqual(parseLine(serialize(item(p)), T).tags, p.tags);
  const s = parseSub('Ask about it. @sam:+1d', T);
  assert.deepEqual(s, { text: 'Ask about it', tags: ['@sam:2026-12-01'] });
  assert.deepEqual(parseSub(serialize(s), T), s);
  assert.deepEqual(parseSub('Ask >john:+1d !fri', T), { text: 'Ask >john:+1d !fri', tags: [] });
});

test('high priority marks, filters and orders', () => {
  let p = parseLine('Fix login. @sam !! !fri', T);
  assert.deepEqual([p.text, p.tags, p.due, p.high], ['Fix login', ['@sam'], '2026-12-04', true]);
  assert.equal(serialize(item(p)), 'Fix login. @sam !2026-12-04 !!');
  assert.deepEqual(parseLine(serialize(item(p)), T), p);
  assert.equal(parseLine('Fix login. @sam', T).high, false);
  // never kept in the text, with or without a period
  for (const l of ['!! Fix login', 'Fix login !!', 'Fix !! login', 'Fix login !!.']) {
    p = parseLine(l, T);
    assert.deepEqual([p.text, p.high], ['Fix login', true]);
  }
  assert.deepEqual([parseLine('Fix it!! now', T).text, parseLine('Fix it!! now', T).high], ['Fix it!! now', false]);
  assert.equal(parseLine('!!', T).text, '');
  assert.deepEqual(parseSub('Fix !!', T), { text: 'Fix !!', tags: [] });
  const a = derive(item({ id: 'a', order: 0 }), T);
  const b = derive(item({ id: 'b', order: 1, high: true }), T);
  const c = derive(item({ id: 'c', order: 2, high: true }), T);
  assert.equal(parseCond('is:high'), 'is:high');
  assert.equal(countFor([a, b, c], ['is:high']), 2);
  assert.deepEqual(runView([a, c, b], [], [], 'priority').main.map((D) => D.item.id), ['b', 'c', 'a']);
  assert.deepEqual(runView([a, c, b], [], [], 'manual').main.map((D) => D.item.id), ['a', 'b', 'c']);
});

test('overdue, stale, done', () => {
  const over = derive(item({ due: d(-2) }), T);
  assert.ok(pass(over, ['is:overdue']));
  const stale = derive(item({ touched: d(-14) }), T);
  assert.ok(pass(stale, ['is:stale']));
  const notStale = derive(item({ touched: d(-14), due: d(1) }), T);
  assert.ok(!pass(notStale, ['is:stale']));
  const done = derive(item({ state: 'done', closed: d(0) }), T);
  assert.ok(!pass(done, []));
  assert.ok(pass(done, ['is:done']));
});

test('done sorts by closed, newest first', () => {
  const a = derive(item({ id: 'a', state: 'done', closed: d(-3) }), T);
  const b = derive(item({ id: 'b', state: 'done', closed: d(-1) }), T);
  assert.deepEqual(runView([a, b], ['is:done'], [], 'manual').main.map((D) => D.item.id), ['b', 'a']);
});

test('free words match text and tag names', () => {
  const D = derive(item({ text: 'Chase vendor', tags: ['@sam'] }), T);
  assert.ok(pass(D, [], ['vendor']));
  assert.ok(pass(D, [], ['sam']));
  assert.ok(!pass(D, [], ['nope']));
});

test('conditions and agenda detection', () => {
  assert.equal(parseCond('>John'), '>john');
  assert.equal(parseCond('is:due'), 'is:due');
  assert.equal(parseCond('is:foo'), null);
  assert.equal(deferTagOf(['>john', '@sam']), '>john');
  assert.equal(deferTagOf(['@sam', '#x']), '@sam');
  assert.equal(deferTagOf(['>john', '>dana']), null);
  assert.equal(deferTagOf(['#x', 'is:due']), null);
  assert.equal(orderBetween({ item: { order: 1 } }, { item: { order: 2 } }), 1.5);
});

test('sub-topic lines take @ and # tags only', () => {
  let p = parseSub('Data gaps from @priya ABC-12. #routing', T);
  assert.deepEqual([p.text, p.tags], ['Data gaps from priya ABC-12', ['@priya', '#routing']]);
  p = parseSub('Rollout order @sam', T);
  assert.deepEqual([p.text, p.tags], ['Rollout order sam', ['@sam']]);
  p = parseSub('Ask >john about !fri', T);
  assert.deepEqual([p.text, p.tags], ['Ask >john about !fri', []]);
});

test('open sub-topic tags make the item match', () => {
  const D = derive(item({ subs: [{ text: 'gaps', tags: ['@priya'], done: false }, { text: 'old', tags: ['@marco'], done: true }] }), T);
  assert.ok(pass(D, ['@priya']));
  assert.ok(!pass(D, ['@marco']));
  assert.ok(pass(D, [], ['gaps']));
});

test('tag names may join words with hyphens and underscores', () => {
  const p = parseLine('Talk to @Mary-Jane about #big_project. ~cross-team >john_smith:+1w, #a_b-c', T);
  assert.equal(p.text, 'Talk to mary-jane about big_project');
  assert.deepEqual(p.tags, ['@mary-jane', '#big_project', '~cross-team', '>john_smith:2026-12-07', '#a_b-c']);
  const again = parseLine(serialize(item(p)), T);
  assert.deepEqual([again.text, again.tags], [p.text, p.tags]);
  assert.equal(parseCond('#Big_Project'), '#big_project');
  assert.ok(pass(derive(item(p), T), ['#big_project', '~cross-team']));
  assert.deepEqual(parseSub('Ask @mary_jane', T), { text: 'Ask mary_jane', tags: ['@mary_jane'] });
  assert.equal(parseLine('keep #_x and #9lives', T).text, 'keep #_x and #9lives');
});

test('area tags parse, filter, group and round-trip', () => {
  const p = parseLine('Fix login timeout. ~Payments #sso @sam', T);
  assert.deepEqual([p.text, p.tags], ['Fix login timeout', ['~payments', '#sso', '@sam']]);
  const again = parseLine(serialize(item(p)), T);
  assert.deepEqual([again.text, again.tags], [p.text, p.tags]);
  assert.equal(parseCond('~payments'), '~payments');
  const a = derive(item({ id: 'a', tags: ['~payments'] }), T);
  const b = derive(item({ id: 'b', tags: ['#payments'] }), T);
  assert.ok(pass(a, ['~payments']));
  assert.ok(!pass(b, ['~payments']));
  assert.deepEqual(groupBy([a, b], '~').map((g) => g.title), ['~payments', 'No area']);
  assert.equal(tagUse([a.item])['~'].payments, 1);
  assert.deepEqual(parseLine('Takes ~5 days', T), { text: 'Takes ~5 days', tags: [], due: null, high: false });
  assert.deepEqual(parseSub('Check ~payments', T), { text: 'Check ~payments', tags: [] });
});
