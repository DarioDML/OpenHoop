import { SMART_WAKE_LOG_KEY, SMART_WAKE_LOG_MAX, appendRing, fillMorning, parseSmartWakeLog, serializeSmartWakeLog, smartWakeAudit, type SmartRing } from '@/data/smartWakeLog';

const T = 1_800_000_000;

function ring(i: number, patch: Partial<SmartRing> = {}): SmartRing {
  return { rangAt: T + i * 86_400, epochT: T + i * 86_400 - 45, reason: 'light', live: 'light', morning: null, ...patch };
}

describe('smart wake log', () => {
  it('is kept in settings with at most 60 rings', () => {
    expect(SMART_WAKE_LOG_KEY).toBe('smartWake.log');
    expect(SMART_WAKE_LOG_MAX).toBe(60);
  });

  it('appendRing keeps the newest 60', () => {
    let log: SmartRing[] = [];
    for (let i = 0; i < 65; i++) log = appendRing(log, ring(i));
    expect(log).toHaveLength(60);
    expect(log[0]?.rangAt).toBe(ring(5).rangAt);
    expect(log[59]?.rangAt).toBe(ring(64).rangAt);
  });

  it('fillMorning takes the stored stage of the same epoch', () => {
    const log = [ring(0), ring(1, { morning: 'rem' })];
    const filled = fillMorning(log, [
      { t: ring(0).epochT - 30, stage: 'deep' },
      { t: ring(0).epochT + 10, stage: 'deep' },
      { t: ring(1).epochT, stage: 'light' },
    ]);
    expect(filled[0]?.morning).toBe('deep');
    expect(filled[1]?.morning).toBe('rem');
  });

  it('rings without a morning call stay unjudged', () => {
    const log = fillMorning([ring(0), ring(1), ring(2)], [{ t: ring(1).epochT, stage: 'deep' }]);
    expect(log.map((r) => r.morning)).toEqual([null, 'deep', null]);
    expect(smartWakeAudit(log)).toEqual({ rings: 3, judged: 1, inDeep: 1 });
    expect(smartWakeAudit([])).toEqual({ rings: 0, judged: 0, inDeep: 0 });
  });

  it('parse drops malformed entries', () => {
    const good = ring(0, { morning: 'wake', reason: 'awake' });
    const text = JSON.stringify([good, { ...good, live: 'dozing' }, { ...good, rangAt: 'x' }, { ...good, reason: 'other' }, null, 3, { ...good, morning: 'deep' }]);
    expect(parseSmartWakeLog(text)).toEqual([good, { ...good, morning: 'deep' }]);
    expect(parseSmartWakeLog(null)).toEqual([]);
    expect(parseSmartWakeLog('not json')).toEqual([]);
    expect(parseSmartWakeLog('{"a":1}')).toEqual([]);
    expect(parseSmartWakeLog(serializeSmartWakeLog([good]))).toEqual([good]);
  });
});
