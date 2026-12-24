import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const EXTERNAL = /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

/** Lines with fenced code and HTML comments blanked, so line numbers stay true. */
function prose(text) {
  const out = [];
  let fence = null;
  for (const line of text.replace(/<!--[\s\S]*?-->/g, (comment) => comment.replace(/[^\n]/g, '')).split(/\r?\n/)) {
    const marker = FENCE.exec(line)?.[1];
    if (fence !== null) {
      if (marker !== undefined && marker.startsWith(fence) && line.trim() === marker) fence = null;
      out.push('');
    } else if (marker !== undefined) {
      fence = marker;
      out.push('');
    } else out.push(line);
  }
  return out;
}

function withoutTags(text) {
  let rest = text;
  let before;
  do {
    before = rest;
    rest = before.replace(/<[^>]*>/g, '');
  } while (rest !== before);
  return rest;
}

function slug(heading) {
  return withoutTags(heading.replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1'))
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\p{Pc} -]/gu, '')
    .replace(/ /g, '-');
}

export function headingSlugs(text) {
  const slugs = new Set();
  const seen = new Map();
  for (const line of prose(text)) {
    const heading = /^ {0,3}#{1,6}\s+(.*?)(?:\s+#+)?\s*$/.exec(line)?.[1];
    if (heading !== undefined) {
      const base = slug(heading);
      const count = seen.get(base) ?? 0;
      seen.set(base, count + 1);
      slugs.add(count === 0 ? base : `${base}-${count}`);
    }
    for (const anchor of line.matchAll(/<a\s[^>]*(?:id|name)="([^"]+)"/g)) slugs.add(anchor[1]);
  }
  return slugs;
}

function targetsIn(line) {
  const bare = line.replace(/(`+)[\s\S]*?\1/g, '');
  return [
    ...bare.matchAll(/\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g),
    ...bare.matchAll(/\b(?:src|href|srcset)="([^"\s]+)"/g),
    ...bare.matchAll(/^ {0,3}\[[^\]^]+\]:\s+<?([^\s>]+)>?/g),
  ].map((match) => match[1]);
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
        const path = decodeURIComponent(beforeHash.split('?')[0]);
        const resolved = path === '' ? source : resolve(path.startsWith('/') ? top : dirname(source), path.replace(/^\//, ''));
        // A path that leaves the repository is a GitHub page such as ../../releases.
        if (relative(top, resolved).startsWith('..')) continue;
        const anchor = decodeURIComponent(hash.join('#'));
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
