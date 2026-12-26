// The birthday card at /za-emo/, the page the QR code on the gift opens. A page of its own: it shares the site's fonts
// and look, but no code, and the site never links to it (search engines are told to skip it too).
// The texts are in content/birthday-card.txt, the styles in card.css, and what happens on a tap in card.js.
//
// The address is printed on the gift. Never change CARD_PATH: the QR code would stop working.

import { createHash } from 'node:crypto';
import { fontFaces } from '../src/themes.mjs';
import { esc } from '../src/util.mjs';

export const CARD_PATH = 'za-emo';

const DEFAULTS = { envelope: 'Za Emo', front: 'Vse najboljše!', signature: '', gift: 'Tvoja spletna stran', button: 'Odpri darilo' };

/**
 * Reads the text file: notes (#), then "Name: text" lines, then the message. Made to be forgiving, because it is
 * edited by hand: a missing line keeps its default text, and without the dashed line the message simply starts at
 * the first line that is not a "Name: text" one. Nothing in the file can stop the site from being built.
 */
export function parseCard(source) {
  const lines = String(source).replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const card = { ...DEFAULTS };
  let i = 0;
  for (; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith('#')) continue;
    if (/^[-–—]{3,}$/.test(line)) {
      i++;
      break;
    }
    const [, name, text] = line.match(/^(\w+)\s*:\s*(.*)$/) ?? [];
    const key = name?.toLowerCase();
    if (!Object.hasOwn(DEFAULTS, key ?? '')) break;
    card[key] = text;
  }
  card.message = lines.slice(i).join('\n').split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  return card;
}

/** Texts still waiting to be filled in, like [tvoje ime]. */
export const cardPlaceholders = (card) => Object.values(card).flat().flatMap((text) => text.match(/\[[^\]\n]+\]/g) ?? []);

const rich = (text) => esc(text).replace(/\*([^*\n]+)\*/g, '<em>$1</em>').replace(/\n/g, '<br>');
const plain = (text) => text.replace(/\*([^*\n]+)\*/g, '$1');

const TONES = ['coral', 'gold', 'sage', 'sky', 'lilac'];

/** A row of icing that runs down in rounded drips, `drips` of [width, depth]. */
function icing(x, y, height, drips) {
  let path = `M${x},${y + height}V${y + 8}q0,-8 8,-8`;
  const width = drips.reduce((sum, [w]) => sum + w, 0);
  path += `h${width - 16}q8,0 8,8V${y + height}`;
  for (const [w, depth] of [...drips].reverse()) path += `v${depth}a${w / 2},${w / 2} 0 0 1 ${-w},0v${-depth}`;
  return `${path}Z`;
}

/** Small flags on a string between two points, like the bunting on the site. */
function bunting(x0, x1, y, sag, count, size) {
  const at = (t) => [x0 + (x1 - x0) * t, y + sag * 4 * t * (1 - t)];
  const n = (v) => Math.round(v * 10) / 10;
  let flags = '';
  for (let i = 0; i < count; i++) {
    const [ax, ay] = at((i + 0.12) / count);
    const [bx, by] = at((i + 0.88) / count);
    flags += `<path class="f-${TONES[i % 5]}" d="M${n(ax)},${n(ay)}L${n(bx)},${n(by)}L${n((ax + bx) / 2)},${n((ay + by) / 2 + size)}Z"/>`;
  }
  return `<path class="string" d="M${x0},${y}Q${(x0 + x1) / 2},${y + sag * 2} ${x1},${y}"/>${flags}`;
}

const CANDLES = [102, 126, 150, 174, 198];
const candle = (x, i) =>
  `<g transform="translate(${x} 0)"><rect class="f-${TONES[i]}" x="-4.5" y="62" width="9" height="36" rx="2"/><path class="stripe" d="M-4.5,74l9,-6v5l-9,6zM-4.5,88l9,-6v5l-9,6z"/><path class="wick" d="M0,62v-6"/>` +
  `<path class="smoke" d="M0,54c6,-7 -6,-12 0,-19s6,-12 0,-19"/><g class="flame"><path class="f-gold" d="M0,32C8,43 9,58 0,58S-8,43 0,32Z"/><path class="core" d="M0,44C4,50 4,57 0,57S-4,50 0,44Z"/></g></g>`;

