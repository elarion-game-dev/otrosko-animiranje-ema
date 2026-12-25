// Small, careful minifiers for the build: they drop comments and spaces and never rename or rewrite anything, so
// the project needs no packages for it. Both stop the build when they meet something they would have to guess at.

/**
 * CSS: strings and url(…) are copied exactly. Elsewhere comments go, runs of whitespace become one space, and
 * that space goes next to { } ; , and after the colon of a declaration, where CSS never gives it a meaning. Spaces
 * around + - * / > ( ) and before ":" stay: calc(), "a :hover", "@media … and (" need them.
 */
export function minifyCss(source) {
  const keep = [];
  // Strings and url() first, so nothing below can look inside them (a data: URL holds ; : / and quotes).
  let s = source.replace(/\/\*[^]*?\*\/|"(?:[^"\\\n]|\\[^])*"|'(?:[^'\\\n]|\\[^])*'|url\(\s*[^"'\s)][^)]*\)/gi, (m, at) => {
    if (m.startsWith('/*')) {
      // ".a/**/.b" is ".a.b", not ".a .b": a comment glued to code on both sides is not guessed at.
      if (/[^\s{};]/.test(source[at - 1] ?? ' ') && /[^\s{};]/.test(source[at + m.length] ?? ' ')) throw new Error(`minify: comment inside a CSS value or selector: ${m}`);
      return ' ';
    }
    keep.push(m);
    return `\u0001${keep.length - 1}\u0002`;
  });
  s = s
    .replace(/[ \t\r\n\f]+/g, ' ')
    .replace(/ ?([{},]) ?|(?<!:) ?(;) ?/g, '$1$2') // an empty custom property ("--x: ;") keeps its space
    .replace(/;+}/g, '}')
    // "prop: value" → "prop:value": only right after { or ; and only when a declaration (not a nested selector)
    // follows, i.e. the text runs to ; or } without meeting a {.
    .replace(/([{;])([\w-]+) ?: ?(?![;}])(?=[^{}]*?[;}])/g, '$1$2:')
    .trim();
  const bare = s.replace(/\u0001\d+\u0002/g, '');
  if (bare.split('{').length !== bare.split('}').length) throw new Error('minify: unbalanced braces in CSS');
  return `${s.replace(/\u0001(\d+)\u0002/g, (_, n) => keep[n])}\n`;
}

/** The end of the { } block that opens at `open`, stepping over strings. */
function blockEnd(css, open) {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    const c = css[i];
    if (c === '"' || c === "'") {
      for (i++; css[i] !== c; i++) {
        if (i >= css.length) throw new Error('minify: a string without an end in CSS');
        if (css[i] === '\\') i++;
      }
    } else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i;
  }
  throw new Error('minify: unbalanced braces in CSS');
}

/**
 * The rules of minified CSS that a page can use, given everything that could name them (its HTML and its scripts).
 * A rule goes only when each of its selectors needs a class, id or data- attribute that appears nowhere in there, not
 * even inside a text (a script's `dataset.someName` counts as data-some-name). What stands in :not(), :is(), :where() or :has() is not looked at, and tags, states and other
 * attributes always count as used, so in doubt a rule stays.
 */
export function usedCss(css, text) {
  const words = new Set(text.match(/[\w-]+/g));
  for (const [, name] of text.matchAll(/\bdataset\.(\w+)/g)) words.add(`data-${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`);
  const used = (selector) => {
    let bare = selector.replace(/"[^"]*"|'[^']*'/g, '');
    for (let last; last !== bare; ) [last, bare] = [bare, bare.replace(/:[\w-]+\([^()]*\)/g, '')];
    return [...bare.matchAll(/[.#]([\w-]+)|\[(data-[\w-]+)/g)].every(([, name, attribute]) => words.has(name ?? attribute));
  };
  const walk = (block) => {
    let out = '';
    for (let i = 0; i < block.length; ) {
      const open = block.indexOf('{', i);
      if (open < 0) return out + block.slice(i);
      const end = blockEnd(block, open);
      const head = block.slice(i, open);
      if (/^\s*@(media|supports)\b/.test(head)) {
        const inside = walk(block.slice(open + 1, end));
        if (inside.trim()) out += `${head}{${inside}}`;
      } else if (/^\s*@/.test(head)) out += block.slice(i, end + 1);
      else {
        const kept = splitSelectors(head).filter(used);
        if (kept.length) out += `${kept.join(',')}${block.slice(open, end + 1)}`;
      }
      i = end + 1;
    }
    return out;
  };
  const rules = walk(css);
  // Animations that nothing plays any more.
  return rules.replace(/@keyframes ([\w-]+)\{(?:[^{}]*\{[^{}]*\})*\}/g, (all, name) => (words.has(name) || new RegExp(`animation(-name)?:[^;}]*(?<![\\w-])${name}(?![\\w-])`).test(rules) ? all : ''));
}

/** "a:is(b,c),d" is two selectors: only commas outside brackets and strings divide them. */
function splitSelectors(head) {
  const parts = [''];
  let depth = 0;
  for (const [piece] of head.matchAll(/"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|[^]/g)) {
    if (piece === '(' || piece === '[') depth++;
    if (piece === ')' || piece === ']') depth--;
    if (piece === ',' && !depth) parts.push('');
    else parts[parts.length - 1] += piece;
  }
  return parts;
}

/**
 * JavaScript, line by line, so strings, regular expressions and template literals are never looked into: drops
 * lines that are only a comment, blocks of comments, indentation and blank lines. A template literal or a comment
 * it can't follow stops the build.
 */
export function minifyJs(source, name = 'script') {
  const out = [];
  let comment = false;
  for (const line of source.replace(/\r\n?/g, '\n').split('\n')) {
    const t = line.replace(/^[ \t]+|[ \t]+$/g, '');
    if (comment) {
      if (!t.includes('*/')) continue;
      if (!t.endsWith('*/')) throw new Error(`minify: code after a block comment in ${name}: ${t}`);
      comment = false;
    } else if (t.startsWith('/*')) {
      if (!t.includes('*/')) comment = true;
      else if (t.indexOf('*/') !== t.length - 2) throw new Error(`minify: code after a comment in ${name}: ${t}`);
    } else if (t && !t.startsWith('//')) {
      if ((t.replace(/\\./g, '').split('`').length - 1) % 2) throw new Error(`minify: a template literal over several lines in ${name}: ${t}`);
      out.push(t);
    }
  }
  if (comment) throw new Error(`minify: unterminated comment in ${name}`);
  return `${out.join('\n')}\n`;
}
