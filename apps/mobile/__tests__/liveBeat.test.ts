import { nextLive, RR_HOLD_MS } from '@/data/liveBeat';
import type { LiveState } from '@/data/types';

const START = 1_000_000;
const started: LiveState = { active: true, heartRate: null, lastRrMs: null, updatedAt: null, dayLoad: null };

describe('nextLive', () => {
  it('shows the heart rate of a packet without R-R', () => {
    expect(nextLive(started, 70, [], START)).toMatchObject({ active: true, heartRate: 70, lastRrMs: null, updatedAt: START });
  });

  it('keeps the last R-R through packets that carry none', () => {
    const beat = nextLive(started, 70, [840, 860], START);
    expect(beat.lastRrMs).toBe(860);
    const next = nextLive(beat, 71, [], START + 1000);
    expect(next).toMatchObject({ heartRate: 71, lastRrMs: 860 });
    expect(nextLive(next, 71, [], START + RR_HOLD_MS).lastRrMs).toBe(860);
  });

  it('drops an R-R that is too old for the current pulse', () => {
    const beat = nextLive(started, 70, [860], START);
    expect(nextLive(beat, 120, [], START + RR_HOLD_MS + 1).lastRrMs).toBeNull();
  });

  it('keeps the day load', () => {
    expect(nextLive({ ...started, dayLoad: 12 }, 70, [], START).dayLoad).toBe(12);
  });
});
