import { StreamRetry } from '@/data/streamRetry';

describe('asking the band for workout motion again', () => {
  it('waits longer after each failure, up to five minutes', () => {
    const retry = new StreamRetry();
    expect(retry.due(1, 0)).toBe(true);
    const pauses: number[] = [];
    let now = 0;
    for (let i = 0; i < 6; i++) {
      retry.note(1, false, now);
      let wait = 0;
      while (!retry.due(1, now + wait)) wait += 1_000;
      pauses.push(wait / 1000);
      now += wait;
    }
    expect(pauses).toEqual([30, 60, 120, 240, 300, 300]);
  });

  it('starts over after a success, for another workout and when the wearer switches it on again', () => {
    const retry = new StreamRetry();
    retry.note(1, false, 0);
    expect(retry.failed(1)).toBe(true);
    expect(retry.failed(2)).toBe(false);
    expect(retry.due(2, 0)).toBe(true);
    retry.note(1, true, 0);
    expect(retry.due(1, 0)).toBe(true);
    retry.note(1, false, 0);
    retry.reset();
    expect(retry.failed(1)).toBe(false);
  });
});
