// Finding a list item again after its list changed. A setting is addressed by its place ("faq.items.2.q.sl"), but an
// item can move, or items above it can go, while a photo is still being processed or before "Razveljavi" is clicked.
// Pure functions without the DOM or imports, so `npm test` can check them.

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const getPath = (obj, path) => path.split('.').reduce((o, key) => o?.[key], obj);

// Items carry a key while they are in the editor. normalizeSettings() only copies what it knows, so the keys never
// reach the published settings, a backup or the comparison with what is published.
const KEY = '_key';
let lastKey = 0;

/**
 * Gives every list item in `settings` a key: the key of the item in the same place in `like`, or a new one, which
 * that item then gets too. Items with the same key in the draft and in the published settings are the same item.
 */
export function giveKeys(settings, like = settings) {
  if (Array.isArray(settings)) {
    settings.forEach((item, i) => {
      if (!isPlainObject(item)) return;
      const twin = isPlainObject(like?.[i]) ? like[i] : {};
      item[KEY] = twin[KEY] ??= ++lastKey;
      giveKeys(item, twin);
    });
  } else if (isPlainObject(settings)) {
    for (const [key, value] of Object.entries(settings)) giveKeys(value, like?.[key]);
  }
  return settings;
}

// Home page sections have an id of their own; every other item is known by its key.
const sameItem = (a, b) => isPlainObject(a) && isPlainObject(b) && (a.id !== undefined ? a.id === b.id : a[KEY] !== undefined && a[KEY] === b[KEY]);

/**
 * Where the setting at `path` in `from` is in `to`: the same path, with the place of every list item it goes through
 * looked up. null when `to` doesn't have that item.
 */
export function pathIn(path, from, to) {
  const out = [];
  for (const key of path.split('.')) {
    let place = key;
    if (Array.isArray(from) && isPlainObject(from[key])) {
      const i = Array.isArray(to) ? to.findIndex((item) => sameItem(from[key], item)) : -1;
      if (i < 0) return null;
      place = String(i);
    }
    out.push(place);
    from = from?.[key];
    to = to?.[place];
  }
  return out.join('.');
}

/**
 * Remembers which list item `path` belongs to right now. The function it returns gives the path to the same setting
 * later on, or null when the item is gone. `settings()` returns the current draft.
 */
export function followPath(path, settings) {
  const [, list, index, rest] = path.match(/^(.*)\.(\d+)\.(.+)$/) ?? [];
  if (!list) return () => path;
  const draft = settings();
  const item = getPath(draft, `${list}.${index}`);
  const before = JSON.stringify(item);
  return () => {
    const now = settings();
    const items = getPath(now, list);
    if (!Array.isArray(items)) return null;
    let i = items.indexOf(item);
    // Undo and publishing replace the whole draft with a copy; there the item is known by its key or its contents.
    if (i < 0 && now !== draft) i = items.findIndex((other) => sameItem(item, other));
    if (i < 0 && now !== draft) i = JSON.stringify(items[index]) === before ? Number(index) : items.findIndex((other) => JSON.stringify(other) === before);
    return i < 0 ? null : `${list}.${i}.${rest}`;
  };
}
