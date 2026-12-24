// Which uploaded photos the settings use. When the editor publishes, the photos that are no longer used are
// deleted from the site with the same commit, so a photo taken off a page (a parent withdrew their consent, a
// better one replaced it) does not stay downloadable at its old address. A photo deleted like this never comes
// back by itself: older versions, imported backups and Undo lose it too.
// Pure functions without the DOM, so `npm test` can check them.

/** The folder in the repository that holds the uploads; the site serves it as /assets/uploads/. */
export const UPLOADS_DIR = 'public/assets/uploads';

const UPLOAD_PATH = /^\/assets\/uploads\/[A-Za-z0-9_.-]+$/;
const MENTION = /\/assets\/uploads\/[A-Za-z0-9_.-]+/g;
const PHOTO = /\.(webp|png|jpe?g|gif|avif)$/i;

/** "/assets/uploads/o-meni-k3j2.webp" → "o-meni-k3j2" (a full stop that ends a sentence is not part of it). */
const baseName = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/[.-]+$/, '').replace(/\.[A-Za-z0-9]+$/, '');
/** A smaller copy is named after its photo: "o-meni-k3j2-480w" → "o-meni-k3j2". */
const withoutWidth = (name) => name.replace(/-\d+w$/, '');

/** Site paths of the uploads that picture fields point at: Set { "/assets/uploads/a.webp", … }. */
export function usedUploads(settings) {
  const out = new Set();
  const walk = (value) => {
    if (typeof value === 'string') {
      if (UPLOAD_PATH.test(value)) out.add(value);
    } else if (value && typeof value === 'object') {
      Object.values(value).forEach(walk);
    }
  };
  walk(settings);
  return out;
}

/**
 * For the settings as published (their JSON text), a function that says whether a file in the uploads folder
 * stays. Kept: every photo the settings mention anywhere, also inside a text, together with its smaller copies
 * in any size and format, and every file that is not a photo.
 */
export function uploadKeeper(json) {
  const names = new Set((String(json).match(MENTION) ?? []).map(baseName));
  return (repoPath) => {
    if (!PHOTO.test(repoPath)) return true;
    const name = baseName(repoPath);
    return names.has(name) || names.has(withoutWidth(name));
  };
}

/** How many photos a list of deleted files holds (their smaller copies are not counted). */
export const photoCount = (repoPaths) => repoPaths.filter((path) => baseName(path) === withoutWidth(baseName(path))).length;

/** Takes photos that no longer exist out of the settings: gallery entries go, other pictures are left empty. */
export function dropUploads(settings, sitePaths) {
  const gone = new Set(sitePaths);
  if (!gone.size) return settings;
  if (Array.isArray(settings.gallery?.images)) settings.gallery.images = settings.gallery.images.filter((image) => !gone.has(image?.src));
  const walk = (value) => {
    if (!value || typeof value !== 'object') return;
    for (const [key, item] of Object.entries(value)) {
      if (typeof item === 'string') {
        if (gone.has(item)) value[key] = '';
      } else {
        walk(item);
      }
    }
  };
  walk(settings);
  return settings;
}
