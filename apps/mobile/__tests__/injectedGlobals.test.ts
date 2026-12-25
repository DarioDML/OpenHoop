import injectedGlobals from '../jest/injectedGlobals';

const parameter = (name: string): unknown => new Function(`return globalThis[${JSON.stringify(name)}]`)();

it('hands every module the global itself, not a copy from before the setup files ran', () => {
  const seen: Record<string, unknown> = { Array, ArrayBuffer, BigInt64Array, Boolean, DataView, Error, Float32Array, Float64Array, Infinity, Int16Array, Int32Array, Int8Array, JSON, Map, Math, Number, Object, Reflect, RegExp, Set, String, Symbol, Uint16Array, Uint32Array, Uint8Array, WeakMap, WeakSet, isFinite, isNaN, parseFloat, parseInt };
  expect(Object.keys(seen).sort()).toEqual([...injectedGlobals].sort());
  for (const name of injectedGlobals) expect(seen[name]).toBe(parameter(name));
});

it('leaves out what fake timers, React Native or a test replaces', () => {
  for (const name of ['Date', 'Promise', 'fetch', 'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'performance', 'console', 'process']) expect(injectedGlobals).not.toContain(name);
});

it('sees a method that a test replaces', () => {
  jest.spyOn(Math, 'random').mockReturnValue(0.25);
  expect(Math.random()).toBe(0.25);
  jest.restoreAllMocks();
});
