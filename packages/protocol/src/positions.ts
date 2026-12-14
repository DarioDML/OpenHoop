import { schema, spec } from './schema';
import type { FieldIndex } from './schema';

function offsetOf(fields: FieldIndex, name: string): number {
  const { offset } = spec(fields, name);
  if (offset === undefined) throw new RangeError(`${name} has no fixed offset`);
  return offset;
}

/** Counted from the first byte of a raw frame, for code that reads one byte without the decoder. */
export const HELLO_WRIST_AT: number = schema.commandResponse.bodyOffset + offsetOf(schema.hello, 'on_wrist');
export const EVENT_NUMBER_AT: number = offsetOf(schema.event.fields, 'event');
