import { bandHelloOf, lockDetailOf } from '@/data/bandHello';
import { liveBroadcastPlan, parseHrBroadcast, serializeHrBroadcast } from '@/data/hrBroadcast';

const BASE = { revision: 3, batteryPercent: 80, unixS: 1_800_000_000, firmware: { major: 50, minor: 43, patch: 2, build: 0 } };

describe('bandHelloOf', () => {
  it('takes the state and versions the band reported', () => {
    const hello = { ...BASE, onWrist: true, charging: false, hrBroadcast: true, pcbaId: 7, sigprocVersion: { major: 12, minor: 0, patch: 6 } };
    expect(bandHelloOf(hello, 100)).toEqual({ at: 100, onWrist: true, charging: false, hrBroadcast: true, pcbaId: 7, sigprocVersion: '12.0.6' });
  });

  it('gives null for what the firmware does not report', () => {
    expect(bandHelloOf(BASE, 100)).toEqual({ at: 100, onWrist: null, charging: null, hrBroadcast: null, pcbaId: null, sigprocVersion: null });
  });
});

describe('lockDetailOf', () => {
  it('keeps an uninitialised lock apart from locked and unlocked', () => {
    expect(lockDetailOf({ ...BASE, lockUninitialized: true, certRemainingS: 0 })).toEqual({ helloSupported: true, helloLocked: null, lockUninitialized: true, certRemainingS: 0 });
    expect(lockDetailOf({ ...BASE, locked: false, lockUninitialized: false, certRemainingS: 60 })).toEqual({ helloSupported: true, helloLocked: false, lockUninitialized: false, certRemainingS: 60 });
    expect(lockDetailOf({ ...BASE, locked: true, lockUninitialized: false, certRemainingS: 0 })).toEqual({ helloSupported: true, helloLocked: true, lockUninitialized: false, certRemainingS: 0 });
  });

  it('knows nothing from a reply without the lock byte', () => {
    expect(lockDetailOf({ ...BASE, revision: 1 })).toBeNull();
  });
});

describe('the stored heart rate broadcast', () => {
  it('remembers whether the band reported it or OpenHoop set it', () => {
    const reported = { on: true, at: 100, reported: true };
    expect(parseHrBroadcast(serializeHrBroadcast(reported))).toEqual(reported);
    expect(parseHrBroadcast(serializeHrBroadcast({ on: false, at: 100 }))).toEqual({ on: false, at: 100 });
    expect(parseHrBroadcast('{"on":true,"at":100,"reported":"yes"}')).toEqual({ on: true, at: 100 });
  });

  it('never lets live heart rate switch off a service that is on, and still switches it on when a reported one stays silent', () => {
    expect(liveBroadcastPlan(null)).toBe('borrow');
    expect(liveBroadcastPlan({ on: false, at: 1 })).toBe('borrow');
    expect(liveBroadcastPlan({ on: false, at: 1, reported: true })).toBe('borrow');
    expect(liveBroadcastPlan({ on: true, at: 1 })).toBe('leave');
    expect(liveBroadcastPlan({ on: true, at: 1, reported: true })).toBe('keep-on');
  });
});
