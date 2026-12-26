// Builds the static site into dist/: copies public/, renders every page in every language from
// content/site.json, and publishes the shared src/ modules so the admin page can render its live preview
// with the same code. No dependencies: runs on plain Node.js 20+.

import { createHash } from 'node:crypto';
import { cp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CARD_PATH, cardPlaceholders, parseCard, renderCard } from '../card/render.mjs';
import { drawnIcons, garland, renderSite } from '../src/render.mjs';
import { normalizeSettings } from '../src/settings.mjs';
import { ICON_SIZES, iconPng } from './icon-png.mjs';
import { findRenditions } from './images.mjs';
import { minifyCss, minifyJs, usedCss } from './minify.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

export async function repoInfo() {
  const pkg = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  return {
    owner: owner || pkg.site.owner,
    repo: repo || pkg.site.repo,
    branch: process.env.GITHUB_REF_NAME || pkg.site.branch,
  };
}

// Skip dotfiles such as .gitkeep.
const copyFilter = (src) => !path.basename(src).startsWith('.');

const sha256 = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
// Scripts written into the page. A data block (JSON-LD) is no script: browsers never run it and the policy skips it.
const INLINE_SCRIPT = /<script(?: type="speculationrules")?>([^]*?)<\/script>/g;

/**
 * Puts the styles and the start script (start.js) into the page itself. Linked, the browser fetches the page, then
 * these files, and only then learns which fonts it needs, and shows nothing until the second step is done; inside the
 * page that step is gone. The Content Security Policy then allows exactly this <style> and these scripts (by their
 * hashes), and no stylesheet files at all.
 */
