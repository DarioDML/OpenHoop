import appJson from '../app.json';

import { notesFor, whatsNewDecision } from '@/lib/updates/whatsNew';

describe('whatsNewDecision', () => {
  it('stays silent on a fresh install', () => {
    expect(whatsNewDecision(null, '0.3.0', false)).toBe('silent');
  });

  it('shows after an update, also for people who updated from before this feature', () => {
    expect(whatsNewDecision(null, '0.3.0', true)).toBe('show');
    expect(whatsNewDecision('0.2.0', '0.3.0', true)).toBe('show');
  });

  it('stays silent when the version did not change', () => {
    expect(whatsNewDecision('0.3.0', '0.3.0', true)).toBe('silent');
  });
});

describe('notesFor', () => {
  it('reads the bundled notes of a version and nothing for an unknown one', () => {
    expect(notesFor(appJson.expo.version)).toContain('### New');
    expect(notesFor('9.9.9')).toBeNull();
  });
});
