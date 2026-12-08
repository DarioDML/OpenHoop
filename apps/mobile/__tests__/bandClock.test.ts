import { CLOCK_MAX_DRIFT_S, checkBandName, clockSyncKey, parseClockSync, serializeClockSync, type ClockSyncRecord } from '@/data/bandClock';

describe('clock sync record', () => {
  const record: ClockSyncRecord = { at: 1_800_000_000, outcome: 'set', beforeS: 300, afterS: 0 };

  it('keys the record per band', () => {
    expect(clockSyncKey(4)).toBe('bandClock.4');
  });

  it('round-trips a record', () => {
    expect(parseClockSync(serializeClockSync(record))).toEqual(record);
    const failed: ClockSyncRecord = { at: 1_800_000_000, outcome: 'failed', beforeS: null, afterS: null };
    expect(parseClockSync(serializeClockSync(failed))).toEqual(failed);
  });

  it('rejects missing, damaged or foreign values', () => {
    expect(parseClockSync(null)).toBeNull();
    expect(parseClockSync('{')).toBeNull();
    expect(parseClockSync('[]')).toBeNull();
    expect(parseClockSync('null')).toBeNull();
    expect(parseClockSync(JSON.stringify({ ...record, at: 0 }))).toBeNull();
    expect(parseClockSync(JSON.stringify({ ...record, outcome: 'maybe' }))).toBeNull();
  });

  it('reads unknown offsets as not known instead of failing', () => {
    expect(parseClockSync(JSON.stringify({ at: 1_800_000_000, outcome: 'in-sync', beforeS: 'x' }))).toEqual({
      at: 1_800_000_000,
      outcome: 'in-sync',
      beforeS: null,
      afterS: null,
    });
  });

  it('uses the core drift bound', () => {
    expect(CLOCK_MAX_DRIFT_S).toBe(5);
  });
});

describe('checkBandName', () => {
  it('counts UTF-8 bytes of the trimmed name', () => {
    expect(checkBandName('  Band  ')).toEqual({ bytes: 4, max: 15, valid: true });
    expect(checkBandName('é'.repeat(7))).toEqual({ bytes: 14, max: 15, valid: true });
    expect(checkBandName('é'.repeat(8))).toEqual({ bytes: 16, max: 15, valid: false });
    expect(checkBandName('x'.repeat(15)).valid).toBe(true);
  });

  it('rejects an empty name and unpaired surrogates', () => {
    expect(checkBandName('   ')).toEqual({ bytes: 0, max: 15, valid: false });
    expect(checkBandName('\ud800').valid).toBe(false);
  });
});
