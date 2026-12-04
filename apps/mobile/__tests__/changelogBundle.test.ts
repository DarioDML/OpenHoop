import { readFileSync } from 'fs';
import { join } from 'path';

import appJson from '../app.json';
import bundled from '../src/data/changelog.json';

const { changelogSections, changelogSection } = jest.requireActual<{
  changelogSections: (markdown: string) => Record<string, string>;
  changelogSection: (markdown: string, version: string) => string | null;
}>('../scripts/changelog.js');

const CHANGELOG = readFileSync(join(__dirname, '..', '..', '..', 'CHANGELOG.md'), 'utf8');

describe('bundled changelog', () => {
  it('matches CHANGELOG.md, so run npm run changelog after editing it', () => {
    expect(bundled).toEqual(changelogSections(CHANGELOG));
  });

  it('has an entry for the version in app.json', () => {
    expect(Object.keys(bundled)).toContain(appJson.expo.version);
  });
});

describe('changelogSection', () => {
  const sample = '# Changelog\n\nIntro.\n\n## 0.3.0 (2026-12-20)\n\n### New\n\n- a\n\n## 0.2.0 (2026-12-03)\n\nOld.\n';

  it('returns the body of one version without its heading', () => {
    expect(changelogSection(sample, '0.3.0')).toBe('### New\n\n- a');
    expect(changelogSection(sample, '0.2.0')).toBe('Old.');
  });

  it('returns null for a version that is not there', () => {
    expect(changelogSection(sample, '9.9.9')).toBeNull();
  });
});
