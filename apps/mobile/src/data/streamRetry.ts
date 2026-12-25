const FIRST_PAUSE_MS = 30_000;
const LONGEST_PAUSE_MS = 300_000;

/** How long a workout waits before it asks the band for motion data again after the band refused or was out of reach. */
export class StreamRetry {
  private sessionId: number | null = null;
  private failures = 0;
  private nextAtMs = 0;

  due(sessionId: number, nowMs: number): boolean {
    return !this.failed(sessionId) || nowMs >= this.nextAtMs;
  }

  failed(sessionId: number): boolean {
    return this.sessionId === sessionId && this.failures > 0;
  }

  reset(): void {
    this.failures = 0;
  }

  note(sessionId: number, started: boolean, nowMs: number): void {
    this.failures = started ? 0 : this.failed(sessionId) ? this.failures + 1 : 1;
    this.sessionId = sessionId;
    this.nextAtMs = nowMs + Math.min(FIRST_PAUSE_MS * 2 ** (this.failures - 1), LONGEST_PAUSE_MS);
  }
}
