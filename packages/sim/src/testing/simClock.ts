import type { Clock } from '@openhoop/core';

const QUIET_TURNS = 3;
const DEFAULT_MAX_STEPS = 5_000;
const MAX_BUSY_TURNS = 1_000_000;

export class ClockBudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClockBudgetError';
  }
}

interface Timer {
  due: number;
  id: number;
  fn: () => void;
}

function turn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/**
 * Virtual time. It moves only inside run(), to the next timer, once nothing else is left to do; a run that would never
 * end throws instead of hanging.
 */
export class SimClock implements Clock {
  steps = 0;
  private activity = 0;
  private timers: Timer[] = [];
  private nextId = 0;

  constructor(
    private t: number,
    private readonly maxSteps = DEFAULT_MAX_STEPS,
  ) {}

  now(): number {
    return this.t;
  }

  schedule(ms: number, fn: () => void): () => void {
    const id = this.nextId++;
    this.timers.push({ due: this.t + ms, id, fn });
    return () => {
      this.timers = this.timers.filter((timer) => timer.id !== id);
    };
  }

  /** Lets time pass between two runs. */
  advance(ms: number): void {
    this.t += ms;
  }

  /** Tells the clock that bytes are still moving, so it must not skip ahead yet. */
  touch(): void {
    this.activity += 1;
  }

  async run<T>(task: Promise<T>): Promise<T> {
    let settled = false;
    const settle = (): void => {
      settled = true;
    };
    task.then(settle, settle);
    for (;;) {
      await this.quiet(() => settled);
      if (settled) return task;
      this.timers.sort((a, b) => a.due - b.due || a.id - b.id);
      const next = this.timers.shift();
      if (next === undefined) throw new ClockBudgetError('stalled: the task waits for something no timer will bring');
      this.steps += 1;
      if (this.steps > this.maxSteps) throw new ClockBudgetError(`did not finish within ${this.maxSteps} timer steps`);
      this.t = Math.max(this.t, next.due);
      next.fn();
    }
  }

  private async quiet(settled: () => boolean): Promise<void> {
    let still = 0;
    let seen = this.activity;
    for (let turns = 0; still < QUIET_TURNS && !settled(); turns++) {
      if (turns > MAX_BUSY_TURNS) throw new ClockBudgetError('the link never went quiet');
      await turn();
      if (this.activity === seen) {
        still += 1;
      } else {
        still = 0;
        seen = this.activity;
      }
    }
  }
}
