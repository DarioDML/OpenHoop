import { feel } from './haptics';

const FRESH_MS = 300;

let count = 0;
let at = 0;
const listeners = new Set<() => void>();

/** Called where a save is turned down, so the fields at fault shake; being red alone never does that. */
export function refused(): void {
  count += 1;
  at = Date.now();
  void feel('error');
  listeners.forEach((listener) => listener());
}

export function watchRefusals(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function refusalCount(): number {
  return count;
}

/** A field may turn red a moment after the refusal itself; much later it is about something else. */
export function refusalIsFresh(): boolean {
  return Date.now() - at < FRESH_MS;
}
