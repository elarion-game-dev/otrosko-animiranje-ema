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
