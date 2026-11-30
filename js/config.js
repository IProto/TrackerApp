export const CONFIG = {
  warnDays: 3,
  staleDays: 14,
  storageKey: 'tracker.v1',
};

// Tag types. Order here is the display order on rows. A new type is one added row.
export const TAG_TYPES = [
  { sigil: '>', kind: 'agenda', label: 'agenda', none: 'No agenda', deferrable: true },
  { sigil: '@', kind: 'person', label: 'person', none: 'No person' },
  { sigil: '#', kind: 'topic', label: 'topic', none: 'No topic' },
];

export const SIGILS = TAG_TYPES.map((t) => t.sigil).join('');
export const typeOf = (sigil) => TAG_TYPES.find((t) => t.sigil === sigil);

export const KEYWORDS = ['done', 'overdue', 'stale', 'due'];
