# Tracker

A single-page item tracker: one flat list of items with typed tags (`~area`, `@person`, `#topic`, `>agenda`), where every view is a filter.

Live: https://iproto.github.io/TrackerApp/

## Entry line

`#foobar do the thing for @person. ~payments >john !fri` saves "foobar do the thing for person". Tags before the closing period keep their word in the text; tags and dates after it are labels only. Without a period, everything stays in the text. Tag names join words with hyphens or underscores: `#big-project`, `@mary_jane`. `!!` anywhere marks the item high priority.

## Done for now

In a filter for one person, Done for now sets an item aside until tomorrow (or a picked date) without closing it, and adds a line to its note. It sets a return date on that person's tag, such as `@sam:2026-12-01`, on the item and its open sub-topics, so other filters still list the item. The item returns when any of those tags is due, or when a new sub-topic has the tag.

## Running locally

Static files, no build step. Serve the folder over HTTP (ES modules don't load from `file://`):

```
npm run serve      # python -m http.server 8080
npm test           # logic tests (node --test)
```

## Releasing

Run `npm run release` before each push to `main`. It bumps the version shown in settings and stamps it on every file reference, because GitHub Pages lets browsers cache each file for 10 minutes. `npm test` fails if a reference is missing it.

## Layout

- `index.html` — page shell and Content-Security-Policy
- `js/config.js` — warning window, stale threshold, tag type table
- `js/dates.js`, `js/parse.js`, `js/filter.js` — pure logic, covered by `test/`
- `js/store.js` — the only module that touches persistent storage (localStorage), plus export/import
- `js/app.js` — UI (Preact + htm, vendored in `vendor/`)

## Data

Everything lives in the browser's localStorage for this site, on the machine you use it from. The last view, each view's grouping and order, and the sidebar state are kept under a separate key and are not exported. Export regularly; it is the only backup.
