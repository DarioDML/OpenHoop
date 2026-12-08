import { HIGH_FREQ_GIVE_UP_S, HIGH_FREQ_KEY, applyHighFreq, highFreqStep, leaveHighFreq, parseHighFreqFor, type HighFreqHost } from '@/data/smartWakeHighFreq';

const WAKE = 1_800_000_000;

interface FakeHost extends HighFreqHost {
  settings: Map<string, string>;
  calls: string[];
}

function host(opts: { enterFails?: boolean; exitFails?: boolean; readFails?: boolean } = {}): FakeHost {
  const settings = new Map<string, string>();
  const calls: string[] = [];
  return {
    settings,
    calls,
    getSetting: async (key) => {
      if (opts.readFails === true) throw new Error('storage');
      return settings.get(key) ?? null;
    },
    setSetting: async (key, value) => {
      settings.set(key, value);
    },
    enter: async () => {
      calls.push('enter');
      if (opts.enterFails === true) throw new Error('unsupported');
    },
    exit: async () => {
      calls.push('exit');
      if (opts.exitFails === true) throw new Error('gone');
    },
  };
}

describe('parseHighFreqFor', () => {
  it('reads a stored wake time and nothing else', () => {
    expect(parseHighFreqFor(String(WAKE))).toBe(WAKE);
    expect(parseHighFreqFor(null)).toBeNull();
    expect(parseHighFreqFor('')).toBeNull();
    expect(parseHighFreqFor('0')).toBeNull();
    expect(parseHighFreqFor('-5')).toBeNull();
    expect(parseHighFreqFor('soon')).toBeNull();
  });
});

describe('highFreqStep', () => {
  it('enters once inside the window', () => {
    expect(highFreqStep(null, WAKE, WAKE - 3600)).toBe('enter');
    expect(highFreqStep(WAKE, WAKE, WAKE - 3600)).toBeNull();
    expect(highFreqStep(WAKE - 86_400, WAKE, WAKE - 3600)).toBe('enter');
  });

  it('exits once the window has ended or there is no smart alarm', () => {
    expect(highFreqStep(WAKE, WAKE, WAKE + 180)).toBe('exit');
    expect(highFreqStep(WAKE, null, WAKE - 3600)).toBe('exit');
    expect(highFreqStep(null, null, WAKE)).toBeNull();
    expect(highFreqStep(null, WAKE, WAKE - 3 * 3600)).toBeNull();
  });
});

describe('applyHighFreq', () => {
  it('enters, remembers the alarm and does not enter again', async () => {
    const h = host();
    expect(await applyHighFreq(h, WAKE, WAKE - 3600)).toBe('enter');
    expect(h.settings.get(HIGH_FREQ_KEY)).toBe(String(WAKE));
    expect(await applyHighFreq(h, WAKE, WAKE - 3000)).toBeNull();
    expect(h.calls).toEqual(['enter']);
  });

  it('exits after the window and forgets the alarm', async () => {
    const h = host();
    h.settings.set(HIGH_FREQ_KEY, String(WAKE));
    expect(await applyHighFreq(h, null, WAKE + 180)).toBe('exit');
    expect(h.calls).toEqual(['exit']);
    expect(h.settings.get(HIGH_FREQ_KEY)).toBe('');
  });

  it('fails open when the band refuses or is out of reach', async () => {
    const refusing = host({ enterFails: true });
    await expect(applyHighFreq(refusing, WAKE, WAKE - 3600)).resolves.toBe('enter');
    expect(refusing.settings.has(HIGH_FREQ_KEY)).toBe(false);
    const gone = host({ exitFails: true });
    gone.settings.set(HIGH_FREQ_KEY, String(WAKE));
    await expect(applyHighFreq(gone, null, WAKE + 180)).resolves.toBe('exit');
    expect(gone.settings.get(HIGH_FREQ_KEY)).toBe(String(WAKE));
    await expect(applyHighFreq(host({ readFails: true }), WAKE, WAKE - 3600)).resolves.toBe('enter');
  });

  it('does nothing outside the window without an earlier entry', async () => {
    const h = host();
    expect(await applyHighFreq(h, WAKE, WAKE - 4 * 3600)).toBeNull();
    expect(h.calls).toEqual([]);
  });
});

describe('a failed exit', () => {
  it('is retried by the next check and given up half a day after the alarm', async () => {
    const gone = host({ exitFails: true });
    gone.settings.set(HIGH_FREQ_KEY, String(WAKE));
    await applyHighFreq(gone, null, WAKE + 180);
    await applyHighFreq(gone, null, WAKE + 480);
    expect(gone.calls).toEqual(['exit', 'exit']);
    expect(gone.settings.get(HIGH_FREQ_KEY)).toBe(String(WAKE));
    await applyHighFreq(gone, null, WAKE + HIGH_FREQ_GIVE_UP_S);
    expect(gone.settings.get(HIGH_FREQ_KEY)).toBe('');
    await applyHighFreq(gone, null, WAKE + HIGH_FREQ_GIVE_UP_S + 300);
    expect(gone.calls).toHaveLength(3);
  });
});

describe('leaveHighFreq', () => {
  it('exits only when it entered', async () => {
    const idle = host();
    expect(await leaveHighFreq(idle, WAKE - 600)).toBe(false);
    expect(idle.calls).toEqual([]);
    const active = host();
    active.settings.set(HIGH_FREQ_KEY, String(WAKE));
    expect(await leaveHighFreq(active, WAKE - 600)).toBe(true);
    expect(active.calls).toEqual(['exit']);
    expect(active.settings.get(HIGH_FREQ_KEY)).toBe('');
  });

  it('keeps the entry when the band does not confirm the exit', async () => {
    const gone = host({ exitFails: true });
    gone.settings.set(HIGH_FREQ_KEY, String(WAKE));
    expect(await leaveHighFreq(gone, WAKE - 600)).toBe(false);
    expect(gone.settings.get(HIGH_FREQ_KEY)).toBe(String(WAKE));
  });
});
