export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function noItem(index: number, length: number): RangeError {
  return new RangeError(`no item at ${index} of ${length}`);
}

/**
 * For an index the code around it already keeps in range; a wrong one throws instead of turning a result into NaN.
 * Loops that run millions of times a night check in place and throw `noItem`: without a JIT the call costs more than the read.
 */
export function itemAt<T>(items: ArrayLike<T>, index: number): T {
  const item = items[index];
  if (item === undefined) throw noItem(index, items.length);
  return item;
}
