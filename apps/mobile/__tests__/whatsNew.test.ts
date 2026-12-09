import appJson from '../app.json';

import { notesFor, whatsNewDecision, whatsNewOnStart } from '@/lib/updates/whatsNew';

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
    expect(notesFor(appJson.expo.version)).toMatch(/^### (New|Better numbers|Fixes)$/m);
    expect(notesFor('9.9.9')).toBeNull();
  });
});

describe('whatsNewOnStart', () => {
  it('saves the version at once on a fresh install or an unchanged version', () => {
    expect(whatsNewOnStart(null, '0.3.0', false, true)).toEqual({ show: null, saveNow: true });
    expect(whatsNewOnStart('0.3.0', '0.3.0', true, true)).toEqual({ show: null, saveNow: false });
  });

  it('waits to save until the sheet is closed, so a start in the background does not use it up', () => {
    expect(whatsNewOnStart('0.2.0', '0.3.0', true, true)).toEqual({ show: '0.3.0', saveNow: false });
    expect(whatsNewOnStart(null, '0.3.0', true, true)).toEqual({ show: '0.3.0', saveNow: false });
  });

  it('saves at once when there are no notes to show', () => {
    expect(whatsNewOnStart('0.2.0', '0.3.0', true, false)).toEqual({ show: null, saveNow: true });
  });
});