export function inlineAssets(html, { css, start }, name = 'page') {
  if (/<\/style|<!--/i.test(css)) throw new Error('The styles contain markup that would end the <style> element');
  if (/<\/script|<!--/i.test(start)) throw new Error('start.js contains markup that would end the <script> element');
  const swap = (text, find, to) => {
    if (text.split(find).length !== 2) throw new Error(`${name}: expected exactly one match for ${find}`);
    return text.replace(find, () => to);
  };
  let page = swap(html, /(?:<link rel="stylesheet" href="[^"]+">\n){2}/, `<style>${css}</style>\n`);
  page = swap(page, /<script src="[^"]*\/assets\/js\/start\.js[^"]*"><\/script>/, `<script>${start}</script>`);
  const scripts = [...page.matchAll(INLINE_SCRIPT)].map(([, code]) => sha256(code));
  // Only inside the policy itself: a text on the page may well contain the same words.
  const policy = page.match(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/)?.[0] ?? '';
  const quoted = (sources) => sources.replaceAll("'", '&#39;');
  const allowed = swap(swap(policy, 'style-src &#39;self&#39;', quoted(`style-src ${sha256(css)}`)), 'script-src &#39;self&#39;', quoted(`script-src 'self' ${scripts.join(' ')}`));
  return page.replace(policy, () => allowed);
}

/** The birthday card behind the QR code (card/): a page of its own that nothing on the site links to. */
async function buildCard(siteName, log) {
  const read = (file) => readFile(path.join(root, file), 'utf8');
  const [text, css, js] = await Promise.all(['content/birthday-card.txt', 'card/card.css', 'card/card.js'].map(read));
  const card = parseCard(text);
  const html = renderCard(card, { css: minifyCss(css), js: minifyJs(js, 'card.js'), siteName, pennants: garland() });
  await mkdir(path.join(dist, CARD_PATH), { recursive: true });
  await writeFile(path.join(dist, CARD_PATH, 'index.html'), html);
  const open = cardPlaceholders(card);
  if (open.length) log(`Birthday card: still to fill in in content/birthday-card.txt: ${open.join(', ')}`);
}

export async function build({ log = console.log } = {}) {
  const started = Date.now();
  const raw = JSON.parse(await readFile(path.join(root, 'content', 'site.json'), 'utf8'));
  const settings = normalizeSettings(raw);
  const repo = await repoInfo();

  await rm(dist, { recursive: true, force: true });
  await cp(path.join(root, 'public'), dist, { recursive: true, filter: copyFilter });
  await cp(path.join(root, 'src'), path.join(dist, 'assets', 'lib'), { recursive: true, filter: copyFilter });

  // The public page's own files, without comments and indentation (the sources in public/ keep them).
  for (const [file, minify] of [['assets/css/site.css', minifyCss], ['assets/js/site.js', minifyJs], ['assets/js/start.js', minifyJs]]) {
    const target = path.join(dist, file);
    await writeFile(target, minify(await readFile(target, 'utf8'), file));
  }

  // One version for the content and all code, so browsers never mix cached files from different deploys.
  const code = (await readdir(dist, { recursive: true })).filter((f) => /\.(m?js|css)$/.test(f)).sort();
  const fingerprint = createHash('sha256');
  fingerprint.update(JSON.stringify(settings));
  for (const file of code) fingerprint.update(file).update(await readFile(path.join(dist, file)));
  const version = fingerprint.digest('hex').slice(0, 10);

  // Stamp every relative module import, and the admin's own entry files, with that version.
  const stamp = (spec) => `${spec}?v=${version}`;
  for (const file of code.filter((f) => /\.m?js$/.test(f))) {
    const target = path.join(dist, file);
    const source = await readFile(target, 'utf8');
    await writeFile(target, source.replace(/(\b(?:from|import)\s*\(?\s*)(['"])(\.\.?\/[^'"?]+\.m?js)\2/g, (_, pre, q, spec) => `${pre}${q}${stamp(spec)}${q}`));
  }
  const adminPage = path.join(dist, 'admin', 'index.html');
  const admin = await readFile(adminPage, 'utf8');
  await writeFile(adminPage, admin.replace('href="admin.css"', `href="${stamp('admin.css')}"`).replace('src="admin.js"', `src="${stamp('admin.js')}"`));
  await writeFile(path.join(dist, 'assets', 'lib', 'deploy.mjs'), `export const DEPLOY = ${JSON.stringify(repo)};\nexport const VERSION = '${version}';\n`);

  const files = renderSite(settings, { version, repo, images: await findRenditions(dist) });
  files['assets/css/theme.css'] = minifyCss(files['assets/css/theme.css']);
  const css = files['assets/css/theme.css'] + (await readFile(path.join(dist, 'assets', 'css', 'site.css'), 'utf8'));
  const [start, script] = await Promise.all(['start.js', 'site.js'].map((f) => readFile(path.join(dist, 'assets', 'js', f), 'utf8')));
  await rm(path.join(dist, 'assets', 'js', 'start.js')); // every page carries it
  if (!css.includes('--font-display:') || !css.includes('.btn{')) throw new Error('The styles are incomplete');
  for (const file of Object.keys(files)) if (file.endsWith('.html')) files[file] = inlineAssets(files[file], { css: usedCss(css, files[file] + start + script), start }, file);
  for (const [file, contents] of Object.entries(files)) {
    const target = path.join(dist, file);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, contents);
  }

  // Home-screen icons, unless the owner uploaded an icon of their own.
  if (drawnIcons(settings)) {
    for (const size of ICON_SIZES) await writeFile(path.join(dist, 'assets', 'img', `icon-${size}.png`), iconPng(settings.theme.colors, size));
  }

  // Cheap guards against template mistakes reaching production. A missing value fills a whole attribute or
  // element, so only those spots are checked; a text that merely mentions "NaN" still builds.
  for (const [file, contents] of Object.entries(files)) {
    if (!file.endsWith('.html')) continue;
    if (!contents.includes('http-equiv="Content-Security-Policy"')) throw new Error(`${file} is missing its Content-Security-Policy`);
    // The styles must be there (theme and site) and be the ones the policy allows, or the page would show without any.
    const style = contents.match(/<style>([^]*?)<\/style>/)?.[1] ?? '';
    const policy = contents.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)">/)[1].replaceAll('&#39;', "'");
    if (!style.includes('--font-display:') || !style.includes('.site-footer{')) throw new Error(`${file}: its styles are incomplete`);
    if (!policy.includes(`style-src ${sha256(style)};`)) throw new Error(`${file}: its Content-Security-Policy blocks its styles`);
    for (const [, code] of contents.matchAll(INLINE_SCRIPT)) if (!policy.includes(sha256(code))) throw new Error(`${file}: its Content-Security-Policy blocks its start script`);
    if (/="(undefined|NaN|null)"|>(undefined|NaN|null)<|\[object Object\]/.test(contents)) throw new Error(`${file} contains "undefined", "NaN", "null" or "[object Object]"`);
    if (/\sstyle="/.test(contents)) throw new Error(`${file} has an inline style, which the Content Security Policy blocks`);
  }

  await buildCard(settings.site.name, log);

  const pages = Object.keys(files).filter((f) => f.endsWith('.html')).length;
  log(`Built ${pages} pages (${Object.keys(files).length} files) into dist/ in ${Date.now() - started} ms (version ${version}).`);
  return { settings, files, version };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  build().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
