type Maker = () => unknown;

const withProperty = (bytes: Uint8Array, value: unknown): Uint8Array => Object.assign(bytes, { note: value });
const nan = (payload: number): Float64Array => new Float64Array(new BigUint64Array([0x7ff8000000000000n + BigInt(payload)]).buffer);
class Chunk extends Uint8Array {}

const pairs: [string, Maker, Maker, { equal: boolean; strict: boolean }][] = [
  ['the same bytes', () => new Uint8Array([1, 2, 3]), () => new Uint8Array([1, 2, 3]), { equal: true, strict: true }],
  ['other bytes', () => new Uint8Array([1, 2, 3]), () => new Uint8Array([1, 2, 4]), { equal: false, strict: false }],
  ['another length', () => new Uint8Array([1, 2]), () => new Uint8Array([1, 2, 0]), { equal: false, strict: false }],
  ['nothing', () => new Uint8Array(0), () => new Uint8Array(0), { equal: true, strict: true }],
  ['a view into a larger buffer', () => new Uint8Array([9, 1, 2, 9]).subarray(1, 3), () => new Uint8Array([1, 2]), { equal: true, strict: true }],
  ['another element type', () => new Uint8Array([1, 2]), () => new Int8Array([1, 2]), { equal: false, strict: false }],
  ['a plain array', () => new Uint8Array([1, 2]), () => [1, 2], { equal: false, strict: false }],
  ['a Buffer', () => new Uint8Array([1, 2]), () => Buffer.from([1, 2]), { equal: true, strict: false }],
  ['a subclass', () => new Uint8Array([1, 2]), () => new Chunk([1, 2]), { equal: true, strict: false }],
  ['NaN', () => new Float32Array([Number.NaN]), () => new Float32Array([Number.NaN]), { equal: true, strict: true }],
  ['NaN with other bits', () => nan(0), () => nan(1), { equal: true, strict: false }],
  ['-0 against +0', () => new Float64Array([-0]), () => new Float64Array([0]), { equal: false, strict: false }],
  ['big integers', () => new BigInt64Array([-1n]), () => new BigInt64Array([-1n]), { equal: true, strict: true }],
  ['the same extra property', () => withProperty(new Uint8Array([1]), 'a'), () => withProperty(new Uint8Array([1]), 'a'), { equal: true, strict: true }],
  ['another extra property', () => withProperty(new Uint8Array([1]), 'a'), () => withProperty(new Uint8Array([1]), 'b'), { equal: false, strict: true }],
  ['one extra property', () => withProperty(new Uint8Array([1]), 'a'), () => new Uint8Array([1]), { equal: false, strict: true }],
  ['an extra property that is undefined', () => withProperty(new Uint8Array([1]), undefined), () => new Uint8Array([1]), { equal: true, strict: true }],
];

const passes = (check: () => void): boolean => {
  try {
    check();
    return true;
  } catch {
    return false;
  }
};

const wrap: [string, (value: unknown) => unknown][] = [
  ['bare', (value) => value],
  ['inside an object', (value) => ({ list: [value] })],
];

describe.each(wrap)('typed arrays %s', (_where, inside) => {
  // The expected answers are Jest's own, taken with the shortcut switched off.
  it.each(pairs)('compares %s as Jest does', (_name, left, right, { equal, strict }) => {
    for (const [a, b] of [[left, right], [right, left]] as const) {
      expect(passes(() => expect(inside(a())).toEqual(inside(b())))).toBe(equal);
      expect(passes(() => expect(inside(a())).not.toEqual(inside(b())))).toBe(!equal);
      expect(passes(() => expect(inside(a())).toStrictEqual(inside(b())))).toBe(strict);
    }
  });
});

it('still says which value differs', () => {
  expect(() => expect(new Uint8Array([1, 2, 3])).toEqual(new Uint8Array([1, 7, 3]))).toThrow(/-\s+7,[\s\S]*\+\s+2,/);
});

it('compares megabytes in a moment', () => {
  const started = performance.now();
  expect(new Uint8Array(4_000_000).fill(7)).toEqual(new Uint8Array(4_000_000).fill(7));
  expect(performance.now() - started).toBeLessThan(2_000);
});
