import { Command, encodeCommandResponse, encodeEvent, encodeHelloBody, fromHex, toHex, validateFrame } from '@openhoop/protocol';
import { describe, expect, it } from 'vitest';

import { phoneBuzzMessages } from '../src/phoneBuzz';

const COMMAND_AT = 10;
const BODY_AT = 11;
const messages = phoneBuzzMessages();
const frames = { hello: messages.hello, call: messages.call, alarm: messages.alarm, app: messages.app, stop: messages.stop };

function pattern(hex: string): string {
  return toHex(fromHex(hex).subarray(BODY_AT, BODY_AT + 12));
}

describe('phoneBuzzMessages', () => {
  it.each(Object.entries(frames))('%s is one valid frame that fits in one write', (_name, hex) => {
    const frame = fromHex(hex);
    expect(() => validateFrame(frame)).not.toThrow();
    expect(frame.length).toBeLessThanOrEqual(244);
  });

  it('plays one long buzz for a call, three for an alarm and two short ones for an app', () => {
    for (const hex of [messages.call, messages.alarm, messages.app]) expect(fromHex(hex)[COMMAND_AT]).toBe(Command.RUN_HAPTIC_PATTERN_MAVERICK);
    expect(pattern(messages.call)).toBe('01109e0000000000000000' + '01');
    expect(pattern(messages.alarm)).toBe('01109e0000000000000000' + '03');
    expect(pattern(messages.app)).toBe('012f980000000000000000' + '02');
  });

  it('can stop a buzz and ask for hello', () => {
    expect(fromHex(messages.stop)[COMMAND_AT]).toBe(Command.STOP_HAPTICS);
    expect(fromHex(messages.hello)[COMMAND_AT]).toBe(Command.GET_HELLO);
  });

  it('gives every message its own sequence number', () => {
    expect(new Set(Object.values(frames).map((hex) => fromHex(hex)[9])).size).toBe(5);
  });

  it.each([true, false])('points at the wrist byte of a hello reply (%s)', (onWrist) => {
    const body = encodeHelloBody({ batteryPercent: 50, unixS: 1_700_000_000, firmware: { major: 50, minor: 1, patch: 2, build: 0 }, onWrist });
    const reply = encodeCommandResponse({ sequence: 1, command: Command.GET_HELLO, originSequence: 2, result: 1, body });
    expect(reply[messages.wristAt]).toBe(onWrist ? 1 : 0);
    expect(reply[messages.wristAt - 1]).toBe(0);
  });

  it('points at the event number of an event', () => {
    const event = encodeEvent({ event: messages.doubleTap, unixS: 1_700_000_000 });
    expect(event[messages.eventAt]).toBe(14);
  });
});
