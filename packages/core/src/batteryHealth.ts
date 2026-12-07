import { decodeBatteryLevel, decodeEventDetail, fromHex } from '@openhoop/protocol';
import { consoleLinesBetween } from './consoleLines';
import type { EventRow, Store } from './store/types';

export interface HealthDump {
  stateOfHealthPercent: number;
  fullChargeMah: number;
  cycleCount: number;
}

export interface BatteryHealth {
  percent: number | null;
  estimated: boolean;
  fullChargeMah: number;
  fullChargeAt: number;
  cycleCount: number | null;
  reportedAt: number | null;
}

const BOOT = 15;
const BATTERY_LEVEL = 3;
const FUEL_GAUGE = 63;
const BOOTS_LOOKED_AT = 3;
const BOOT_LOG_BEFORE_S = 60;
const BOOT_LOG_AFTER_S = 300;
const READINGS_LOOKED_AT = 600;
const READINGS_USED = 5;
const MIN_SOC_PERCENT = 20;
const MAX_FULL_CHARGE_MAH = 2_000;
const SAME_CAPACITY = 0.01;

const BETWEEN_LINES = '[\\s\\S]{0,200}?';
const DUMP = new RegExp(
  ['State of Health\\s*->\\s*(\\d+)\\s*percent', 'Full Charge Capacity\\s*->\\s*(\\d+(?:\\.\\d+)?)\\s*mAh', 'Cycle Count\\s*->\\s*(\\d+)\\s*cycle'].join(BETWEEN_LINES),
);

export function parseHealthDump(text: string): HealthDump | null {
  const match = DUMP.exec(text);
  if (match === null) return null;
  const stateOfHealthPercent = Number(match[1]);
  const fullChargeMah = Number(match[2]);
  const cycleCount = Number(match[3]);
  if (stateOfHealthPercent < 1 || stateOfHealthPercent > 100) return null;
  if (!(fullChargeMah > 0) || fullChargeMah > MAX_FULL_CHARGE_MAH) return null;
  return { stateOfHealthPercent, fullChargeMah, cycleCount };
}

async function bootDump(store: Store, deviceId: number): Promise<(HealthDump & { at: number }) | null> {
  for (const boot of await store.latestEventsOf(deviceId, [BOOT], BOOTS_LOOKED_AT)) {
    const lines = await consoleLinesBetween(store, deviceId, boot.t - BOOT_LOG_BEFORE_S, boot.t + BOOT_LOG_AFTER_S);
    const dump = parseHealthDump(lines.map((line) => line.text).join('\n'));
    if (dump === null) continue;
    const first = lines.find((line) => line.text.includes('State of Health'));
    return { ...dump, at: first?.t ?? boot.t };
  }
  return null;
}

function payloadOf(row: EventRow): Uint8Array | null {
  return /^(?:[0-9a-f]{2})*$/i.test(row.payloadHex) ? fromHex(row.payloadHex) : null;
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? upper) + upper) / 2;
}

async function gaugedFullCharge(store: Store, deviceId: number, afterS: number): Promise<{ mah: number; at: number } | null> {
  const rows = await store.latestEventsOf(deviceId, [BATTERY_LEVEL, FUEL_GAUGE], READINGS_LOOKED_AT);
  const socAt = new Map<number, number>();
  for (const row of rows) {
    if (row.event !== BATTERY_LEVEL) continue;
    const payload = payloadOf(row);
    const level = payload === null ? null : decodeBatteryLevel(payload);
    if (level !== null) socAt.set(row.t, level.socPercent);
  }
  const estimates: number[] = [];
  let newest: number | null = null;
  for (const row of rows) {
    if (row.event !== FUEL_GAUGE || row.t <= afterS || estimates.length >= READINGS_USED) continue;
    const soc = socAt.get(row.t);
    const payload = payloadOf(row);
    const detail = payload === null ? null : decodeEventDetail(FUEL_GAUGE, payload);
    if (soc === undefined || soc < MIN_SOC_PERCENT || detail?.kind !== 'fuelGauge') continue;
    const mah = (detail.remainingMah / soc) * 100;
    if (!(mah > 0) || mah > MAX_FULL_CHARGE_MAH) continue;
    estimates.push(mah);
    newest ??= row.t;
  }
  return newest === null ? null : { mah: Math.round(median(estimates) * 10) / 10, at: newest };
}

// The band prints its fuel gauge's state of health only when it boots. Between boots it keeps reporting
// the remaining capacity, so a full charge that shrinks since the boot scales the percentage down with it.
export async function latestBatteryHealth(store: Store, deviceId: number): Promise<BatteryHealth | null> {
  const dump = await bootDump(store, deviceId);
  const gauged = await gaugedFullCharge(store, deviceId, dump?.at ?? Number.NEGATIVE_INFINITY);
  if (dump === null) {
    return gauged === null ? null : { percent: null, estimated: false, fullChargeMah: gauged.mah, fullChargeAt: gauged.at, cycleCount: null, reportedAt: null };
  }
  const reported = { cycleCount: dump.cycleCount, reportedAt: dump.at };
  if (gauged === null) return { percent: dump.stateOfHealthPercent, estimated: false, fullChargeMah: dump.fullChargeMah, fullChargeAt: dump.at, ...reported };
  const estimated = Math.abs(gauged.mah - dump.fullChargeMah) > dump.fullChargeMah * SAME_CAPACITY;
  const percent = estimated ? Math.min(100, Math.round((dump.stateOfHealthPercent * gauged.mah) / dump.fullChargeMah)) : dump.stateOfHealthPercent;
  return { percent, estimated, fullChargeMah: gauged.mah, fullChargeAt: gauged.at, ...reported };
}
