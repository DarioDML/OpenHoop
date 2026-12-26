# @openhoop/protocol

The bytes on the wire of a WHOOP 5.0 / MG band: frames, records, events, commands. For the WHOOP 4.0 only the frames. Pure TypeScript, no dependencies, no Bluetooth.

```ts
import { Reassembler, decodeFrame } from '@openhoop/protocol';

const frames = new Reassembler();

function onNotification(chunk: Uint8Array): void {
  for (const frame of frames.feed(chunk)) {
    const packet = decodeFrame(frame);
    if (packet.kind === 'record') console.log(packet.record.type);
  }
}
```

- `framing.ts` finds and checks frames; `decode.ts` and `records.ts` turn them into packets; `encode.ts` builds test frames.
- `whoop4Framing.ts` does the same for the frames of a WHOOP 4.0. It was not checked on a band, and nothing sends these frames.
- `commands.ts` is the command gate. Every command number has a class. `read` and `session` commands can be built freely, `write` and `dangerous` ones only with an explicit confirmation. Any number that is not listed, firmware and certificate commands included, cannot be built at all.
- `schema/` is the protocol description. The source and test status of each fact is in [docs/provenance.md](../../docs/provenance.md).

Depends on nothing in this repository, and stays that way. Licence: Apache-2.0.
