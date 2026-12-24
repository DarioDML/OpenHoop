import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

const FENCE = /^ {0,3}(`{3,}(?=[^`]*$)|~{3,})/;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const CODE_SPAN = /(?<!`)(`+)(?!`)(.*?)(?<!`)\1(?!`)/g;
/** Code, a tag or underscore emphasis. Underscores inside a word are no emphasis. */
const INLINE = /(?<!`)(`+)(?!`)(.*?)(?<!`)\1(?!`)|<[^>]*>|(?<![\p{L}\p{N}_])(_{1,3})(?=[^\s_])(.*?)(?<=[^\s_])\3(?![\p{L}\p{N}_])/gu;

/** Lines with fenced code and HTML comments blanked, so line numbers stay true. */
function prose(text) {
  const lines = text.split(/\r?\n/);
  const lastClose = lines.findLastIndex((line) => line.includes('-->'));
  let fence = null;
  let inComment = false;

  function withoutComments(line, index) {
    const codeMasked = line.replace(CODE_SPAN, (code) => ' '.repeat(code.length));
    let kept = '';
    let at = 0;
    while (at < line.length) {
      if (inComment) {
        const close = line.indexOf('-->', at);
        if (close < 0) return kept;
        inComment = false;
        at = close + 3;
      }
      const open = codeMasked.indexOf('<!--', at);
      if (open < 0 || (index >= lastClose && !line.includes('-->', open))) return kept + line.slice(at);
      kept += line.slice(at, open);
      inComment = true;
      at = open + 4;
    }
    return kept;
  }

  return lines.map((line, index) => {
    const marker = inComment ? undefined : FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (marker !== undefined && marker.startsWith(fence) && line.trim() === marker) fence = null;
      return '';
    }
    if (marker !== undefined) {
      fence = marker;
      return '';
    }
    return withoutComments(line, index);
  });
}

function plain(text) {
  let out = '';
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    const [whole, , code, , emphasised] = match;
    out += text.slice(at, match.index) + (code ?? (emphasised === undefined ? '' : plain(emphasised)));
    at = match.index + whole.length;
  }
  return out + text.slice(at);
}

function slug(heading) {
  return plain(heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'))
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function headingSlugs(text) {
  const repeats = new Map();
  const anchors = [];
  for (const line of prose(text)) {
    const heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading !== undefined) {
      const base = slug(heading);
      let free = base;
      while (repeats.has(free)) {
        repeats.set(base, repeats.get(base) + 1);
        free = `${base}-${repeats.get(base)}`;
      }
      repeats.set(free, 0);
    }
    for (const anchor of line.matchAll(/<a\s[^>]*(?:id|name)="([^"]+)"/g)) anchors.push(anchor[1]);
  }
  return new Set([...repeats.keys(), ...anchors]);
}

function targetsIn(line) {
  const bare = line.replace(CODE_SPAN, '');
  return [
    ...bare.matchAll(/\]\(\s*(?:<([^<>]+)>|((?:[^()\s<>]|\([^()\s]*\))+))(?:\s+(?:"[^"]*"|'[^']*'))?\s*\)/g),
    ...bare.matchAll(/\b(?:src|href|srcset)="([^"\s]+)"/g),
    ...bare.matchAll(/^ {0,3}\[[^\]^]+\]:\s+<?([^\s>]+)>?/g),
  ].map((match) => match[1] ?? match[2]);
}

/** A `%` that encodes nothing is part of the name. */
function decoded(text) {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

/** Case matters on GitHub and on CI, also where the local disk does not care. */
function existsExactly(root, path) {
  let current = root;
  for (const part of relative(root, path).split(sep).filter(Boolean)) {
    if (!statSync(current).isDirectory() || !readdirSync(current).includes(part)) return false;
    current = join(current, part);
  }
  return true;
}

export function brokenLinks(root, files) {
  const top = resolve(root);
  const anchors = new Map();
  const slugsOf = (path) => {
    let slugs = anchors.get(path);
    if (slugs === undefined) anchors.set(path, (slugs = headingSlugs(readFileSync(path, 'utf8'))));
    return slugs;
  };
  const broken = [];
  for (const file of files) {
    const source = join(top, file);
    prose(readFileSync(source, 'utf8')).forEach((line, index) => {
      for (const target of targetsIn(line)) {
        if (EXTERNAL.test(target)) continue;
        const [beforeHash, ...hash] = target.split('#');
        const path = decoded(beforeHash.split('?')[0]);
        const resolved = path === '' ? source : resolve(path.startsWith('/') ? top : dirname(source), path.replace(/^\//, ''));
        // A path that leaves the repository is a GitHub page such as ../../releases.
        if (relative(top, resolved).startsWith('..')) continue;
        const anchor = decoded(hash.join('#'));
        const found = existsExactly(top, resolved) && (anchor === '' || !resolved.endsWith('.md') || slugsOf(resolved).has(anchor));
        if (!found) broken.push(`${file}:${index + 1} ${target}`);
      }
    });
  }
  return broken;
}

export function markdownFiles(root) {
  return execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', '*.md'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter((file) => file !== '' && !file.split(posix.sep).includes('fixtures'));
}
