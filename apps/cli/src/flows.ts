import type { BondResult, DayRecord, DeviceRow, DiscoveredDevice, GattService, Store, SyncOptions, SyncResult, Transport } from '@openhoop/core';
import { MAX_CLOCK_OFFSET_S, Session, clearOwedRecompute, earliestNewHistory, loadOwedRecompute, markRecomputeOwed, noteTzOffset, recomputeDays, repairFutureDates, syncHistory, takeSkippedNews } from '@openhoop/core';
import type { HelloInfo } from '@openhoop/protocol';
import { bandGeneration, formatFirmware } from '@openhoop/protocol';
import { CliError } from './args';
import type { Context } from './context';
import { chooseScanned, describeFound } from './devices';
import { formatIso } from './format';

const DAY_S = 86_400;
const PROGRESS_INTERVAL_MS = 1_000;

export const PAIRING_GUIDANCE = [
  'Next step: pair the band in Windows Bluetooth settings while it is in pairing mode, then run this command again.',
  'A band that is still bonded to another phone or app must be unpaired there first; a band keeps one bond at a time.',
];

export const WHOOP4_EXPLANATION =
  'This is a WHOOP 4.0, which OpenHoop cannot read yet. It was not paired and nothing was written to it.';
export const WHOOP4_NEXT_COMMAND = 'npm run openhoop -- live';
const WHOOP4_HELP = 'https://github.com/DarioDML/OpenHoop/issues/359';

export function isWhoop4(services: readonly GattService[]): boolean {
  return bandGeneration(services.map((service) => service.uuid)) === '4.0';
}

/** Runs before pairing: a band keeps one bond at a time, so pairing could cost a 4.0 its link with an app that can read it. */
export async function refuseWhoop4(transport: Transport): Promise<void> {
  if (!isWhoop4(await transport.services())) return;
  throw new CliError(
    [WHOOP4_EXPLANATION, `Its live heart rate may already work: ${WHOOP4_NEXT_COMMAND}`, `Tell us whether it does: ${WHOOP4_HELP}`].join('\n'),
  );
}

export function interruptSignal(): { signal: AbortSignal; release(): void } {
  const controller = new AbortController();
  const onInterrupt = (): void => controller.abort();
  process.once('SIGINT', onInterrupt);
  return { signal: controller.signal, release: () => void process.removeListener('SIGINT', onInterrupt) };
}

export async function scanForBands(ctx: Context, transport: Transport, seconds: number): Promise<DiscoveredDevice[]> {
  ctx.log(`Scanning for bands (${seconds} s)...`);
  const found = await transport.scan(seconds * 1000);
  for (const device of found) ctx.log(`  found: ${describeFound(device)}`);
  return found;
}

export function pickBand(ctx: Context, found: readonly DiscoveredDevice[], stored: readonly DeviceRow[]): DiscoveredDevice {
  return chooseScanned(found, stored, ctx.deviceSelector);
}

export async function registerDevice(
  store: Store,
  found: DiscoveredDevice,
  info: { firmware?: string | null; serial?: string | null; model?: DeviceRow['model']; ownerSince?: number | null; configSnapshot?: string | null },
): Promise<DeviceRow> {
  const existing = (await store.listDevices()).find((d) => d.bleId === found.id);
  return store.upsertDevice({
    bleId: found.id,
    name: found.name ?? existing?.name ?? null,
    model: info.model ?? existing?.model ?? null,
    firmware: info.firmware ?? existing?.firmware ?? null,
    serial: info.serial ?? existing?.serial ?? null,
    ownerSince: info.ownerSince ?? null,
    configSnapshot: info.configSnapshot ?? existing?.configSnapshot ?? null,
  });
}

export async function bondWithGuidance(ctx: Context, transport: Transport): Promise<BondResult> {
  const result = await transport.bond();
  ctx.log(`Bonding: ${result}`);
  if (result === 'unsupported' || result === 'refused') for (const line of PAIRING_GUIDANCE) ctx.log(line);
  return result;
}

export async function openSession(ctx: Context, transport: Transport): Promise<{ session: Session; hello: HelloInfo }> {
  const session = new Session(transport);
  const hello = await session.open();
  ctx.log(`Session open: firmware ${formatFirmware(hello.firmware)}, battery ${hello.batteryPercent}%`);
  const offset = session.clockOffsetS();
  if (offset === null) ctx.log('Band clock: not set (sentinel value); samples cannot be placed in time until it is set.');
  else if (Math.abs(offset) > MAX_CLOCK_OFFSET_S) {
    ctx.log(`Band clock differs from this laptop by ${offset} s (more than ${MAX_CLOCK_OFFSET_S} s).`);
  } else ctx.log(`Band clock offset: ${offset} s`);
  return { session, hello };
}

