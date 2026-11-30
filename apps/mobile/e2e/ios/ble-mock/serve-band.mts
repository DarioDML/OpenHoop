import { createServer, type Socket } from 'node:net';

import { GATT } from '@openhoop/protocol';
import { SimBand } from '@openhoop/sim';

const PORT = 5099;
const SEED = 20261125;
const HISTORY_DAYS = Number(process.env.BAND_HISTORY_DAYS ?? '3');
const MTU = 185;

interface Request {
  op: 'write' | 'subscribe' | 'unsubscribe' | 'disconnect' | 'reset';
  uuid?: string;
  hex?: string;
}

function fromHex(hex: string): Uint8Array {
  return Uint8Array.from(Buffer.from(hex, 'hex'));
}

function toHex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

function isRequest(value: unknown): value is Request {
  return typeof value === 'object' && value !== null && 'op' in value && typeof value.op === 'string';
}

const band = new SimBand({ seed: SEED, now: () => Date.now() / 1000, historyDays: HISTORY_DAYS, mtu: MTU });
const id = `sim:${SEED}`;

async function hello(): Promise<string> {
  await band.connect(id);
  const services = [];
  for (const service of await band.services()) {
    const characteristics = [];
    for (const { uuid, properties } of service.characteristics) {
      const value = properties.includes('read') ? toHex(await band.read(service.uuid, uuid)) : null;
      characteristics.push({ uuid, properties, value });
    }
    services.push({ uuid: service.uuid, characteristics });
  }
  await band.disconnect();
  return JSON.stringify({ name: 'WHOOP SIM', advertised: GATT.service, services });
}

async function serve(socket: Socket): Promise<void> {
  console.log('the app connected');
  const unsubscribers = new Map<string, () => Promise<void>>();
  const serviceOf = new Map<string, string>();
  let connected = false;
  let text = '';
  let chain: Promise<void> = Promise.resolve();
  let writes = 0;

  const disconnect = async (): Promise<void> => {
    for (const stop of unsubscribers.values()) await stop().catch(() => undefined);
    unsubscribers.clear();
    if (connected) await band.disconnect();
    connected = false;
  };

  const unsubscribe = async (uuid: string): Promise<void> => {
    const stop = unsubscribers.get(uuid);
    unsubscribers.delete(uuid);
    if (typeof stop === 'function') await stop();
  };

  const ensureConnected = async (): Promise<void> => {
    if (connected) return;
    await band.connect(id);
    await band.bond();
    for (const service of await band.services()) for (const { uuid } of service.characteristics) serviceOf.set(uuid.toLowerCase(), service.uuid);
    connected = true;
  };

  const handle = async (request: Request): Promise<void> => {
    if (request.op === 'disconnect' || request.op === 'reset') {
      await disconnect();
      return;
    }
    await ensureConnected();
    const uuid = request.uuid ?? '';
    const service = serviceOf.get(uuid);
    if (service === undefined) return;
    if (request.op === 'write') {
      writes += 1;
      await band.write(service, uuid, fromHex(request.hex ?? ''));
    } else if (request.op === 'subscribe') {
      await unsubscribe(uuid);
      unsubscribers.set(uuid, await band.subscribe(service, uuid, (data) => socket.write(`${JSON.stringify({ uuid, hex: toHex(data) })}\n`)));
    } else {
      await unsubscribe(uuid);
    }
  };

  socket.on('data', (chunk) => {
    text += chunk.toString('utf8');
    const lines = text.split('\n');
    text = lines.pop() ?? '';
    for (const line of lines) {
      const parsed: unknown = JSON.parse(line);
      if (!isRequest(parsed)) continue;
      console.log(`${parsed.op} ${parsed.uuid ?? ''} ${parsed.hex?.slice(0, 60) ?? ''}`);
      chain = chain.then(() => handle(parsed)).catch((error: unknown) => console.error(`${parsed.op} failed: ${String(error)}`));
    }
  });
  socket.on('error', (error) => console.error(`socket: ${error.message}`));
  socket.on('close', () => {
    console.log(`closed after ${writes} writes`);
    chain = chain.then(disconnect);
  });
  socket.write(`${await hello()}\n`);
}

createServer((socket) => void serve(socket)).listen(PORT, '127.0.0.1', () => console.log(`simulated band with ${HISTORY_DAYS} days on port ${PORT}`));