const SPRINKLES = [[70, 214, 20], [92, 222, -35], [118, 217, 60], [182, 218, 15], [206, 223, -50], [230, 213, 40]];
const cake = () =>
  '<svg class="cake" viewBox="0 0 300 262" aria-hidden="true" focusable="false">' +
  '<path class="plate-foot" d="M132,240h36l12,18h-60z"/><rect class="plate" x="26" y="232" width="248" height="12" rx="6"/>' +
  `<rect class="tier-low" x="48" y="152" width="204" height="81" rx="9"/>${bunting(56, 244, 184, 9, 9, 17)}` +
  SPRINKLES.map(([x, y, r], i) => `<rect class="f-${TONES[(i + 2) % 5]}" x="${x - 4}" y="${y - 1.5}" width="8" height="3" rx="1.5" transform="rotate(${r} ${x} ${y})"/>`).join('') +
  `<path class="ice" d="${icing(48, 146, 12, [[26, 8], [24, 3], [28, 12], [24, 5], [26, 9], [24, 4], [28, 11], [24, 6]])}"/>` +
  '<rect class="tier-top" x="82" y="98" width="136" height="50" rx="8"/>' +
  [96, 114, 132, 150, 168, 186, 204].map((x, i) => `<circle class="f-${TONES[(i + 3) % 5]}" cx="${x}" cy="${i % 2 ? 139 : 133}" r="2.6"/>`).join('') +
  `<path class="ice-top" d="${icing(82, 92, 9, [[23, 6], [22, 11], [23, 4], [22, 9], [23, 5], [23, 10]])}"/>` +
  `${CANDLES.map(candle).join('')}</svg>`;

const balloon = (tone, x, y, scale = 1) =>
  `<g transform="translate(${x} ${y}) scale(${scale})"><path class="string" d="M0,43c-9,22 9,40 0,64s6,34 0,52"/><path class="f-${tone}" d="M0,-42C25,-42 34,-22 34,-4C34,18 14,37 0,39C-14,37 -34,18 -34,-4C-34,-22 -25,-42 0,-42ZM-6,45L0,37L6,45Z"/><path class="shine" d="M-20,-10c0,-10 5,-17 12,-20"/></g>`;

const heart = 'M0,15C-17,3 -19,-6 -14,-12C-9,-17 -2,-15 0,-8C2,-15 9,-17 14,-12C19,-6 17,3 0,15Z';
const WAX = 'M50,3C60,1 66,8 75,11C85,14 92,20 93,31C94,40 99,46 97,55C95,65 90,70 86,78C81,88 72,92 62,93C54,94 48,99 39,96C29,93 25,87 17,81C8,75 4,68 5,57C6,49 1,43 4,33C7,23 14,20 20,14C28,6 38,5 50,3Z';
const waxHalf = (side) => `<g class="half ${side}" clip-path="url(#wax-${side})"><path class="wax" d="${WAX}"/><circle class="wax-rim" cx="50" cy="50" r="33"/><path class="wax-heart" d="${heart}" transform="translate(50 51) scale(1.35)"/></g>`;

const sha256 = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;

