// Security and sanity checks for the renderer. Run with `npm test` (the deploy runs it before every build).
// Feeds hostile values into every kind of setting and asserts nothing unsafe reaches the output.

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { decryptToken, encryptToken, MIN_PASSWORD, passwordProblem, suggestPassword, WORDS } from '../public/admin/access.js';
import { CARD_PATH, cardPlaceholders, parseCard, renderCard } from '../card/render.mjs';
import { markdown } from '../src/markdown.mjs';
import { resolveProvider } from '../src/providers.mjs';
import { renderPage, renderSite, typo } from '../src/render.mjs';
import { DEFAULT_SETTINGS, invalidFields, isSample, missingTranslations, normalizeSettings, placeholders, samplePhotosInUse, setupChecklist, TERMS_DRAFT } from '../src/settings.mjs';
import { contrast, contrastReport, CORE_CYRILLIC, CORE_LATIN, FONTS, HAND_FONT, parseRanges, preloadFonts, PRESET_GROUPS, PRESETS, themeColors, themeCss } from '../src/themes.mjs';
import { inlineAssets } from './build.mjs';
import { ICON_SIZES, iconPng } from './icon-png.mjs';
import { findRenditions, imageSize } from './images.mjs';
import { minifyCss, minifyJs, usedCss } from './minify.mjs';
import { basePath, i18nFields, LANGS, phoneDigits, renditionPath, renditionWidths, safeAssetPath, safeUrl, toCyrillic } from '../src/util.mjs';

let passed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
  } catch (error) {
    console.error(`✗ ${name}\n  ${error.message}`);
    process.exitCode = 1;
  }
}