export function clockRefusalLines(offsetS: number | null): string[] {
  const state = offsetS === null ? 'is not set (it reports a sentinel value)' : `is off by ${offsetS} s (more than ${MAX_CLOCK_OFFSET_S} s)`;
  return [
    `Sync stopped: the band's clock ${state}.`,
    'No history was read from the band and nothing was removed from it; its history is still there.',
    'OpenHoop uses the band clock to tell your records from those of a previous owner, so a wrong clock could make it throw away your own nights.',
    'Options:',
    '  - run sync again with --ignore-clock: every record is stored, including any from before you owned the band;',
    '  - or wait until OpenHoop can set the band clock in a verified way, then sync normally.',
  ];
}

export const CORRUPT_LINES = [
  'Sync stopped: the band sent the same piece of history damaged several times in a row.',
  'That piece was not stored and not acknowledged, so the band still holds it; chunks stored before it are safe.',
  'Next: move the band closer to this computer, away from other Bluetooth and Wi-Fi traffic, and run sync again.',
];

export const PENDING_LINES = [
  'Sync stopped: the band kept answering with only the end of a piece of history it still holds.',
  'That piece was not stored and not acknowledged, so it stays on the band.',
  'Next: wait a minute and run sync again; the band then sends the piece whole.',
];

export interface SyncReport {
  sync: SyncResult;
  recomputedDays: number;
  firstDay: string | null;
  lastDay: string | null;
}

export async function syncAndRecompute(
  ctx: Context,
  store: Store,
  session: Session,
  deviceId: number,
  signal: AbortSignal,
  clockPolicy: NonNullable<SyncOptions['clockPolicy']> = 'strict',
): Promise<SyncReport> {
  const nowS = Math.floor(ctx.nowMs() / 1000);
  await noteTzOffset(store, deviceId, nowS, () => ctx.tzOffsetS);
  const recompute = async (from: number, to: number): Promise<DayRecord[]> =>
    recomputeDays(store, { deviceId, from, to, nowS, profile: await ctx.loadProfile(), tzOffsetS: ctx.tzOffsetS });
  await repairFutureDates(store, deviceId, nowS, async () => void (await recompute(0, Number.MAX_SAFE_INTEGER)));
  const leftBehind = await loadOwedRecompute(store, deviceId);
  const earliest = await earliestNewHistory(store, deviceId);
  const owed = await markRecomputeOwed(store, deviceId, earliest === null ? 0 : earliest - DAY_S);
  let lastPrinted = 0;
  const sync = await syncHistory(session, store, {
    deviceId,
    signal,
    clockPolicy,
    onProgress: (p) => {
      const now = Date.now();
      if (now - lastPrinted < PROGRESS_INTERVAL_MS) return;
      lastPrinted = now;
      const newest = p.newestSampleT === null ? 'n/a' : formatIso(p.newestSampleT);
      ctx.log(`  chunk ${p.chunks}: ${p.samples} samples stored, newest ${newest}`);
    },
  });
  ctx.log(
    `Sync ${sync.stoppedBy}: ${sync.chunks} chunks, ${sync.frames} frames, ${sync.samples} samples stored, ` +
      `${sync.discardedBeforeOwner} discarded (before owner date), ${sync.unknownFrames} unknown frames`,
  );
  if (sync.storeError !== undefined) ctx.log(`The band events of the unfinished chunk could not be stored: ${sync.storeError.message}`);
  if (await takeSkippedNews(store, deviceId)) ctx.log('Part of the history stayed damaged for days. The readable records were stored and the rest was passed over.');
  if (sync.stoppedBy === 'clock') for (const line of clockRefusalLines(session.clockOffsetS())) ctx.log(line);
  if (sync.stoppedBy === 'corrupt') for (const line of CORRUPT_LINES) ctx.log(line);
  if (sync.stoppedBy === 'pending') for (const line of PENDING_LINES) ctx.log(line);
  const range = await store.sampleBounds(deviceId);
  if (range === null || (sync.samples === 0 && leftBehind === null)) {
    await clearOwedRecompute(store, deviceId, owed);
    return { sync, recomputedDays: 0, firstDay: null, lastDay: null };
  }
  ctx.log('Recomputing days...');
  const days = await recompute(Math.max(range.first, owed.from), range.last + 1);
  await clearOwedRecompute(store, deviceId, owed);
  ctx.log(`Recomputed ${days.length} days`);
  return { sync, recomputedDays: days.length, firstDay: days[0]?.day ?? null, lastDay: days[days.length - 1]?.day ?? null };
}