/** The whole page. `css` and `js` are the contents of card.css and card.js; `siteName` is shown on the little page in the box. */
export function renderCard(card, { css, js, siteName, pennants = '' }) {
  const fonts = ['dm-serif', 'nunito-sans', 'caveat'].map((id) => fontFaces(id, '../assets/fonts/')).join('\n');
  const styles = `${fonts}\n${css}`;
  const start = "document.documentElement.classList.add('js')";
  if (/<\/style|<!--/i.test(styles) || /<\/script|<!--/i.test(js)) throw new Error('The card styles or script contain markup that would end their element');
  const csp = `default-src 'none'; style-src ${sha256(styles)}; script-src ${sha256(start)} ${sha256(js)}; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'`;
  const icon = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-24 -24 48 48"><path fill="#d9806a" d="${heart}" transform="scale(1.4)"/></svg>`;
  const [hello, ...rest] = card.message;
  const isHello = hello && hello.length <= 40;
  const message = card.message.map((p, i) => `<p${i === 0 && isHello && rest.length ? ' class="hello"' : ''}>${rich(p)}</p>`).join('\n');

  return `<!doctype html>
<html lang="sl" data-state="sealed">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta http-equiv="Content-Security-Policy" content="${esc(csp)}">
<meta name="robots" content="noindex, nofollow">
<meta name="referrer" content="no-referrer">
<title>${esc(plain(card.envelope))}</title>
<meta name="theme-color" content="#f8f0e3">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(icon)}">
<link rel="preload" href="../assets/fonts/caveat-core-700-normal.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="../assets/fonts/nunito-sans-core-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
<script>${start}</script>
<style>${styles}</style>
</head>
<body>
${pennants}
<div class="dusk" aria-hidden="true"></div>
<div class="sky" aria-hidden="true">${TONES.concat('coral', 'sky').map((tone) => `<svg class="balloon" viewBox="-40 -46 80 210">${balloon(tone, 0, 0)}</svg>`).join('')}</div>
<main>
<div class="scene">
<div class="env env-inside" aria-hidden="true"><svg viewBox="0 0 1000 700"><path class="paper-dark" d="M24,0H976L1000,24V672Q1000,700 972,700H28Q0,700 0,672V24Z"/><path class="liner" d="M40,0H960L520,392Q500,410 480,392Z"/></svg>
<svg class="flap-open" viewBox="0 0 1000 440"><path class="paper" d="M0,440H1000L560,45Q500,-5 440,45Z"/><path class="liner" d="M52,440H948L548,81Q500,41 452,81Z"/><g class="dots">${[[500, 130], [420, 210], [560, 225], [340, 290], [480, 310], [640, 300], [250, 370], [400, 390], [560, 385], [720, 375], [160, 420], [840, 422]].map(([x, y], i) => `<circle class="f-${TONES[i % 5]}" cx="${x}" cy="${y}" r="${13 + (i % 3) * 3}"/>`).join('')}</g></svg></div>
<article class="card" aria-label="${esc(plain(card.front))}">
<div class="inside">
<div class="message">
${message}
${card.signature ? `<p class="signature">${rich(card.signature)}</p>` : ''}
</div>
<section class="gift">
<a class="gift-link" href="../" tabindex="-1">
<div class="gift-art" aria-hidden="true">
<div class="mini"><i></i><svg viewBox="0 0 200 26">${bunting(0, 200, 2, 6, 11, 13)}</svg><b>${esc(siteName)}</b><s></s><u></u></div>
<svg class="box" viewBox="0 0 170 92"><rect class="box-body" x="6" y="0" width="158" height="90" rx="7"/><path class="box-shade" d="M6,0h158v13h-158z"/><rect class="ribbon" x="73" y="0" width="24" height="90"/></svg>
<svg class="lid" viewBox="0 0 186 70"><path class="bow" d="M93,34C70,2 34,-2 38,18C41,33 72,35 93,34ZM93,34C116,2 152,-2 148,18C145,33 114,35 93,34Z"/><rect class="lid-top" x="2" y="34" width="182" height="32" rx="7"/><rect class="ribbon" x="80" y="34" width="26" height="32"/><circle class="knot" cx="93" cy="33" r="9"/></svg>
</div>
<h2>${rich(card.gift)}</h2>
</a>
<a class="btn" href="../">${rich(card.button)}</a>
</section>
<button class="again" type="button">Poglej še enkrat</button>
</div>
<div class="leaf" aria-hidden="true"><svg viewBox="0 0 300 420">${balloon('sky', 92, 150, 1.05)}${balloon('gold', 212, 128, 1.1)}${balloon('lilac', 120, 92, 0.8)}${balloon('coral', 152, 176, 1.3)}${balloon('sage', 222, 214, 0.85)}</svg></div>
<div class="cover"><h1>${rich(card.front)}</h1>${cake()}<div class="gloom" aria-hidden="true"></div></div>
</article>
<div class="env env-pocket" aria-hidden="true"><svg viewBox="0 0 1000 700"><path class="fold-l" d="M0,10L530,400L20,700Q0,696 0,672Z"/><path class="fold-r" d="M1000,10L470,400L980,700Q1000,696 1000,672Z"/><path class="fold-shade" d="M14,692L436,352Q500,302 564,352L986,692Z"/><path class="fold-b" d="M10,694L440,366Q500,320 560,366L990,694Q982,700 972,700H28Q18,700 10,694Z"/></svg></div>
<div class="env env-flap" aria-hidden="true"><svg class="flap-closed" viewBox="0 0 1000 440"><path class="flap-shade" d="M0,12H1000L562,418Q500,468 438,418Z"/><path class="paper" d="M24,0H976L1000,8L560,395Q500,445 440,395L0,8Z"/></svg>
<svg class="seal" viewBox="0 0 100 100"><clipPath id="wax-l"><path d="M-10,-10H54L44,24L57,46L45,70L53,110H-10Z"/></clipPath><clipPath id="wax-r"><path d="M110,-10H54L44,24L57,46L45,70L53,110H110Z"/></clipPath>${waxHalf('l')}${waxHalf('r')}</svg></div>
<div class="env env-front" aria-hidden="true"><svg viewBox="0 0 1000 700"><rect class="paper" width="1000" height="700" rx="26"/><g transform="translate(770 62)"><path class="stamp" d="M0,0H168V206H0Z"/><rect class="stamp-in" x="16" y="16" width="136" height="174"/>${balloon('coral', 84, 88, 1.05)}</g><g class="postmark"><circle cx="690" cy="150" r="74"/><circle cx="690" cy="150" r="52"/><path d="M764,116q28,-18 56,0t56,0t56,0M768,150q28,-18 56,0t56,0t56,0M764,184q28,-18 56,0t56,0t56,0"/></g></svg><span class="address">${rich(card.envelope)}</span></div>
</div>
<button class="go" type="button" data-sealed="Odpri ovojnico" data-cover="Zaželi si nekaj in upihni svečke">Odpri ovojnico</button>
</main>
<canvas class="confetti" aria-hidden="true"></canvas>
<script>${js}</script>
</body>
</html>
`;
}
