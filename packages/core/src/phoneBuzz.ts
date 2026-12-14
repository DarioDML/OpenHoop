import { Command, EVENT_NUMBER_AT, HELLO_WRIST_AT, buildCommand, hapticPatternBody, stopHapticsBody, toHex } from '@openhoop/protocol';

/** Ready-made frames as hex, so Android can buzz the band while the app is not running. */
export interface PhoneBuzzMessages {
  hello: string;
  call: string;
  alarm: string;
  app: string;
  stop: string;
  wristAt: number;
  eventAt: number;
  doubleTap: number;
}

const WRITE = { confirmWrite: true } as const;
const HELLO_REVISION = 1;
const DOUBLE_TAP = 14;
const LONG_BUZZ: readonly number[] = [16, 158];
const SHORT_BUZZ: readonly number[] = [47, 152];
/** High numbers, so an answer is not taken for one to a command the app itself sent on the same link. */
const FIRST_SEQUENCE = 0xf0;

function buzzFrame(sequence: number, effects: readonly number[], loops: number): string {
  return toHex(buildCommand(Command.RUN_HAPTIC_PATTERN_MAVERICK, hapticPatternBody(loops, effects), sequence, WRITE));
}

export function phoneBuzzMessages(): PhoneBuzzMessages {
  return {
    hello: toHex(buildCommand(Command.GET_HELLO, Uint8Array.of(HELLO_REVISION), FIRST_SEQUENCE)),
    call: buzzFrame(FIRST_SEQUENCE + 1, LONG_BUZZ, 1),
    alarm: buzzFrame(FIRST_SEQUENCE + 2, LONG_BUZZ, 3),
    app: buzzFrame(FIRST_SEQUENCE + 3, SHORT_BUZZ, 2),
    stop: toHex(buildCommand(Command.STOP_HAPTICS, stopHapticsBody(), FIRST_SEQUENCE + 4, WRITE)),
    wristAt: HELLO_WRIST_AT,
    eventAt: EVENT_NUMBER_AT,
    doubleTap: DOUBLE_TAP,
  };
}