const XSS = '<script>alert(1)</script><img src=x onerror=alert(1)>"\'><svg onload=alert(1)>';
const EVIL_URL = 'javascript:alert(document.cookie)';
const X3 = { sl: XSS, en: XSS, hr: XSS, sr: XSS };
// Real (unescaped) markup only: escaped text like "&lt;img onerror=…" is harmless and must not match.
const INJECTED_TAG = /<(script(?! type="(module|application\/ld\+json|speculationrules)"| src="[^"]*\/assets\/js\/start\.js\?v=v"><\/script>)|img src=x|svg onload|iframe|object|embed)\b/i;
const EVENT_ATTR = /<[a-z][^>]*\son[a-z]+\s*=/i;
const decode = (s) => s.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const BASE = '/otrosko-animiranje-ema';
const site = (s) => renderSite(normalizeSettings(s), { version: 'v' });
const withForm = (s, form) => ({ ...s, form: { ...s.form, ...form } });
const withContact = (s, contact) => ({ ...s, contact: { ...s.contact, ...contact } });
const sectionOf = (s, id) => s.sections.find((x) => x.id === id);

function hostileSettings() {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.site.name = XSS;
  s.site.url = EVIL_URL;
  s.languages.en.label = XSS;
  s.languages.hr = { enabled: true, label: XSS, short: XSS, flags: ['"><script>', 'hr', 'hr', 'xx', 'rs'] };
  s.languages.sr = { enabled: true, label: XSS, short: XSS };
  s.announcement = { enabled: true, text: X3, linkLabel: X3, target: 'url', url: EVIL_URL, style: '"><script>' };
  s.header = { logo: 'https://evil.example/logo.png', logoHeight: '1px; background:url(javascript:alert(1))', showName: true, sticky: true, cta: { enabled: true, label: X3, target: 'url', url: EVIL_URL } };
  s.hero = {
    badge: X3,
    title: X3,
    text: X3,
    primary: { label: X3, target: 'url', url: EVIL_URL },
    secondary: { label: X3, target: '"><x', url: EVIL_URL },
    showPhone: 'yes',
    plan: Array.from({ length: 6 }, () => ({ text: X3 })),
    photo: "/x.png') ; background:url(javascript:alert(1)",
    photoAlt: X3,
    hostName: XSS,
    hostRole: X3,
  };
  s.sections = s.sections.map((x) => ({ ...x, kicker: X3, heading: X3, menuLabel: X3, intro: X3, enabled: true }));
  s.sections.push({ id: '"><script>', enabled: true, heading: X3 });
  s.services.items = [{ icon: '"><script>', image: 'data:image/svg+xml,<svg onload=alert(1)>', title: X3, text: X3 }];
  s.steps.items = [{ icon: 'nope', time: XSS, title: X3, text: X3 }];
  s.packages = { buttonLabel: X3, note: { sl: `${XSS}\n**${XSS}** [x](${EVIL_URL})`, en: XSS, hr: XSS, sr: XSS }, items: [{ name: X3, price: X3, duration: X3, features: X3, highlight: true, badge: X3, button: X3 }] };
  s.schedule = { photo: 'https://evil.example/s.jpg', photoAlt: X3, facts: [{ icon: '"><x', text: X3 }], note: X3, stubLabel: X3, buttonLabel: X3, items: [{ title: X3, day: '"><script>', when: X3, time: XSS, place: X3, note: X3 }] };
  s.events = { buttonLabel: X3 };
  s.about = { text: { sl: `${XSS}\n\n[klik](${EVIL_URL}) [ok](https://example.com)`, en: XSS, hr: XSS, sr: XSS }, photo: 'https://evil.example/a.jpg', photoAlt: X3, badges: [{ icon: '"><x', text: X3 }], signature: X3 };
  s.gallery = { note: X3, images: [{ src: '/assets/uploads/ok.webp', alt: X3, caption: X3 }, { src: 'https://evil.example/b.jpg', alt: X3, caption: X3 }] };
  s.testimonials = { showStars: true, ratingNote: X3, ratingUrl: EVIL_URL, items: [{ quote: X3, name: XSS, detail: X3, rating: '5"><x' }] };
  s.faq.items = [{ q: X3, a: X3 }];
  s.contact = { phone: XSS, email: XSS, whatsapp: true, viber: true, address: XSS, area: X3, hours: X3, mapUrl: EVIL_URL };
  s.form = {
    ...s.form,
    provider: 'custom',
    custom: { action: EVIL_URL, providerName: XSS, privacyUrl: EVIL_URL, extraName: '"><script>', extraValue: XSS, mode: '"><x' },
    topics: { party: 'yes', sport: true, event: '"><x' },
    ask: { time: 'x', where: true, town: true, reply: true },
    buttonLabel: X3,
    privacyNote: { sl: `${XSS} {privacy}`, en: XSS, hr: XSS, sr: XSS },
    successTitle: X3,
    successBody: X3,
  };
  s.thanks = { title: X3, body: X3 };
  s.floating = { enabled: true, label: X3 };
  s.footer = { text: X3, showContact: true, showSocials: true, showBusiness: true };
  s.socials = [
    { platform: 'facebook', url: EVIL_URL, label: XSS },
    { platform: '<b>', url: 'https://ok.example', label: XSS },
  ];
  s.business = { name: XSS, address: XSS, registration: XSS, taxNumber: XSS, vatId: XSS };
  s.theme.colors.bg = 'red;}</style><script>alert(1)</script>';
  s.theme.colors.coral = 'url(javascript:alert(1))';
  s.theme.headingFont = '"><x';
  s.theme.garland = '"><x';
  s.theme.favicon = 'https://evil.example/f.png';
  s.textStyles.heroTitle = { ...s.textStyles.heroTitle, font: '"><x', color: 'custom', customColor: 'red;}</style>' };
  s.privacy = { ...s.privacy, extra: X3, hosting: X3, effectiveDate: '2026-13-99"><x' };
  s.terms = { enabled: true, title: X3, body: X3 };
  s.seo = { title: X3, description: X3, ogImage: EVIL_URL, ogImageAlt: X3, indexable: true, areaServed: '</script><script>alert(1)</script>', priceRange: XSS };
  return s;
}

await test('URL filter allows only safe schemes', () => {
  assert.equal(safeUrl(EVIL_URL), '');
  assert.equal(safeUrl(' JaVaScRiPt:alert(1)'), '');
  assert.equal(safeUrl('data:text/html,hi'), '');
  assert.equal(safeUrl('//evil.example'), '');
  assert.equal(safeUrl('https://ok.example/a?b=1'), 'https://ok.example/a?b=1');
  assert.equal(safeUrl('/zasebnost/'), '/zasebnost/');
  assert.equal(safeUrl('mailto:a@b.co'), 'mailto:a@b.co');
  assert.equal(safeUrl('tel:+38641123456'), 'tel:+38641123456');
  assert.equal(safeAssetPath('/assets/uploads/a.webp'), '/assets/uploads/a.webp');
  assert.equal(safeAssetPath("/a.png');}"), '');
  assert.equal(safeAssetPath('/../etc/passwd'), '');
});

await test('Base path and phone numbers', () => {
  assert.equal(basePath('https://elarion-game-dev.github.io/otrosko-animiranje-ema'), BASE);
  assert.equal(basePath('https://www.ema.si'), '');
  assert.equal(basePath('https://www.ema.si/'), '');
  assert.equal(phoneDigits('041 123 456'), '38641123456');
  assert.equal(phoneDigits('+386 (41) 123-456'), '38641123456');
  assert.equal(phoneDigits('00385 91 234 5678'), '385912345678');
  assert.equal(phoneDigits('call me'), '');
  // The 0 that is only dialled inside the country, and a number without it.
  for (const typed of ['+386 (0)41 123 456', '00386 (0)41 123 456', '+386 041 123 456', '(041) 123-456', '41 123 456', '386 41 123 456']) assert.equal(phoneDigits(typed), '38641123456', typed);
  assert.equal(phoneDigits('+385 (0)91 234 5678'), '385912345678');
  assert.equal(phoneDigits('+39 06 1234 5678'), '390612345678', 'an Italian 0 is part of the number');
});

await test('Markdown escapes HTML, drops unsafe links and prefixes site links', () => {
  const html = markdown(`${XSS}\n\n[x](${EVIL_URL}) **b** [pogoji](/pogoji/)`, { base: BASE });
  assert.ok(!INJECTED_TAG.test(html) && !EVENT_ATTR.test(html), html);
  assert.ok(!/href="javascript:/i.test(html), html);
  assert.ok(html.includes('<strong>b</strong>'));
  assert.ok(html.includes(`href="${BASE}/pogoji/"`), html);
});

await test('Slovenian typesetting keeps one-letter words and numbers with the next word', () => {
  assert.equal(typo('Doma ali v najetem prostoru'), 'Doma ali v najetem prostoru');
  assert.equal(typo('a v hiši'), 'a v hiši');
  assert.equal(typo('do 10 otrok · 1,5 ure'), 'do 10 otrok · 1,5 ure');
  assert.equal(typo('od 150 €'), 'od 150 €');
});

await test('Hostile settings render without executable markup', () => {
  const files = site(hostileSettings());
  for (const [file, contents] of Object.entries(files)) {
    if (!/\.(html|xml)$/.test(file)) continue;
    assert.ok(!INJECTED_TAG.test(contents), `${file}: injected element`);
    // Attribute values are always double-quoted and escaped, so blank them out and look at attribute names only.
    assert.ok(!EVENT_ATTR.test(contents.replace(/"[^"]*"/g, '""')), `${file}: inline event handler`);
    assert.ok(!/(href|src|action)="\s*javascript:/i.test(contents), `${file}: javascript: URL`);
    assert.ok(!/\ssrc="(data:|https?:)/i.test(contents), `${file}: image from settings is not a local file`);
    assert.ok(!/\sstyle="/.test(contents), `${file}: inline style`);
    const ld = contents.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    if (ld) assert.doesNotThrow(() => JSON.parse(ld[1]), `${file}: structured data is not valid JSON`);
  }
  const css = files['assets/css/theme.css'];
  assert.ok(!css.includes('<') && !css.includes('javascript'), 'theme.css contains markup or javascript');
  const preview = renderPage(normalizeSettings(hostileSettings()), 'home', 'sl', { preview: true });
  assert.ok(!INJECTED_TAG.test(preview) && !/\sstyle="/.test(preview), 'the admin preview is just as safe');
});

await test('Hostile settings normalise to safe values', () => {
  const s = normalizeSettings(hostileSettings());
  assert.equal(s.site.url, DEFAULT_SETTINGS.site.url);
  assert.equal(s.theme.colors.bg, DEFAULT_SETTINGS.theme.colors.bg);
  assert.equal(s.theme.colors.coral, DEFAULT_SETTINGS.theme.colors.coral);
  assert.equal(s.theme.garland, DEFAULT_SETTINGS.theme.garland);
  assert.equal(s.hero.photo, '', 'only uploaded files');
  assert.equal(s.hero.plan.length, 4, 'at most four steps');
  assert.equal(s.hero.showPhone, DEFAULT_SETTINGS.hero.showPhone);
  assert.equal(s.hero.secondary.target, DEFAULT_SETTINGS.hero.secondary.target);
  assert.equal(s.header.logo, '', 'images must be uploaded files, not remote URLs');
  assert.equal(s.header.logoHeight, DEFAULT_SETTINGS.header.logoHeight);
  assert.equal(s.services.items[0].image, '');
  assert.equal(s.services.items[0].icon, 'star');
  assert.equal(s.steps.items[0].icon, 'star');
  assert.equal(s.schedule.photo, '');
  assert.equal(s.schedule.facts[0].icon, 'check');
  assert.equal(s.schedule.items[0].day, 'mon');
  assert.equal(s.about.photo, '');
  assert.equal(s.about.badges[0].icon, 'check');
  assert.equal(s.gallery.images[1].src, '');
  assert.equal(s.testimonials.ratingUrl, '');
  assert.equal(s.contact.phone, '');
  assert.equal(s.contact.email, '');
  assert.equal(s.contact.mapUrl, '');
  assert.equal(s.socials[0].url, '', 'javascript: URL is dropped');
  assert.equal(s.socials[1].platform, 'website');
  assert.deepEqual(s.languages.hr.flags, ['hr'], 'unknown, repeated and Serbian flags are dropped');
  assert.equal(s.sections.length, DEFAULT_SETTINGS.sections.length, 'unknown section ids are dropped');
  assert.equal(s.form.custom.action, '');
  assert.deepEqual(s.form.topics, { party: true, sport: true, event: true }, 'non-boolean toggles fall back to the default');
  assert.equal(s.form.ask.time, true);
  assert.equal(resolveProvider(s.form, s.contact.email).ready, false, 'unsafe form action is rejected');
  assert.equal(s.privacy.effectiveDate, DEFAULT_SETTINGS.privacy.effectiveDate);
});

await test('Default settings are stable', () => {
  assert.deepEqual(normalizeSettings(DEFAULT_SETTINGS), DEFAULT_SETTINGS);
});

await test('The form always asks about something', () => {
  const s = normalizeSettings({ ...DEFAULT_SETTINGS, form: { ...DEFAULT_SETTINGS.form, topics: { party: false, sport: false, event: false } } });
  assert.equal(s.form.topics.party, true);
});

await test('Nothing made up goes live: no reviews, prices, credentials or schedules; sample photos are credited and flagged', async () => {
  const d = DEFAULT_SETTINGS;
  assert.equal(d.testimonials.items.length, 0);
  assert.ok(d.packages.items.every((p) => !p.price.sl));
  assert.equal(d.about.badges.length, 0);
  assert.equal(d.schedule.items.length, 0);
  const n = normalizeSettings(d);
  const samples = samplePhotosInUse(n);
  assert.ok(samples.length >= 8 && samples.every(isSample));
  assert.equal(setupChecklist(n).find((c) => c.id === 'samples').done, false, 'the overview asks to replace the sample photos');
  const credits = await readFile(new URL('../public/assets/img/sample/CREDITS.txt', import.meta.url), 'utf8');
  for (const path of new Set(samples)) {
    assert.ok(credits.includes(path.split('/').pop()), `${path} is credited`);
    await access(new URL(`../public${path}`, import.meta.url));
  }
  const files = site(d);
  assert.ok(!files['index.html'].includes('class="note '), 'no reviews by default');
  assert.match(files['index.html'], /<meta name="robots" content="noindex, nofollow">/);
  assert.equal(files['robots.txt'], 'User-agent: *\nDisallow: /\n');
});

await test('Every language gets its pages, with the right lang, alternates and switch', () => {
  const files = site(DEFAULT_SETTINGS);
  for (const f of ['index.html', 'zasebnost/index.html', 'hvala/index.html', 'en/index.html', 'en/privacy/index.html', 'en/thank-you/index.html', 'hr/index.html', 'hr/privatnost/index.html', 'hr/hvala/index.html', 'sr/index.html', 'sr/privatnost/index.html', 'sr/hvala/index.html', '404.html']) {
    assert.ok(files[f], `missing ${f}`);
  }
  assert.match(files['en/index.html'], /<html lang="en"/);
  assert.match(files['hr/index.html'], /<html lang="hr"/);
  assert.match(files['sr/index.html'], /<html lang="sr"/);
  assert.match(files['index.html'], /hreflang="en" href="https:\/\/elarion-game-dev\.github\.io\/otrosko-animiranje-ema\/en\/"/);
  assert.match(files['index.html'], /hreflang="hr" href="[^"]+\/hr\/"/);
  assert.match(files['index.html'], /hreflang="sr" href="[^"]+\/sr\/"/);
  assert.match(files['index.html'], /hreflang="x-default" href="https:\/\/elarion-game-dev\.github\.io\/otrosko-animiranje-ema\/"/);
  assert.match(files['en/privacy/index.html'], new RegExp(`<a href="${BASE}/zasebnost/" hreflang="sl"`));
  assert.ok(files['en/index.html'].includes('You provide the space and the cake.'));
  assert.ok(files['hr/index.html'].includes('program za svu djecu pobrinem se ja'));
  assert.ok(files['sr/index.html'].includes('програм за сву децу побринем се ја'), 'Serbian is shown in Cyrillic');
  assert.ok(files['en/index.html'].includes('id="booking"') && files['index.html'].includes('id="rezervacija"'), 'section anchors are in the page language');
});

await test('Languages carry their flags; Croatian shows the chosen ones', () => {
  const html = site(DEFAULT_SETTINGS)['index.html'];
  for (const code of ['si', 'gb', 'hr', 'rs']) assert.ok(html.includes(`<symbol id="flag-${code}"`), `flag ${code} in the sprite`);
  assert.ok(html.includes('<use href="#flag-si"/>') && html.includes('<use href="#flag-gb"/>'));
  assert.ok(html.includes('<use href="#flag-hr"/>') && html.includes('<use href="#flag-rs"/>'));
  const s = structuredClone(DEFAULT_SETTINGS);
  s.languages.hr.flags = ['hr', 'ba'];
  assert.match(site(s)['index.html'], /class="flags is-multi"[^>]*><span class="flag"><svg[^>]*><use href="#flag-hr"\/><\/svg><\/span><span class="flag"><svg[^>]*><use href="#flag-ba"\/>/);
  s.languages.hr.flags = ['ba'];
  const one = site(s)['index.html'];
  assert.ok(one.includes('<symbol id="flag-ba"') && !one.includes('<symbol id="flag-hr"'));
});

await test('A switched-off language has no pages, flags or switch', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.languages.hr.enabled = false;
  const files = site(s);
  assert.ok(!Object.keys(files).some((f) => f.startsWith('hr/')));
  assert.ok(!files['index.html'].includes('hreflang="hr"') && !files['index.html'].includes('flag-hr'));
  s.languages.sr.enabled = false;
  s.languages.en.enabled = false;
  const html = site(s)['index.html'];
  assert.ok(!html.includes('lang-switch') && !html.includes('class="sprite"'), 'no switch and no flags with one language');
});

await test('Untranslated texts fall back to Slovenian and are counted', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.hero.title.en = '';
  s.faq.items[0].a.hr = '';
  const n = normalizeSettings(s);
  assert.ok(site(s)['en/index.html'].includes('vzgojiteljico'));
  assert.deepEqual(missingTranslations(n, 'en').map((m) => m.path), ['hero.title']);
  assert.deepEqual(missingTranslations(n, 'hr').map((m) => m.path), ['faq.items.0.a']);
  assert.deepEqual(missingTranslations(normalizeSettings(DEFAULT_SETTINGS), 'en'), [], 'defaults are fully translated');
  assert.deepEqual(missingTranslations(normalizeSettings(DEFAULT_SETTINGS), 'hr'), []);
  assert.deepEqual(missingTranslations(normalizeSettings(DEFAULT_SETTINGS), 'sr'), []);
  assert.ok(i18nFields(n).length > 100);
});

await test('Every link and file uses the base path; a domain of its own needs none', () => {
  const s = withContact(DEFAULT_SETTINGS, { phone: '041 123 456', email: 'ema@example.com' });
  const files = site(s);
  for (const [file, html] of Object.entries(files)) {
    if (!file.endsWith('.html')) continue;
    const bad = [...html.matchAll(/(?:href|src|action)="(\/[^"]*)"/g)].map((m) => m[1]).filter((u) => !u.startsWith(`${BASE}/`));
    assert.deepEqual(bad, [], `${file}: links without the base path`);
  }
  const own = site({ ...s, site: { ...s.site, url: 'https://www.ema.si' } });
  assert.match(own['index.html'], /href="\/assets\/css\/site\.css\?v=v"/);
  assert.match(own['index.html'], /<link rel="canonical" href="https:\/\/www\.ema\.si\/">/);
  assert.match(own['index.html'], /<meta property="og:image" content="https:\/\/www\.ema\.si\/assets\/img\/sample\/share\.jpg">/);
});

await test('Content Security Policy is strict and names only the form service', () => {
  const s = withContact(withForm(DEFAULT_SETTINGS, { provider: 'formspree', formspree: { formId: 'https://formspree.io/f/abcd1234' } }), { email: 'ema@example.com' });
  const html = site(s)['index.html'];
  const csp = decode(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.match(csp, /style-src 'self'(;|$)/);
  assert.match(csp, /connect-src https:\/\/formspree\.io(;|$)/);
  assert.match(csp, /form-action 'self' https:\/\/formspree\.io(;|$)/);
  assert.match(csp, /base-uri 'none'/);
  assert.ok(!csp.includes('unsafe'), 'no unsafe-* sources');
  assert.match(html, /action="https:\/\/formspree\.io\/f\/abcd1234" accept-charset="utf-8" data-inquiry data-responds="json"/);
});

await test('Email-app form needs an address, and then only allows mailto:', () => {
  const closed = site(DEFAULT_SETTINGS)['index.html'];
  assert.ok(!closed.includes('data-inquiry') && closed.includes('form-closed'), 'without an email the form shows a notice');
  const s = withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' });
  const html = site(s)['index.html'];
  const csp = decode(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
  assert.match(csp, /connect-src 'none'/);
  assert.match(csp, /form-action 'self' mailto:/);
  assert.match(html, /action="mailto:ema@example\.com" enctype="text\/plain"/);
});

await test('Email-app form: the message can be copied when no email app opens', () => {
  const files = site(withContact(DEFAULT_SETTINGS, { email: 'ema@example.com', phone: '041 123 456' }));
  for (const file of ['index.html', 'en/index.html', 'hr/index.html', 'sr/index.html']) {
    const help = files[file].match(/<div class="mail-help[\s\S]*?<\/button>/)?.[0] ?? '';
    assert.ok(help.includes('<a href="mailto:ema@example.com">ema@example.com</a>') && help.includes('<a href="tel:+38641123456">041 123 456</a>'), `${file}: address and number`);
    assert.ok(help.includes('data-mail-text') && help.includes('data-mail-copy') && !/\{\w+\}/.test(help), `${file}: message and button`);
  }
  assert.ok(!site(withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' }))['index.html'].match(/<div class="mail-help[\s\S]*?<\/button>/)[0].includes('tel:'), 'no call link without a number');
  const service = withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' });
  service.form = { ...service.form, provider: 'formspree', formspree: { formId: 'abcd1234' } };
  assert.ok(!site(service)['index.html'].includes('mail-help'), 'a form service sends the message itself');
});

await test('Mistyped contacts and links are found before they are published', async () => {
  const committed = normalizeSettings(JSON.parse(await readFile(new URL('../content/site.json', import.meta.url), 'utf8')));
  assert.deepEqual(invalidFields(committed), []);
  assert.deepEqual(invalidFields(normalizeSettings(DEFAULT_SETTINGS)), []);
  const wrong = (change) => {
    const s = structuredClone(committed);
    change(s);
    return invalidFields(s);
  };
  assert.deepEqual(wrong((s) => (s.contact.email = 'ema@gmail')), ['contact.email']);
  assert.deepEqual(wrong((s) => (s.contact.phone = '041 12')), ['contact.phone']);
  assert.deepEqual(wrong((s) => Object.assign(s.contact, { email: '', phone: ' ' })), [], 'empty is a choice');
  assert.deepEqual(wrong((s) => (s.socials = [{ platform: 'instagram', url: '', label: '' }, { platform: 'facebook', url: 'facebook.com/ema', label: '' }])), ['socials.1.url']);
  assert.deepEqual(wrong((s) => (s.site.url = 'www.ema.si')), ['site.url']);
  assert.deepEqual(wrong((s) => Object.assign(s.hero.primary, { target: 'url', url: 'ema' })), ['hero.primary.url']);
  assert.deepEqual(wrong((s) => Object.assign(s.hero.primary, { target: 'contact', url: 'ema' })), [], 'a link that is not used');
  assert.deepEqual(wrong((s) => Object.assign(s.announcement, { enabled: false, target: 'url', url: 'ema' })), [], 'a bar that is off');
  assert.deepEqual(wrong((s) => Object.assign(s.form, { provider: 'formspree', formspree: { formId: 'x y' } })), ['form.formspree.formId']);
  assert.deepEqual(wrong((s) => Object.assign(s.form, { provider: 'formspree', formspree: { formId: 'https://formspree.io/f/xyzabcde' } })), []);
  assert.deepEqual(wrong((s) => Object.assign(s.form, { provider: 'custom', custom: { ...s.form.custom, action: 'http://x.si', providerName: 'X' } })), ['form.custom.action']);
  assert.deepEqual(wrong((s) => (s.form.custom.action = 'ema')), [], 'a service that is not chosen');
});

await test('Editor lists: an item is found again after it moved, was copied or published', async () => {
  const { followPath, giveKeys, pathIn } = await import('../public/admin/lists.js');
  const saved = giveKeys(normalizeSettings(DEFAULT_SETTINGS));
  assert.equal(JSON.stringify(normalizeSettings(saved)), JSON.stringify(normalizeSettings(DEFAULT_SETTINGS)), 'keys never reach the published settings');
  const move = (list, from, to) => list.splice(to, 0, ...list.splice(from, 1));

  let draft = structuredClone(saved);
  assert.equal(pathIn('faq.items.1.q.sl', draft, saved), 'faq.items.1.q.sl');
  assert.equal(pathIn('contact.phone', draft, saved), 'contact.phone');
  assert.equal(pathIn('faq.items', draft, saved), 'faq.items');
  move(draft.faq.items, 0, 2);
  draft.faq.items[2].q.sl = 'Popravljeno';
  assert.equal(pathIn('faq.items.2.q.sl', draft, saved), 'faq.items.0.q.sl', 'moved and edited');
  assert.equal(pathIn('faq.items.0.q.sl', draft, saved), 'faq.items.1.q.sl');
  draft.faq.items.unshift({ q: { sl: 'Novo' }, a: { sl: '' } });
  assert.equal(pathIn('faq.items.0.q.sl', draft, saved), null, 'a new item was never published');
  move(draft.sections, 0, 3);
  assert.equal(pathIn('sections.3.heading.sl', draft, saved), 'sections.0.heading.sl');
  assert.equal(pathIn('sections.3.heading.sl', normalizeSettings(draft), saved), 'sections.0.heading.sl', 'sections are known by their id');

  // Publishing: the new item is in the published settings from now on, also for a draft edited in the meantime.
  const published = giveKeys(normalizeSettings(draft), draft);
  move(draft.faq.items, 0, 1);
  assert.equal(pathIn('faq.items.1.q.sl', draft, published), 'faq.items.0.q.sl');

  // A photo is being processed while the list changes.
  draft = structuredClone(saved);
  const start = () => followPath('gallery.images.2.src', () => draft);
  let now = start();
  assert.equal(now(), 'gallery.images.2.src');
  draft.gallery.images = draft.gallery.images.filter((_, i) => i !== 0);
  assert.equal(now(), 'gallery.images.1.src', 'an item above it was removed');
  draft = JSON.parse(JSON.stringify(draft));
  assert.equal(now(), 'gallery.images.1.src', 'undo replaced the draft');
  now = start();
  draft.gallery.images = draft.gallery.images.filter((_, i) => i !== 2);
  assert.equal(now(), null, 'its own item was removed');
  const blank = () => ({ src: '', alt: { sl: '' }, caption: { sl: '' } });
  draft.gallery.images = [blank(), blank(), blank()];
  now = start();
  draft.gallery.images = draft.gallery.images.slice(0, 2);
  assert.equal(now(), null, 'another empty item is not mistaken for it');
  assert.equal(followPath('about.photo', () => draft)(), 'about.photo');
  draft = null;
  assert.equal(start()(), null, 'signed out');
});

await test('The deploy workflow has no schedule: GitHub disables scheduled workflows in quiet repositories', async () => {
  const read = (file) => readFile(new URL(`../.github/workflows/${file}`, import.meta.url), 'utf8');
  assert.doesNotMatch(await read('deploy.yml'), /^\s*(schedule|-\s*cron):/m);
  assert.match(await read('deploy.yml'), /^  workflow_dispatch:/m, 'monthly.yml starts it');
  assert.match(await read('monthly.yml'), /gh workflow run deploy\.yml/);
});

await test('Hero: phone number beside the button, steps, and the host label', () => {
  const hero = (s, lang = 'sl') => renderPage(normalizeSettings(s), 'home', lang).match(/<section class="hero[\s\S]*?<\/section>/)[0];
  const none = hero(DEFAULT_SETTINGS);
  assert.ok(!none.includes('href="tel:'), 'no call link without a number');
  assert.equal((none.match(/<li><span class="plan-n" aria-hidden="true">\d<\/span>/g) ?? []).length, 3, 'three steps');
  assert.match(none, /<p class="host"><span class="av av--mono" aria-hidden="true">E<\/span><span><b>Ema<\/b><small>vzgojiteljica v\svrtcu<\/small>/);
  const s = withContact(DEFAULT_SETTINGS, { phone: '041 123 456' });
  assert.match(hero(s), /<a class="hero-tel" href="tel:\+38641123456">.*?<span>041 123 456<\/span><\/a>/);
  assert.ok(!hero({ ...s, hero: { ...s.hero, showPhone: false } }).includes('class="hero-tel"'), 'the number can be switched off');
  const withPortrait = { ...s, about: { ...s.about, photo: '/assets/uploads/ema.webp' } };
  assert.match(hero(withPortrait), /<span class="av"><img src="[^"]*\/assets\/uploads\/ema\.webp" alt=""/, 'the About portrait is the face on the label');
  assert.ok(!hero({ ...s, hero: { ...s.hero, hostName: '' } }).includes('class="host"'), 'no label without a name');
  assert.match(hero(DEFAULT_SETTINGS, 'sr'), /<b>Ема<\/b>/, 'the name follows the Serbian script');
});

await test('Hero from before November 2026 keeps its first photo', () => {
  const old = structuredClone(DEFAULT_SETTINGS);
  delete old.hero.photo;
  delete old.hero.photoAlt;
  old.hero.photos = [{ src: '/assets/uploads/a.webp', alt: { sl: 'Torta' }, caption: { sl: 'Rojstni dan!' } }, { src: '/assets/uploads/b.webp' }];
  old.hero.details = [{ term: { sl: 'Kje' }, value: { sl: 'Doma' } }];
  const n = normalizeSettings(old);
  assert.equal(n.hero.photo, '/assets/uploads/a.webp');
  assert.equal(n.hero.photoAlt.sl, 'Torta');
  assert.ok(!('photos' in n.hero) && !('details' in n.hero) && !('showDate' in n.hero), 'the old fields are dropped');
  const cleared = normalizeSettings({ ...DEFAULT_SETTINGS, hero: { ...DEFAULT_SETTINGS.hero, photo: '' } });
  assert.equal(cleared.hero.photo, '', 'a removed photo stays removed');
});

await test('Booking form: topics, optional questions, required fields and a honeypot', () => {
  const s = withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' });
  let html = site(s)['index.html'];
  for (const t of ['party', 'sport', 'event']) assert.ok(html.includes(`data-for="${t}"`), `topic ${t}`);
  assert.match(html, /<input type="radio" name="zanima" value="Rojstni dan" data-topic="party" checked>/);
  assert.match(html, /name="ime" type="text"[^>]*required/);
  assert.match(html, /name="kontakt" type="text"[^>]*required/);
  assert.match(html, /id="f-p-date" name="datum" type="date" data-need/);
  assert.match(html, /data-honeypot/);
  assert.match(html, /<option value="Veliki paket">Veliki paket<\/option>/);
  assert.match(html, /data-paket="Veliki paket"/, 'package buttons preselect their package');
  assert.ok(html.includes('name="cas"') && html.includes('name="odgovor"') && html.includes('name="kje"') && html.includes('name="kraj"'));
  assert.ok(!/<(input|select|textarea)[^>]*name="[^"]*(otrok_ime|ime_otroka)/.test(html), 'never asks for children’s names');

  s.form = { ...s.form, topics: { party: true, sport: false, event: false }, ask: { time: false, where: false, town: false, reply: false } };
  html = site(s)['index.html'];
  assert.ok(!html.includes('data-for="sport"') && !html.includes('name="cas"') && !html.includes('name="odgovor"') && !html.includes('name="kje"'));
  assert.match(html, /<input type="hidden" name="zanima" value="Rojstni dan" data-topic="party">/, 'one topic needs no choice');

  const noClasses = withContact(structuredClone(DEFAULT_SETTINGS), { email: 'ema@example.com' });
  sectionOf(noClasses, 'schedule').enabled = false;
  assert.ok(!site(noClasses)['index.html'].includes('data-for="sport"'), 'sports classes need their section');

  const slots = withContact(structuredClone(DEFAULT_SETTINGS), { email: 'ema@example.com' });
  slots.schedule.items = [{ title: { sl: '4–6 let', en: '', hr: '', sr: '' }, day: 'tue', when: { sl: '', en: '', hr: '', sr: '' }, time: '17.00', place: { sl: '', en: '', hr: '', sr: '' }, note: { sl: '', en: '', hr: '', sr: '' } }];
  const withSlots = site(slots)['index.html'];
  assert.match(withSlots, /<option value="Ob torkih ob 17\.00 · 4–6 let">/);
  assert.match(withSlots, /<span class="day">Ob torkih<\/span><span class="time">17\.00<\/span>/);
});

await test('Privacy policy lists exactly what the form asks', () => {
  const s = withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' });
  const all = site(s)['zasebnost/index.html'];
  assert.ok(all.includes('starost otroka') && all.includes('število otrok') && all.includes('vrsta dogodka'));
  s.form = { ...s.form, topics: { party: true, sport: false, event: false }, ask: { time: false, where: false, town: false, reply: false } };
  const fewer = site(s)['zasebnost/index.html'];
  assert.ok(!fewer.includes('vrsta dogodka') && !fewer.includes('okvirna ura') && !fewer.includes('kako želite odgovor'));
});

await test('Contact tiles and the quick bar follow the phone number', () => {
  const none = site(DEFAULT_SETTINGS)['index.html'];
  assert.ok(!none.includes('wa.me') && !none.includes('class="quick'));
  const html = site(withContact(DEFAULT_SETTINGS, { phone: '041 123 456', viber: false }))['index.html'];
  assert.match(html, /href="tel:\+38641123456"/);
  assert.match(html, /href="https:\/\/wa\.me\/38641123456"/);
  assert.ok(!html.includes('viber://'), 'viber switched off');
  assert.match(html, /<aside class="mbar"[^>]*><a class="btn icon-btn" href="tel:\+38641123456">/);
  const off = withContact(DEFAULT_SETTINGS, { phone: '041 123 456' });
  off.floating = { ...off.floating, enabled: false };
  assert.ok(!site(off)['index.html'].includes('class="mbar"'));
});

await test('Sections: switched-off and empty ones leave the page and the menu', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  const live = site(s)['index.html'];
  assert.ok(!live.includes('id="ponudba"') && !live.includes('href="#ponudba"'), 'extra services are off by default');
  assert.ok(!live.includes('id="mnenja"'), 'reviews are hidden until there are some');
  const preview = renderPage(normalizeSettings(s), 'home', 'sl', { preview: true });
  assert.ok(preview.includes('class="preview-empty"'), 'the preview explains empty sections');
  sectionOf(s, 'faq').enabled = false;
  s.gallery.images = [{ src: '/assets/uploads/a.webp', alt: { sl: 'Balon', en: '', hr: '', sr: '' }, caption: { sl: 'Baloni!', en: '', hr: '', sr: '' } }];
  const after = site(s)['index.html'];
  assert.ok(!after.includes('id="vprasanja"') && !after.includes('href="#vprasanja"'));
  assert.ok(after.includes(`<img src="${BASE}/assets/uploads/a.webp" alt="Balon"`));
  assert.ok(after.includes('data-caption="Baloni!"'));
  s.gallery.images = [];
  assert.ok(!site(s)['index.html'].includes('id="utrinki"'), 'an empty gallery is hidden');
});

await test('Section order follows the settings, and bands keep their scalloped edges', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  const faq = s.sections.findIndex((x) => x.id === 'faq');
  s.sections.unshift(...s.sections.splice(faq, 1));
  const html = site(s)['index.html'];
  assert.ok(html.indexOf('id="vprasanja"') < html.indexOf('id="program"'));
  assert.match(html, /<section class="band sec-packages"[^>]*data-bg="band">/);
  assert.match(html, /<section class="section sec-faq"[^>]*data-bg="paper">/);
});

await test('Privacy policy names the business, the form service and the supervisory authority', () => {
  const s = withContact(withForm(DEFAULT_SETTINGS, { provider: 'formspree', formspree: { formId: 'abcd1234' } }), { email: 'ema@example.com' });
  s.business = { name: 'Ema Novak s.p.', address: 'Ulica 1, 1000 Ljubljana', registration: '1234567000', taxNumber: '12345678', vatId: '' };
  const files = site(s);
  for (const f of ['zasebnost/index.html', 'en/privacy/index.html', 'hr/privatnost/index.html', 'sr/privatnost/index.html']) {
    assert.ok(files[f].includes('Ema Novak s.p.') && files[f].includes('Formspree') && files[f].includes('ip-rs.si'), f);
  }
  assert.match(files['index.html'], /Matična številka: 1234567000/);
});

await test('Every preset passes WCAG AA for text and buttons, and derived colours stay readable', () => {
  for (const [id, preset] of Object.entries(PRESETS)) {
    for (const check of contrastReport(preset.colors)) assert.ok(check.pass, `${id}: ${check.label} is ${check.ratio.toFixed(2)}:1`);
    const c = preset.colors;
    const vars = themeColors(c);
    assert.ok(contrast(vars['--danger'], c.bg) >= 4.5, `${id}: error text ${vars['--danger']}`);
    for (const key of ['coral', 'gold', 'sage', 'sky', 'lilac']) assert.ok(contrast(vars[`--${key}-ink`], c.surface) >= 4.5, `${id}: ${key} text on cards`);
    assert.ok(contrast(vars['--field'], c.surface) >= 3 && contrast(vars['--field'], c.bg) >= 3, `${id}: form field borders`);
    assert.ok(contrast(vars['--on-footer-2'], vars['--footer']) >= 4.5, `${id}: footer text`);
  }
});

await test('Colour schemes are grouped and described, and none repeats another', () => {
  const ids = Object.keys(PRESETS);
  for (const [id, preset] of Object.entries(PRESETS)) {
    assert.ok(PRESET_GROUPS[preset.group], `${id} has a group`);
    assert.ok(preset.note && preset.note.length <= 80, `${id} has a short description`);
  }
  for (const group of Object.keys(PRESET_GROUPS)) assert.ok(ids.some((id) => PRESETS[id].group === group), `${group} is not empty`);
  // No two schemes share the same band and button colours.
  const looks = ids.map((id) => `${PRESETS[id].colors.alt} ${PRESETS[id].colors.accent}`);
  assert.equal(new Set(looks).size, ids.length);
  for (const id of ['glina', 'soncek', 'balon', 'sivka', 'zima']) {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.theme = { ...s.theme, preset: id, colors: { ...PRESETS[id].colors } };
    assert.equal(normalizeSettings(s).theme.preset, id, `${id} survives a save`);
  }
});

await test('Theme CSS carries the fonts from the base path and the derived colours', () => {
  const css = site(DEFAULT_SETTINGS)['assets/css/theme.css'];
  assert.match(css, new RegExp(`url\\('${BASE}/assets/fonts/dm-serif-display-latin-400-normal\\.woff2'\\)`));
  assert.match(css, /font-style: italic;/, 'italic headings use the real italic');
  assert.match(css, /caveat-latin-700-normal\.woff2/, 'the handwriting font is always there');
  assert.match(css, /--coral-50: #[0-9a-f]{6};/);
  assert.match(css, /--sky-ink: #[0-9a-f]{6};/);
  const bolder = site({ ...DEFAULT_SETTINGS, theme: { ...DEFAULT_SETTINGS.theme, colors: { ...DEFAULT_SETTINGS.theme.colors, coral: '#ff0000' } } })['assets/css/theme.css'];
  assert.match(bolder, /--coral: #ff0000;/);
});

await test('Decorations can be switched off', () => {
  const on = site(DEFAULT_SETTINGS)['index.html'];
  assert.ok(on.includes('class="garland"') && on.includes('class="hero confetti"') && on.includes('data-edges="scallop"') && on.includes('data-motion="on"'));
  assert.ok(on.includes('<filter id="boil-1"') && on.includes('<filter id="boil-3"'), 'the line boil filter is on the home page');
  assert.ok(!site(DEFAULT_SETTINGS)['zasebnost/index.html'].includes('id="boil-'), 'and only there');
  const s = structuredClone(DEFAULT_SETTINGS);
  s.theme = { ...s.theme, garland: false, confetti: false, scallops: false, animations: false };
  const off = site(s)['index.html'];
  assert.ok(!off.includes('class="garland"') && !off.includes(' confetti"') && off.includes('data-edges="plain"') && off.includes('data-motion="off"'));
  assert.ok(!off.includes('id="boil-'), 'no line boil when animations are off');
});

await test('Click-to-edit markers only in the preview', () => {
  const n = normalizeSettings(DEFAULT_SETTINGS);
  assert.ok(!site(DEFAULT_SETTINGS)['index.html'].includes('data-edit'));
  const preview = renderPage(n, 'home', 'en', { preview: true });
  assert.ok(preview.includes('data-edit="hero.title"') && preview.includes('data-preview'));
  assert.ok(preview.includes('data-edit="hero.photo"') && preview.includes('data-edit="hero.plan.0.text"') && preview.includes('data-edit="steps.items.0.title"'));
  const s = structuredClone(DEFAULT_SETTINGS);
  s.hero.title.en = '';
  assert.match(renderPage(normalizeSettings(s), 'home', 'en', { preview: true }), /data-edit="hero\.title"[^>]*data-missing/);
});

await test('Privacy policy never names an empty form service', () => {
  const check = (s, label) => {
    const files = site(s);
    for (const file of ['zasebnost/index.html', 'en/privacy/index.html', 'hr/privatnost/index.html', 'sr/privatnost/index.html']) {
      assert.doesNotMatch(files[file], /(storitvi|to|servisu) ,|<p>\s*<\/p>/, `${label}: ${file}`);
    }
  };
  check(DEFAULT_SETTINGS, 'no email yet');
  check(withForm(DEFAULT_SETTINGS, { provider: 'formspree', formspree: { formId: 'not an id' } }), 'Formspree with an invalid id');
  const ready = site(withContact(DEFAULT_SETTINGS, { email: 'ema@example.si' }));
  assert.match(ready['zasebnost/index.html'], /se odpre vaš e-poštni program/);
});

await test('Search engines get the brand name, with the registered business as its legal name', () => {
  const ld = (s) => JSON.parse(site(s)['index.html'].match(/<script type="application\/ld\+json">(.*?)<\/script>/s)[1]);
  const plain = ld(DEFAULT_SETTINGS);
  assert.equal(plain.name, DEFAULT_SETTINGS.site.name);
  assert.equal(plain.legalName, undefined);
  const s = structuredClone(DEFAULT_SETTINGS);
  s.business = { name: 'Ema Novak s.p.', address: 'Glavna 1\n1000 Ljubljana', registration: '1234567000', taxNumber: '12345678', vatId: 'SI12345678' };
  const full = ld(s);
  assert.equal(full.name, DEFAULT_SETTINGS.site.name);
  assert.equal(full.legalName, 'Ema Novak s.p.');
  assert.equal(full.taxID, '12345678');
  assert.equal(full.vatID, 'SI12345678');
  assert.equal(full.address.streetAddress, 'Glavna 1, 1000 Ljubljana');
});

await test('Phones get PNG home-screen icons; an uploaded icon replaces them', () => {
  const files = site(DEFAULT_SETTINGS);
  assert.match(files['index.html'], new RegExp(`<link rel="apple-touch-icon" href="${BASE}/assets/img/icon-180\\.png\\?v=v">`));
  const icons = JSON.parse(files['site.webmanifest']).icons;
  assert.deepEqual(icons.filter((i) => i.type === 'image/png').map((i) => `${i.sizes} ${i.purpose ?? 'any'}`), ['192x192 any', '512x512 any', '512x512 maskable']);
  assert.ok(icons.every((i) => i.src.endsWith('?v=v')), 'icons are versioned');
  for (const size of ICON_SIZES) {
    const png = iconPng(normalizeSettings(DEFAULT_SETTINGS).theme.colors, size);
    assert.equal(png.subarray(1, 4).toString(), 'PNG');
    assert.equal(png.readUInt32BE(16), size);
    assert.equal(png.readUInt32BE(20), size);
  }
  const custom = structuredClone(DEFAULT_SETTINGS);
  custom.theme.favicon = '/assets/img/uploads/ikona.png';
  const withIcon = site(custom);
  assert.match(withIcon['index.html'], /<link rel="apple-touch-icon" href="[^"]*\/uploads\/ikona\.png">/);
  assert.equal(JSON.parse(withIcon['site.webmanifest']).icons.length, 1);
});

await test('Serbian: Cyrillic on the page, Latin where it belongs', () => {
  assert.equal(toCyrillic('Ljubljana, NJIVA, džep, Šta ćete?'), 'Љубљана, ЊИВА, џеп, Шта ћете?');
  assert.equal(toCyrillic('Pišite na Viber ili WhatsApp. Više u {privacy}.'), 'Пишите на Viber или WhatsApp. Више у {privacy}.');
  assert.equal(toCyrillic('[link](https://example.com/a-b) <a href="https://x.si">x</a> ema@example.com'), '[линк](https://example.com/a-b) <a href="https://x.si">x</a> ema@example.com');
  assert.equal(toCyrillic('Већ ћирилица'), 'Већ ћирилица');
  assert.equal(toCyrillic('Otroško animiranje Ema | Dečje zabave', ['Otroško animiranje Ema']), 'Otroško animiranje Ema | Дечје забаве');
  const files = site(DEFAULT_SETTINGS);
  const sr = files['sr/index.html'];
  assert.ok(sr.includes('Otroško animiranje Ema'), 'the site name stays in Latin');
  assert.ok(!/>[^<]*(Proverite|Rođendan|zabav)[^<]*</.test(sr), 'no Latin Serbian text left on the page');
  assert.ok(files['sr/privatnost/index.html'].includes('Ваша права'));
  assert.match(sr, /<link rel="preload" href="[^"]+prata-core-cyrillic-400-normal\.woff2"/, 'the Serbian page preloads the Cyrillic heading font');
  assert.match(files['hr/index.html'], /<link rel="preload" href="[^"]+dm-serif-display-core-400-normal\.woff2"/);
  // An untranslated Serbian text shows the Croatian one, in Cyrillic.
  const s = structuredClone(DEFAULT_SETTINGS);
  s.hero.text.sr = '';
  assert.ok(site(s)['sr/index.html'].includes('програм за сву дјецу'));
  // Cyrillic font files only for Cyrillic letters, so other pages never download them.
  const css = themeCss(normalizeSettings(DEFAULT_SETTINGS).theme);
  assert.match(css, /src: url\('\/assets\/fonts\/prata-core-cyrillic-400-normal\.woff2'\) format\('woff2'\);\n  unicode-range: U\+0402,/);
});

await test('Settings from before Croatian and Serbian were split move to Croatian', () => {
  const old = structuredClone(DEFAULT_SETTINGS);
  old.schemaVersion = 2;
  old.languages = { en: old.languages.en, sh: { enabled: false, label: 'Hrvatski / Srpski', short: 'HR/SR', flags: ['hr', 'rs', 'ba'] } };
  old.hero.text = { sl: 'Zabave', en: 'Parties', sh: 'Zabave za djecu' };
  old.faq.items[0].q = { sl: 'Vprašanje?', en: 'Question?', sh: 'Pitanje?' };
  const n = normalizeSettings(old);
  assert.equal(n.schemaVersion, 3);
  assert.deepEqual(n.languages.hr, { enabled: false, label: 'Hrvatski', short: 'HR', flags: ['hr', 'ba'] });
  assert.equal(n.languages.sr.enabled, false);
  assert.deepEqual(n.hero.text, { sl: 'Zabave', en: 'Parties', hr: 'Zabave za djecu', sr: '' });
  assert.equal(n.faq.items[0].q.hr, 'Pitanje?');
  assert.ok(!JSON.stringify(n).includes('"sh"'));
});

await test('Terms draft: never published by itself, placeholders flagged until filled in', () => {
  assert.equal(DEFAULT_SETTINGS.terms.enabled, false);
  assert.equal(Object.keys(site(DEFAULT_SETTINGS)).some((f) => /pogoji|terms|uvjeti/.test(f)), false);
  for (const lang of LANGS) assert.ok(placeholders(TERMS_DRAFT[lang]).length >= 5, lang);
  assert.deepEqual(placeholders('[povezava](https://ema.si) in [znesek] €'), ['[znesek]']);
  const s = structuredClone(DEFAULT_SETTINGS);
  s.terms = { ...s.terms, enabled: true, body: structuredClone(TERMS_DRAFT) };
  const files = site(s);
  assert.match(files['pogoji/index.html'], /<h3>Odpoved in sprememba termina<\/h3>/);
  assert.match(files['en/terms/index.html'], /<li>Food, drinks and the cake are up to you\.<\/li>/);
  assert.match(files['sr/uslovi/index.html'], /<li>За храну, пиће и торту побрините се сами\.<\/li>/);
  assert.match(files['index.html'], new RegExp(`href="${BASE}/pogoji/"`));
  const item = (x) => setupChecklist(normalizeSettings(x)).find((i) => i.id === 'terms');
  assert.equal(item(s).done, false);
  for (const lang of LANGS) s.terms.body[lang] = s.terms.body[lang].replace(/\[[^\]\n]+\](?!\()/g, '7');
  assert.equal(item(s).done, true);

  // A switched-off language does not hold the checklist back.
  const off = structuredClone(s);
  off.terms.body.hr = TERMS_DRAFT.hr;
  assert.equal(item(off).done, false);
  off.languages.hr.enabled = false;
  assert.equal(item(off).done, true);

  // Switched on but empty: no page, no footer link, not done.
  const empty = structuredClone(DEFAULT_SETTINGS);
  empty.terms.enabled = true;
  const emptyFiles = site(empty);
  assert.equal(Object.keys(emptyFiles).some((f) => /pogoji|terms|uvjeti/.test(f)), false);
  assert.doesNotMatch(emptyFiles['index.html'], /\/pogoji\//);
  assert.equal(item(empty).done, false);
});

await test('Form messages keep the number for the browser to fill in', () => {
  const files = site(withContact(DEFAULT_SETTINGS, { email: 'ema@example.si' }));
  assert.match(files['index.html'], /data-msg-kidsmax="Za več kot \{n\} otrok/);
  assert.doesNotMatch(files['index.html'], /\{(name|phone|privacy)\}/);
});

await test('Photos come in sizes that fit their frames; the lightbox still opens the full photo', async () => {
  assert.equal(renditionPath('/assets/uploads/a-k3j.webp', 480), '/assets/uploads/a-k3j-480w.webp');
  assert.deepEqual(renditionWidths(1800), [128, 320, 480, 640, 800]);
  assert.deepEqual(renditionWidths(900), [128, 320, 480, 640], 'no copy within 15% of the photo itself');
  assert.deepEqual(renditionWidths(140), []);

  const sample = (file) => readFile(new URL(`../public/assets/img/sample/${file}`, import.meta.url));
  assert.deepEqual(imageSize(await sample('hero-party.webp')), [600, 750]);
  assert.deepEqual(imageSize(await sample('share.jpg')), [1200, 630]);
  assert.deepEqual(imageSize(iconPng(DEFAULT_SETTINGS.theme.colors, 180)), [180, 180]);
  assert.deepEqual(imageSize(Buffer.from('not an image, only some text that is long enough')), [0, 0]);

  // The build finds the copies next to a photo: smallest first, the photo itself last.
  const dir = await mkdtemp(path.join(tmpdir(), 'renditions-'));
  try {
    await mkdir(path.join(dir, 'assets', 'uploads'), { recursive: true });
    await writeFile(path.join(dir, 'assets', 'uploads', 'a.webp'), await sample('gallery-cake.webp'));
    await writeFile(path.join(dir, 'assets', 'uploads', 'a-480w.webp'), await sample('gallery-cake-480w.webp'));
    await writeFile(path.join(dir, 'assets', 'uploads', 'b.webp'), await sample('gallery-cake.webp'));
    assert.deepEqual(await findRenditions(dir), { '/assets/uploads/a.webp': [['/assets/uploads/a-480w.webp', 480], ['/assets/uploads/a.webp', 900, 900]] });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  // The sample photos ship with their copies, so the default site gets them too.
  const photos = [...new Set(samplePhotosInUse(normalizeSettings(DEFAULT_SETTINGS)))].filter((p) => p.endsWith('.webp'));
  assert.ok(photos.length >= 7);
  for (const p of photos) {
    const [width] = imageSize(await readFile(new URL(`../public${p}`, import.meta.url)));
    for (const w of renditionWidths(width)) await access(new URL(`../public${renditionPath(p, w)}`, import.meta.url));
  }

  const s = structuredClone(DEFAULT_SETTINGS);
  s.gallery.images = [{ src: '/assets/uploads/a.webp', alt: { sl: 'Torta', en: '', hr: '', sr: '' }, caption: { sl: '', en: '', hr: '', sr: '' } }];
  const images = { '/assets/uploads/a.webp': [['/assets/uploads/a-480w.webp', 480], ['/assets/uploads/a.webp', 900]] };
  const html = renderSite(normalizeSettings(s), { version: 'v', images })['index.html'];
  const u = `${BASE}/assets/uploads`;
  assert.ok(html.includes(`<a class="polaroid" href="${u}/a.webp"`), 'the lightbox opens the full photo');
  assert.ok(html.includes(`<img src="${u}/a.webp" alt="Torta" srcset="${u}/a-480w.webp 480w, ${u}/a.webp 900w" sizes="(max-width: 47.5em) and (min-resolution: 2.5dppx) calc(44vw - 16px), (max-width: 47.5em) calc(58vw - 20px), 200px" loading="lazy"`));
  assert.ok(!site(s)['index.html'].includes('srcset='), 'a photo without copies is a plain <img>');
  // A wide photo is cut to the square frame, so it is drawn wider than the frame and needs more pixels.
  const wide = { '/assets/uploads/a.webp': [['/assets/uploads/a-480w.webp', 480], ['/assets/uploads/a.webp', 1500, 1000]] };
  assert.ok(renderSite(normalizeSettings(s), { version: 'v', images: wide })['index.html'].includes('(max-width: 47.5em) calc(1.50 * (58vw - 20px)), calc(1.50 * (200px))"'));
  // Photos on the first screen load right away, the big one first.
  const hero = html.match(/<section class="hero[\s\S]*?<\/section>/)[0];
  assert.match(hero, /<img [^>]*fetchpriority="high" decoding="async">/);
  assert.doesNotMatch(hero, /loading="lazy"/);
});

// The editor and the page script only run in the browser, so nothing else would notice a module that fails to
// parse (a name declared twice) or imports a name its source no longer exports: the editor would just be blank.
await test('Browser modules parse and every named import exists', async () => {
  const { execFileSync } = await import('node:child_process');
  const { readdirSync } = await import('node:fs');
  const { fileURLToPath } = await import('node:url');
  const here = (p) => new URL(`../${p}`, import.meta.url);
  const files = [...readdirSync(here('public/admin')).filter((f) => f.endsWith('.js')).map((f) => `public/admin/${f}`), 'public/assets/js/site.js'];
  for (const file of files) {
    execFileSync(process.execPath, ['--check', fileURLToPath(here(file))], { stdio: 'pipe' });
    const source = await readFile(here(file), 'utf8');
    for (const [, names, spec] of source.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^']+)'/g)) {
      // The editor imports the shared modules from where the build publishes them (assets/lib = src/).
      const target = spec.startsWith('../assets/lib/') ? `src/${spec.slice('../assets/lib/'.length)}` : path.posix.join(path.posix.dirname(file), spec);
      if (target.endsWith('deploy.mjs')) continue; // written by the build
      const exported = await readFile(here(target), 'utf8');
      for (const name of names.split(',').map((n) => n.trim().split(/\s+as\s+/)[0]).filter(Boolean)) {
        assert.match(exported, new RegExp(`export\\s+(?:async\\s+)?(?:const|let|function\\*?|class)\\s+${name}\\b|export\\s*\\{[^}]*\\b${name}\\b`), `${file} imports ${name} from ${spec}, which does not export it`);
      }
    }
  }
});

await test('Editor passwords: long, not guessable, and suggested ones always pass', async () => {
  assert.ok(MIN_PASSWORD >= 15);
  for (const weak of ['kratko-geslo', 'aaaaaaaaaaaaaaaaaaaa', 'abababababababab', 'Ema2026rojstni!x', 'moje-geslo-za-stran', 'otrosko-animiranje', 'zebra-kompas-1987x', 'ema-balon-torta-zmaj', 'qwertzuiop-zmaj!']) {
    assert.ok(passwordProblem(weak), `${weak} is refused`);
  }
  assert.equal(passwordProblem('tema-sonce-kolo-gozd'), '', 'a word that merely contains "ema" is fine');
  assert.ok(WORDS.length >= 256 && WORDS.every((w) => /^[a-z]{3,12}$/.test(w)) && new Set(WORDS).size === WORDS.length, 'word list: 256+ unique plain words');
  for (let i = 0; i < 2000; i++) {
    const p = suggestPassword();
    assert.match(p, /^([a-z]+-){5}\d\d$/);
    assert.equal(passwordProblem(p), '', `suggested ${p} passes`);
  }
  const blob = await encryptToken('github_pat_example', 'zebra-kompas-hruska-boben-lipa-47', 'Ema');
  assert.equal(await decryptToken(blob, 'zebra-kompas-hruska-boben-lipa-47'), 'github_pat_example');
  assert.equal(await decryptToken(blob, 'zebra-kompas-hruska-boben-lipa-48'), null);
});

await test('security.txt only on a domain of its own, with a valid Expires', () => {
  const repo = { owner: 'elarion-game-dev', repo: 'otrosko-animiranje-ema', branch: 'main' };
  const now = new Date('2026-11-09T12:00:00Z');
  const onPages = renderSite(normalizeSettings(DEFAULT_SETTINGS), { version: 'v', repo, now });
  assert.equal(onPages['.well-known/security.txt'], undefined, 'not under a github.io sub-path');
  const own = structuredClone(DEFAULT_SETTINGS);
  own.site.url = 'https://www.example.si';
  const txt = renderSite(normalizeSettings(own), { version: 'v', repo, now })['.well-known/security.txt'];
  assert.match(txt, /^Contact: https:\/\/github\.com\/elarion-game-dev\/otrosko-animiranje-ema\/security\/advisories\/new$/m);
  assert.match(txt, /^Expires: 2027-11-09T00:00:00Z$/m);
  assert.match(txt, /^Canonical: https:\/\/www\.example\.si\/\.well-known\/security\.txt$/m);
});

await test('The public script keeps nothing in the browser, as the privacy policy says', async () => {
  const scripts = await Promise.all(['site.js', 'start.js'].map((f) => readFile(new URL(`../public/assets/js/${f}`, import.meta.url), 'utf8')));
  for (const script of scripts) assert.doesNotMatch(script, /localStorage|sessionStorage|indexedDB|document\.cookie|cookieStore|caches\.|serviceWorker/);
  const policy = site(DEFAULT_SETTINGS);
  assert.ok(policy['zasebnost/index.html'].includes('v vaš brskalnik ne shranjuje ničesar'));
  assert.ok(policy['en/privacy/index.html'].includes('stores nothing in your browser'));
});

await test('Uploaded photos: the ones in use are found, their copies kept, the rest let go', async () => {
  const { UPLOADS_DIR, dropUploads, photoCount, uploadKeeper, usedUploads } = await import('../public/admin/uploads.js');
  const u = (name) => `${UPLOADS_DIR}/${name}`;
  const none = { sl: '', en: '', hr: '', sr: '' };
  const s = structuredClone(DEFAULT_SETTINGS);
  s.about.photo = '/assets/uploads/ema-k3j2.webp';
  s.gallery.images = [{ src: '/assets/uploads/torta-a1b2.webp', alt: none, caption: none }, { src: '/assets/uploads/baloni-c3d4.webp', alt: none, caption: none }];
  s.about.text = { ...s.about.text, sl: 'Več na [fotografiji](/assets/uploads/v-povezavi-e5f6.webp).', en: 'See /assets/uploads/v-stavku-g7h8.jpg.' };
  const n = normalizeSettings(s);
  assert.deepEqual([...usedUploads(n)].sort(), ['/assets/uploads/baloni-c3d4.webp', '/assets/uploads/ema-k3j2.webp', '/assets/uploads/torta-a1b2.webp'], 'picture fields only; sample photos are not uploads');

  const keep = uploadKeeper(JSON.stringify(n));
  for (const name of ['ema-k3j2.webp', 'ema-k3j2-480w.webp', 'ema-k3j2-128w.avif', 'ema-k3j2.avif', 'v-povezavi-e5f6.webp', 'v-stavku-g7h8.jpg', 'v-stavku-g7h8-320w.jpg', '.gitkeep', 'opombe.txt']) {
    assert.ok(keep(u(name)), `${name} stays`);
  }
  for (const name of ['stara-z9y8.webp', 'stara-z9y8-320w.webp', 'ema-k3j.webp', 'ema-k3j2x.jpg', 'ema.png']) assert.ok(!keep(u(name)), `${name} goes`);
  assert.equal(photoCount([u('stara-z9y8.webp'), u('stara-z9y8-320w.webp'), u('stara-z9y8-480w.webp'), u('druga-q1w2.jpg')]), 2, 'copies are not counted as photos');

  const dropped = dropUploads(structuredClone(n), ['/assets/uploads/torta-a1b2.webp', '/assets/uploads/ema-k3j2.webp']);
  assert.equal(dropped.about.photo, '');
  assert.deepEqual(dropped.gallery.images.map((i) => i.src), ['/assets/uploads/baloni-c3d4.webp']);
  assert.equal(dropped.hero.photo, n.hero.photo, 'other pictures are left alone');
  assert.deepEqual(normalizeSettings(dropped), dropped, 'still valid settings');
});

// The editor only runs in a browser against GitHub, so its commits are checked against a stand-in for the API.
await test('Editor commits: no-reply author, unused photos deleted, missing photos refused', async () => {
  const { GitHub, MissingError } = await import('../public/admin/github.js');
  const { UPLOADS_DIR, uploadKeeper } = await import('../public/admin/uploads.js');
  const u = (name) => `${UPLOADS_DIR}/${name}`;
  const state = { tree: [], truncated: false, posted: null, commit: null, moved: false };
  const reply = (data) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, { method = 'GET', body, headers } = {}) => {
    const { origin, pathname } = new URL(url);
    assert.equal(origin, 'https://api.github.com', 'the token only ever goes to GitHub');
    assert.equal(headers.Authorization, 'Bearer secret-token');
    const path = pathname.replace('/repos/owner/site', '');
    const sent = body ? JSON.parse(body) : null;
    if (path === '/user') return reply({ id: 42, login: 'ema-test', name: 'Ema Novak', email: 'private.address@example.com' });
    if (path === '/git/ref/heads/main') return reply({ object: { sha: 'head' } });
    if (path === '/git/commits/head') return reply({ tree: { sha: 'tree0' } });
    if (path === '/contents/content/site.json') return reply({ sha: 'settings0' });
    if (path === '/git/trees/tree0') return reply({ truncated: state.truncated, tree: [{ path: 'public/assets/uploads', type: 'tree' }, ...state.tree.map((p) => ({ path: p, type: 'blob' }))] });
    if (path === '/git/blobs' && method === 'POST') return reply({ sha: `blob-${sent.content.length}` });
    if (path === '/git/trees' && method === 'POST') return (state.posted = sent), reply({ sha: 'tree1' });
    if (path === '/git/commits' && method === 'POST') return (state.commit = sent), reply({ sha: 'commit1' });
    if (path === '/git/refs/heads/main' && method === 'PATCH') return (state.moved = true), reply({});
    throw new Error(`unexpected request: ${method} ${path}`);
  };
  try {
    const gh = new GitHub({ token: 'secret-token', owner: 'owner', repo: 'site', branch: 'main' });
    const json = JSON.stringify({ about: { photo: '/assets/uploads/ema-k3j2.webp' }, gallery: { images: [{ src: '/assets/uploads/torta-a1b2.webp' }] } });
    const publish = () =>
      gh.commit({
        message: 'Urejanje',
        files: [{ path: 'content/site.json', content: json, encoding: 'utf-8' }, { path: u('torta-a1b2.webp'), content: 'AAAA', encoding: 'base64' }],
        expect: { path: 'content/site.json', sha: 'settings0' },
        folder: { dir: UPLOADS_DIR, needs: [u('ema-k3j2.webp'), u('torta-a1b2.webp')], keep: uploadKeeper(json) },
      });
    const deletions = () => state.posted.tree.filter((entry) => entry.sha === null).map((entry) => entry.path).sort();

    state.tree = ['content/site.json', 'public/assets/img/sample/hero-play.webp', u('.gitkeep'), u('ema-k3j2.webp'), u('ema-k3j2-480w.webp'), u('stara-z9y8.webp'), u('stara-z9y8-320w.webp')];
    const first = await publish();
    assert.deepEqual(state.commit.author, { name: 'ema-test', email: '42+ema-test@users.noreply.github.com' });
    assert.equal(state.commit.committer, undefined, 'GitHub then uses the author as the committer');
    assert.ok(!JSON.stringify(state.commit).includes('private.address'), 'the account email never reaches a commit');
    assert.deepEqual(deletions(), [u('stara-z9y8-320w.webp'), u('stara-z9y8.webp')], 'only the unused photo and its copy are deleted');
    assert.deepEqual([...first.removed].sort(), deletions());
    assert.equal(state.posted.tree.filter((entry) => entry.sha !== null).length, 2, 'the settings and the new photo are written');
    assert.ok(state.moved);

    // A photo the settings show is not in the repository (deleted earlier, brought back by Undo): nothing is committed.
    state.tree = state.tree.filter((p) => p !== u('ema-k3j2.webp'));
    Object.assign(state, { posted: null, commit: null, moved: false });
    await assert.rejects(publish(), (error) => error instanceof MissingError && error.paths.join() === u('ema-k3j2.webp'));
    assert.ok(!state.posted && !state.commit && !state.moved, 'a refused publish changes nothing');

    // GitHub cut the listing short: publish, but delete nothing on a guess.
    state.truncated = true;
    assert.deepEqual((await publish()).removed, []);
    assert.deepEqual(deletions(), []);

    // Other commits (the password file) leave the photos alone and carry the same author.
    Object.assign(state, { truncated: false, posted: null, commit: null });
    const other = await gh.commit({ message: 'Novo geslo', files: [{ path: 'public/admin/access.json', content: '{}', encoding: 'utf-8' }] });
    assert.deepEqual(other.removed, []);
    assert.deepEqual(deletions(), []);
    assert.equal(state.commit.author.email, '42+ema-test@users.noreply.github.com');
  } finally {
    globalThis.fetch = realFetch;
  }
});

await test('content/site.json renders', async () => {
  const committed = normalizeSettings(JSON.parse(await readFile(new URL('../content/site.json', import.meta.url), 'utf8')));
  const files = renderSite(committed, { version: 'v' });
  assert.ok(files['index.html'].includes('<h1'));
});

// --- speed -----------------------------------------------------------------------------------

await test('The small core fonts cover every text of the site, and the full files the rest', async () => {
  const inRanges = (text) => {
    const ranges = parseRanges(text);
    return (code) => ranges.some(([from, to]) => code >= from && code <= to);
  };
  const latin = inRanges(CORE_LATIN);
  const cyrillic = inRanges(CORE_CYRILLIC);
  // Only the wording that ships with the site must fit. The live content is not checked here: these tests run before
  // every publish, and an ö in a name must never stop one (the full files are there for it).
  const missing = new Set();
  for (const [file, html] of Object.entries(site(DEFAULT_SETTINGS))) {
    if (!file.endsWith('.html')) continue;
    const text = decode(html.replace(/<(script|svg|style)\b[^]*?<\/\1>|<[^>]+>/g, ' ')).replace(/\s/g, ' ');
    for (const c of text) if (!latin(c.codePointAt(0)) && !cyrillic(c.codePointAt(0))) missing.add(c);
  }
  assert.deepEqual([...missing], [], 'characters outside the core fonts');
  // Every character is in exactly one Latin or Cyrillic file of a font, and none got lost between core and full.
  const css = themeCss(normalizeSettings(DEFAULT_SETTINGS).theme);
  const faces = [...css.matchAll(/font-family: '([^']+)';\n  font-style: (\w+);[^}]*?unicode-range: ([^;]+);/g)].map(([, family, style, range]) => ({ key: `${family} ${style}`, has: inRanges(range) }));
  for (const char of ['A', 'č', 'Đ', '€', '„', 'ü', 'ő', 'ß', 'Ж', 'щ']) {
    for (const key of ['DM Serif Display normal', 'DM Serif Display italic', 'Nunito Sans Variable normal', 'Caveat normal']) {
      assert.equal(faces.filter((f) => f.key === key && f.has(char.codePointAt(0))).length, 1, `${char} in ${key}`);
    }
  }
  assert.ok((await readFile(new URL('../public/assets/js/site.js', import.meta.url), 'utf8')).includes(`fonts.load('700 1em ${FONTS[HAND_FONT].family}'`), 'site.js loads the handwriting font by its name');
  for (const font of Object.values(FONTS)) for (const face of font.faces) for (const key of ['latin', 'ext', 'cyr', 'core', 'coreCyr']) if (face[key]) await access(new URL(`../public/assets/fonts/${face[key]}`, import.meta.url));
});

await test('Each language preloads only the fonts its first screen needs', () => {
  const theme = normalizeSettings(DEFAULT_SETTINGS).theme;
  assert.deepEqual(preloadFonts(theme, 'sl'), ['dm-serif-display-core-400-normal.woff2', 'nunito-sans-core-wght-normal.woff2']);
  assert.deepEqual(preloadFonts(theme, 'sr'), ['prata-core-cyrillic-400-normal.woff2', 'nunito-sans-core-cyrillic-wght-normal.woff2', 'nunito-sans-core-wght-normal.woff2']);
  assert.ok(preloadFonts(theme, 'sl', { emphasis: true }).includes('dm-serif-display-core-400-italic.woff2'), 'the italic of a title with *emphasis*');
  assert.equal(preloadFonts(theme, 'sr', { emphasis: true }).length, 3, 'in Cyrillic the italic is the same file');
  assert.deepEqual(preloadFonts({ headingFont: 'system', bodyFont: 'system' }, 'sl'), []);
  assert.deepEqual(preloadFonts({ headingFont: 'nunito', bodyFont: 'nunito' }, 'en'), ['nunito-latin-wght-normal.woff2'], 'one font for both is loaded once');
  assert.match(themeCss(theme), /--font-lang: 'Lang Name', 'Nunito Sans Variable'/);
  assert.ok(!themeCss({ ...theme, bodyFont: 'nunito' }).includes('Lang Name'), 'other body fonts have no such file');
  const home = (title) => {
    const s = structuredClone(DEFAULT_SETTINGS);
    s.hero.title.sl = title;
    return site(s)['index.html'];
  };
  assert.match(home('Zabave z *Emo*'), /<link rel="preload" href="[^"]+400-italic\.woff2"/);
  assert.doesNotMatch(home('Zabave z Emo'), /<link rel="preload" href="[^"]+400-italic\.woff2"/, 'no emphasis, no italic');
  const other = structuredClone(DEFAULT_SETTINGS);
  other.hero.title.sl = 'Zabave z *Emo*';
  other.textStyles = { ...other.textStyles, heroTitle: { ...other.textStyles?.heroTitle, font: 'jost' } };
  assert.doesNotMatch(site(other)['index.html'], /<link rel="preload" href="[^"]+400-italic\.woff2"/, 'a title in a font of its own');
});

await test('Until a font arrives, the text shows in a system font of the same measures', () => {
  const css = themeCss(normalizeSettings(DEFAULT_SETTINGS).theme);
  assert.match(css, /--font-body: 'Nunito Sans Variable', 'Nunito Sans Variable Arial', 'Nunito Sans Variable Roboto', system-ui/);
  assert.match(css, /--font-display: 'DM Serif Display', 'DM Serif Display Georgia', /);
  for (const font of Object.values(FONTS)) {
    for (const name of Object.keys(font.standIns ?? {})) {
      assert.ok(css.includes(`font-family: '${font.family} ${name}';`), `${font.family} ${name}`);
      for (const face of font.standIns[name]) assert.ok(face.scale > 0.8 && face.scale < 1.2 && face.local.length && font.lines.length === 2, `${font.family} ${name}`);
    }
  }
  assert.doesNotMatch(css, /NaN|undefined/);
});

await test('The main photo is asked for at the top of the page, in the same sizes as where it stands', () => {
  const s = structuredClone(DEFAULT_SETTINGS);
  s.hero.photo = '/assets/uploads/a.webp';
  const images = { '/assets/uploads/a.webp': [['/assets/uploads/a-480w.webp', 480], ['/assets/uploads/a.webp', 900, 900]] };
  const html = renderSite(normalizeSettings(s), { images })['index.html'];
  const [, set, sizes] = html.match(/<link rel="preload" as="image" imagesrcset="([^"]+)" imagesizes="([^"]+)" fetchpriority="high">/);
  assert.ok(set.includes('a-480w.webp 480w') && html.includes(`srcset="${set}" sizes="${sizes}" fetchpriority="high"`), 'the same list, or the browser would download two');
  assert.match(renderSite(normalizeSettings(s), {})['index.html'], /<link rel="preload" as="image" href="[^"]+a\.webp" fetchpriority="high">/, 'a photo without copies');
  s.hero.photo = '';
  assert.doesNotMatch(renderSite(normalizeSettings(s), {})['index.html'], /as="image"/, 'no photo, nothing to ask for');
  assert.doesNotMatch(renderSite(normalizeSettings(s), {})['zasebnost/index.html'], /as="image"/);
});

await test('Pages get only the styles they can use', async () => {
  const used = (css, text, to) => assert.equal(usedCss(css, text), to);
  used('.a{b:c}.d{e:f}', '<p class="a">', '.a{b:c}');
  used('.a,.d .a,.a .d{b:c}', '<p class="a">', '.a{b:c}');
  used('.a:not(.x,.y):is(.p,.q) p{b:c}', '<p class="a">', '.a:not(.x,.y):is(.p,.q) p{b:c}');
  used('main:not(:has(> :target)) .a{b:c}main:not(:has(.z)) .d{b:c}', '<p class="a">', 'main:not(:has(> :target)) .a{b:c}');
  used('details[open] p,[data-x] a,[data-tone="error"]{b:c}', "el.dataset; 'data-tone'", 'details[open] p,[data-tone="error"]{b:c}');
  used('@media (min-width:1px){.d{e:f}}@media print{.a{b:c}.d{e:f}}@supports (x:y){.d{e:f}}', 'classList.add("a")', '@media print{.a{b:c}}');
  used('.a::before{content:"}.d{";c:d}.d{e:f}', 'a', '.a::before{content:"}.d{";c:d}');
  used('.a{animation:up 1s}@keyframes up{0%{b:c}100%{b:d}}@keyframes down{to{b:c}}@font-face{x:y}', 'a', '.a{animation:up 1s}@keyframes up{0%{b:c}100%{b:d}}@font-face{x:y}');
  used('[data-tone="error"],[data-some-name] p{b:c}', 'status.dataset.tone = tone; el.dataset.someName', '[data-tone="error"],[data-some-name] p{b:c}');
  assert.throws(() => usedCss('.a{b:c', 'a'), 'unbalanced braces');
  assert.throws(() => usedCss(".a{content:'x;}", 'a'), 'a string without an end');
  // The real thing: whatever the scripts add to the page while it is open has its styles.
  const read = (file) => readFile(new URL(`../public/assets/${file}`, import.meta.url), 'utf8');
  const [css, ...scripts] = await Promise.all(['css/site.css', 'js/site.js', 'js/start.js'].map(read));
  const home = usedCss(minifyCss(css), site(withContact(DEFAULT_SETTINGS, { email: 'ema@example.com' }))['index.html'] + scripts.join(''));
  for (const rule of ['.form-status[data-tone="error"]{', '.field [aria-invalid="true"]{', '.mail-help{', '.lightbox[open]{', '.confetti-burst{', '.mnav.is-open', '.mbar.show', '.site-header.is-hidden', '.sign.b3{', '.done:not([hidden])', '.first .mnav']) assert.ok(home.includes(rule), rule);
  assert.ok(!home.includes('[data-preview] '), 'the rules for the editor stay out');
});

await test('The build minifies without changing meaning', () => {
  const css = (from, to) => assert.equal(minifyCss(from), `${to}\n`);
  css('a { width: calc(1px + 2px * (3 - 1)); }', 'a{width:calc(1px + 2px * (3 - 1))}');
  css('a :hover, a > b { color: red; }', 'a :hover,a > b{color:red}');
  css('a { --x: ; --y: 1; }', 'a{--x: ;--y:1}');
  css('a { background: url("data:image/svg+xml,%3Csvg a=\'1\'; b, c /* x */ {}") center / 16px; }', 'a{background:url("data:image/svg+xml,%3Csvg a=\'1\'; b, c /* x */ {}") center / 16px}');
  css('@media (min-width: 1px) and (max-width: 2px) { a { b: c; } }', '@media (min-width: 1px) and (max-width: 2px){a{b:c}}');
  css('a::before { content: "\\" ; } /* "; }', 'a::before{content:"\\" ; } /* "}');
  css('.a { margin: 0 -1px; } /* x */ .b { c: d }', '.a{margin:0 -1px}.b{c:d}');
  assert.throws(() => minifyCss('.a/**/.b { c: d }'), 'a comment inside a selector is not guessed at');
  assert.throws(() => minifyCss('a { b: c;'), 'unbalanced braces');
  assert.equal(minifyJs('/** x\n * y */\nif (a) {\n  // c\n\n  b(`//`); // z\n}\n'), 'if (a) {\nb(`//`); // z\n}\n');
  assert.throws(() => minifyJs('const a = `x\n  y`;'), 'a template literal over several lines');
});

await test('Styles and start script are in the page, and the Content Security Policy allows exactly them', () => {
  const css = 'a{color:red}b::before{content:"$&"}\n';
  const start = "const a = '$&';\n";
  for (const [file, html] of Object.entries(site(DEFAULT_SETTINGS))) {
    if (!file.endsWith('.html')) continue;
    const page = inlineAssets(html, { css, start }, file);
    assert.ok(!page.includes('rel="stylesheet"'));
    const style = page.match(/<style>([^]*?)<\/style>/)[1];
    assert.equal(style, css);
    const csp = decode(page.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
    assert.ok(csp.includes(`style-src 'sha256-${createHash('sha256').update(style).digest('base64')}';`), 'the hash matches');
    assert.ok(!csp.includes('unsafe-inline'));
    // Every script written into the page, and nothing more: the start script and the rules for pages to get ready.
    const hash = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
    const rules = page.match(/<script type="speculationrules">([^]*?)<\/script>/)[1];
    assert.ok(page.includes(`<script>${start}</script>`) && JSON.parse(rules).prerender.length === 1);
    assert.equal(csp.match(/script-src ([^;]+);/)[1], `'self' ${hash(start)} ${hash(rules)}`);
  }
  const home = site(DEFAULT_SETTINGS)['index.html'];
  assert.throws(() => inlineAssets(home, { css: 'a{}</style><script>', start }), 'styles can not break out of their element');
  assert.throws(() => inlineAssets(home, { css, start: "'</script><img>'" }), 'the script can not break out of its element');
});

await test('The birthday card shows its texts, runs only its own code, and stays where the QR code points', async () => {
  const read = (file) => readFile(new URL(`../${file}`, import.meta.url), 'utf8');
  const [text, css, js] = await Promise.all(['content/birthday-card.txt', 'card/card.css', 'card/card.js'].map(read));
  const make = (source) => renderCard(parseCard(source), { css: minifyCss(css), js: minifyJs(js, 'card.js'), siteName: XSS });

  assert.equal(CARD_PATH, 'za-emo', 'this address is printed on the gift');
  // Whatever is in the file, it must build: a text can not be allowed to hold up the rest of the site.
  assert.ok(make(text).includes('<h1>'));

  // Edited by hand, on any system: line ends, a missing line, no dashed line, an empty file.
  assert.deepEqual(parseCard('\uFEFF# note\r\nFront: A: *B*\r\n---\r\n\r\nOne\r\ntwo\r\n\r\nP.S.: three\r\n'), { ...parseCard(''), front: 'A: *B*', message: ['One\ntwo', 'P.S.: three'] });
  assert.deepEqual(parseCard('Front: A\n\nHello\n\nFront: B').message, ['Hello', 'Front: B']);
  assert.deepEqual(cardPlaceholders(parseCard('Signature: [ime]\n---\nHi [a] b')), ['[ime]', '[a]']);
  assert.ok(make('').includes('<h1>'));

  const html = make(`Envelope: ${XSS}\nFront: ${XSS}\nSignature: ${XSS}\nGift: ${XSS}\nButton: ${XSS}\n---\n${XSS}`);
  assert.equal(html.match(/<script/g).length, 2);
  assert.ok(!/<img|onload=|<svg on/.test(html.replace(/&lt;[^]*?&gt;/g, '')));
  assert.ok(!/\sstyle="/.test(html), 'inline styles are blocked');
  assert.ok(html.includes('content="noindex, nofollow"'));
  const csp = decode(html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1]);
  for (const [, code] of html.matchAll(/<(?:script|style)>([^]*?)<\/(?:script|style)>/g)) assert.ok(csp.includes(`'sha256-${createHash('sha256').update(code).digest('base64')}'`), 'the policy allows it');
  assert.ok(!csp.includes('unsafe'));
  for (const [file, page] of Object.entries(site(DEFAULT_SETTINGS))) assert.ok(!page.includes(CARD_PATH), `${file} gives the card away`);
});

console.log(process.exitCode ? 'Some checks failed.' : `All ${passed} checks passed.`);
