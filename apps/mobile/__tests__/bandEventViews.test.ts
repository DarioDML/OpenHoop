import { bandEventViews } from '@/data/bandEvents';
import { parseSignal, serializeSignal } from '@/data/bandSignal';
import { translate } from '@/i18n';

describe('band event views', () => {
  it('merges the band events with the last sync, newest first, in plain text keys', () => {
    const views = bandEventViews(
      [
        { t: 300, kind: 'chargeStop', reason: null },
        { t: 200, kind: 'wearOn', reason: null },
        { t: 100, kind: 'reboot', reason: 0x1001 },
        { t: 50, kind: 'boot', reason: null },
      ],
      { at: 250, counts: { saved: 1_284, discarded: 0 } },
      4,
    );
    expect(views).toEqual([
      { t: 300, kind: 'charger', text: 'bandPage.event.chargeStop' },
      { t: 250, kind: 'sync', text: 'bandPage.event.synced', params: { count: 1_284 } },
      { t: 200, kind: 'wear', text: 'bandPage.event.wearOn' },
      { t: 100, kind: 'reboot', text: 'bandPage.event.reboot', params: { reason: '0x1001' } },
    ]);
  });

  it('says a sync happened without a count, and a restart without a reason', () => {
    expect(bandEventViews([{ t: 10, kind: 'reboot', reason: null }], { at: 20, counts: null }, 5)).toEqual([
      { t: 20, kind: 'sync', text: 'bandPage.event.syncedPlain' },
      { t: 10, kind: 'reboot', text: 'bandPage.event.rebootPlain' },
    ]);
    expect(bandEventViews([], null, 5)).toEqual([]);
  });

  it('says a sync of one reading in the singular, in English and Dutch', () => {
    const [view] = bandEventViews([], { at: 20, counts: { saved: 1, discarded: 0 } }, 5);
    expect(view).toEqual({ t: 20, kind: 'sync', text: 'bandPage.event.syncedOne', params: { count: 1 } });
    expect(translate('en', 'bandPage.event.syncedOne', { count: 1 })).toBe('Synced 1 reading');
    expect(translate('nl', 'bandPage.event.syncedOne', { count: 1 })).toBe('1 meting gesynchroniseerd');
  });
});

describe('last signal strength', () => {
  it('round-trips and rejects anything that is not a stored signal', () => {
    const seen = { rssi: -61, at: 1_795_700_000, source: 'pairing' as const };
    expect(parseSignal(serializeSignal(seen))).toEqual(seen);
    expect(parseSignal(null)).toBeNull();
    expect(parseSignal('{"rssi":"x","at":1,"source":"pairing"}')).toBeNull();
    expect(parseSignal('{"rssi":-50,"at":1,"source":"elsewhere"}')).toBeNull();
    expect(parseSignal('{"rssi":0,"at":1,"source":"pairing"}')).toBeNull();
    expect(parseSignal('not json')).toBeNull();
  });
});
