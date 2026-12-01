// Set by `npm run release`, along with the ?v= on every file reference.
export const VERSION = '0.5.0';

export const CONFIG = {
  warnDays: 3,
  staleDays: 14,
  storageKey: 'tracker.v1',
  viewKey: 'tracker.view.v1',
};

// Tag types. Order here is the display order on rows. A new type is one added row.
// onSubs: the type can also be used on sub-topics. grouped: shown on rows as one pill with a checklist popup.
// leading: shown as a label before the title.
// deferrable: the tag can carry a return date, and a filter for it sets deferred items aside under `aside`.
export const TAG_TYPES = [
  { sigil: '~', kind: 'area', label: 'area', none: 'No area', leading: true },
  { sigil: '>', kind: 'agenda', label: 'agenda', none: 'No agenda', deferrable: true, aside: 'Deferred', grouped: true },
  { sigil: '@', kind: 'person', label: 'person', none: 'No person', deferrable: true, aside: 'Done for now', onSubs: true },
  { sigil: '#', kind: 'topic', label: 'topic', none: 'No topic', onSubs: true },
];

export const SIGILS = TAG_TYPES.map((t) => t.sigil).join('');
// A tag name starts with a letter; hyphens and underscores join words (big-project, big_project).
export const TAG_NAME = '[A-Za-z][A-Za-z0-9_-]*';
export const typeOf = (sigil) => TAG_TYPES.find((t) => t.sigil === sigil);

export const KEYWORDS = ['high', 'done', 'overdue', 'stale', 'due'];

// On an entry line: marks the item high priority. Never kept in the text.
export const HIGH = '!!';
