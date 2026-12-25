import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { brokenLinks, headingSlugs, markdownFiles } from '../check-links.mjs';

const root = mkdtempSync(join(tmpdir(), 'openhoop-links-'));
mkdirSync(join(root, 'docs'));
writeFileSync(join(root, 'docs', 'picture.png'), '');
writeFileSync(join(root, 'docs', 'chart(1).png'), '');
writeFileSync(join(root, 'docs', '100%.md'), '# Full\n');
writeFileSync(join(root, 'docs', 'other.md'), '# Other\n\n## The `R18` record, v2.0\n\n## Twice\n\n## Twice\n');
afterAll(() => rmSync(root, { recursive: true, force: true }));

function check(text) {
  writeFileSync(join(root, 'page.md'), text);
  return brokenLinks(root, ['page.md']);
}

describe('headingSlugs', () => {
  it('follows the anchors GitHub makes, numbering repeats', () => {
    expect([...headingSlugs('## The `R18` record, v2.0\n## Twice\n## Twice\n## [A link](x.md) here\n')]).toEqual([
      'the-r18-record-v20',
      'twice',
      'twice-1',
      'a-link-here',
    ]);
  });

  it('skips headings inside code blocks', () => {
    expect([...headingSlugs('```\n# not one\n```\n# One\n')]).toEqual(['one']);
  });

  it('leaves out emphasis and tags, and keeps underscores that belong to a word or to code', () => {
    const text = '## _Sleep_ and __Load__\n## heart_rate in _a `b_c` day_\n## `_raw_`\n## <b>New</b> name\n';
    expect([...headingSlugs(text)]).toEqual(['sleep-and-load', 'heart_rate-in-a-b_c-day', '_raw_', 'new-name']);
  });

  it('numbers a repeat past a heading that already has that number', () => {
    expect([...headingSlugs('## Twice\n## Twice-1\n## Twice\n')]).toEqual(['twice', 'twice-1', 'twice-2']);
  });
});

describe('brokenLinks', () => {
  it('accepts links, anchors, images and web addresses that resolve', () => {
    const text = [
      '# Page',
      '[a](docs/other.md#the-r18-record-v20) [b](docs/other.md#twice-1) [c](#page) [d](docs)',
      '![e](docs/picture.png) <img src="docs/picture.png"> <a href="docs/other.md">f</a>',
      '[g](https://example.com/nowhere) [h](mailto:someone@example.com)',
      '`[not a link](missing.md)`',
      '```',
      '[not a link either](missing.md)',
      '```',
    ].join('\n');
    expect(check(text)).toEqual([]);
  });

  it('reports a missing file, a missing anchor and a missing image', () => {
    expect(check('[a](docs/missing.md)\n[b](docs/other.md#nope)\n<img src="gone.png">\n')).toEqual([
      'page.md:1 docs/missing.md',
      'page.md:2 docs/other.md#nope',
      'page.md:3 gone.png',
    ]);
  });

  it('reads brackets and spaces in a destination', () => {
    expect(check('[a](docs/chart(1).png) ![b](docs/chart(1).png "Title") [c](<docs/chart(1).png>)\n')).toEqual([]);
    expect(check('[a](docs/chart(2).png) ![b](docs/chart(3).png)\n[c](<docs/no such.md>)\n')).toEqual([
      'page.md:1 docs/chart(2).png',
      'page.md:1 docs/chart(3).png',
      'page.md:2 docs/no such.md',
    ]);
  });

  it('takes a percent sign that encodes nothing as it is written', () => {
    expect(check('[a](docs/100%.md) [b](docs/100%25.md)\n[c](docs/other.md#50%)\n[d](docs/50%.md)\n')).toEqual([
      'page.md:2 docs/other.md#50%',
      'page.md:3 docs/50%.md',
    ]);
  });

  it('skips comments, but not what follows a comment mark in code', () => {
    expect(check('<!-- [a](one.md)\n[b](two.md) --> [c](three.md) <!-- [d](four.md) -->\n')).toEqual(['page.md:2 three.md']);
    expect(check('```html\n<!--\n```\n[a](one.md)\n<!-- note -->\n')).toEqual(['page.md:4 one.md']);
    expect(check('Write `<!--` first.\n[a](one.md)\n<!-- note -->\n')).toEqual(['page.md:2 one.md']);
    expect(check('A mark <!-- that nothing closes\n[a](one.md)\n')).toEqual(['page.md:2 one.md']);
  });
});

describe('the repository', () => {
  it('has no broken relative link in its documentation', () => {
    const repo = fileURLToPath(new URL('../../..', import.meta.url));
    const files = markdownFiles(repo);
    expect(files).toContain('README.md');
    expect(brokenLinks(repo, files)).toEqual([]);
  });
});
