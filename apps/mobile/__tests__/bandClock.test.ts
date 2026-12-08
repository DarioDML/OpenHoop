import { CLOCK_FAR_OFF_S, CLOCK_MAX_DRIFT_S, bandNameKey, checkBandName, clockStanding, clockSyncKey, clockWithSeconds, offsetParts, parseBandName, parseClockSync, renameCheck, serializeBandName, serializeClockSync, type ClockSyncRecord } from '@/data/bandClock';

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

describe('clock standing', () => {
  it('sorts the offset into unknown, in step, small and far', () => {
    expect(clockStanding(null)).toEqual({ kind: 'unknown' });
    expect(clockStanding(Number.NaN)).toEqual({ kind: 'unknown' });
    expect(clockStanding(0)).toEqual({ kind: 'inStep' });
    expect(clockStanding(0.4)).toEqual({ kind: 'inStep' });
    expect(clockStanding(40)).toEqual({ kind: 'small', direction: 'ahead', seconds: 40 });
    expect(clockStanding(-(CLOCK_FAR_OFF_S - 1))).toEqual({ kind: 'small', direction: 'behind', seconds: CLOCK_FAR_OFF_S - 1 });
    expect(clockStanding(-CLOCK_FAR_OFF_S)).toEqual({ kind: 'far', direction: 'behind', seconds: CLOCK_FAR_OFF_S });
    expect(clockStanding(600)).toEqual({ kind: 'far', direction: 'ahead', seconds: 600 });
  });

  it('splits an offset into sign, minutes and seconds', () => {
    expect(offsetParts(40)).toEqual({ sign: '+', minutes: 0, seconds: 40 });
    expect(offsetParts(-370)).toEqual({ sign: '−', minutes: 6, seconds: 10 });
    expect(offsetParts(0)).toEqual({ sign: '', minutes: 0, seconds: 0 });
  });

  it('writes a clock time with seconds in the given zone', () => {
    expect(clockWithSeconds(3600 * 7 + 60 * 40 + 10, 0)).toBe('07:40:10');
    expect(clockWithSeconds(3600 * 7 + 60 * 40 + 10, 3600)).toBe('08:40:10');
    expect(clockWithSeconds(30, -3600)).toBe('23:00:30');
  });
});

describe('rename check', () => {
  it('needs a new, non-empty name that fits', () => {
    expect(renameCheck('   ', 'Band A')).toEqual({ kind: 'empty', bytes: 0, max: 15 });
    expect(renameCheck(' Band A ', 'Band A')).toEqual({ kind: 'same', bytes: 6, max: 15 });
    expect(renameCheck('é'.repeat(8), 'Band A')).toEqual({ kind: 'over', bytes: 16, max: 15 });
    expect(renameCheck('Band B', 'Band A')).toEqual({ kind: 'ok', bytes: 6, max: 15 });
    expect(renameCheck('Band B', null)).toEqual({ kind: 'ok', bytes: 6, max: 15 });
  });
});

describe('band name record', () => {
  it('round-trips and keys by device', () => {
    const record = { name: 'Band Zwei é', at: 1_700_000_000 };
    expect(parseBandName(serializeBandName(record))).toEqual(record);
    expect(bandNameKey(7)).toBe('bandName.7');
  });

  it('drops records it cannot trust', () => {
    expect(parseBandName(null)).toBeNull();
    expect(parseBandName('{')).toBeNull();
    expect(parseBandName('[]')).toBeNull();
    expect(parseBandName(JSON.stringify({ name: '', at: 1 }))).toBeNull();
    expect(parseBandName(JSON.stringify({ name: 'x'.repeat(16), at: 1 }))).toBeNull();
    expect(parseBandName(JSON.stringify({ name: 'Band', at: 0 }))).toBeNull();
    expect(parseBandName(JSON.stringify({ name: 7, at: 1 }))).toBeNull();
  });
});
