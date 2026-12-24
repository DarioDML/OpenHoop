import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { brokenLinks, headingSlugs, markdownFiles } from '../check-links.mjs';

const root = mkdtempSync(join(tmpdir(), 'openhoop-links-'));
mkdirSync(join(root, 'docs'));
writeFileSync(join(root, 'docs', 'picture.png'), '');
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
});

describe('the repository', () => {
  it('has no broken relative link in its documentation', () => {
    const repo = fileURLToPath(new URL('../../..', import.meta.url));
    const files = markdownFiles(repo);
    expect(files).toContain('README.md');
    expect(brokenLinks(repo, files)).toEqual([]);
  });
});
