import { decodeEventDetail, fromHex } from '@openhoop/protocol';
import type { EventDetail } from '@openhoop/protocol';
import type { BatteryHealth } from './batteryHealth';
import { latestBatteryHealth } from './batteryHealth';
import type { EventRow, Store } from './store/types';
import type { WearPhase } from './wear';
import { WEAR_EVENTS, loadWearChanges, wearPhaseOf } from './wear';

export interface BandStatus {
  wear: { phase: WearPhase; since: number } | null;
  charging: { charging: boolean; at: number } | null;
  boot: {
    lastBootAt: number | null;
    bootCount: number | null;
    rebootReason: number | null;
    signalProcessingVersion: string | null;
  };
  battery: BatteryHealth | null;
  batteryTemps: { ambientC: number; cellC: number; at: number } | null;
}

const CHARGING_ON = 7;
const CHARGING_OFF = 8;
const BOOT = 15;
const BOOT_DEVICE_INFO = 61;
const BOOT_COUNTER = 62;
const CHARGER_REPORT = 110;
const FUEL_GAUGE = 63;
const REBOOT_REASON = 112;
const CHARGER_STATUS = 117;
const RECENT = 20;

function detailOf(row: EventRow): EventDetail | null {
  if (!/^(?:[0-9a-f]{2})*$/i.test(row.payloadHex)) return null;
  return decodeEventDetail(row.event, fromHex(row.payloadHex));
}

function chargingOf(row: EventRow): boolean | null {
  if (row.event === CHARGING_ON) return true;
  if (row.event === CHARGING_OFF) return false;
  const detail = detailOf(row);
  return detail?.kind === 'chargerStatus' || detail?.kind === 'chargerReport' ? detail.charging : null;
}

async function newestDetail(store: Store, deviceId: number, event: number): Promise<EventDetail | null> {
  for (const row of await store.latestEventsOf(deviceId, [event], RECENT)) {
    const detail = detailOf(row);
    if (detail !== null) return detail;
  }
  return null;
}

async function newestBatteryTemps(store: Store, deviceId: number): Promise<BandStatus['batteryTemps']> {
  for (const row of await store.latestEventsOf(deviceId, [FUEL_GAUGE], RECENT)) {
    const detail = detailOf(row);
    if (detail?.kind === 'fuelGauge') return { ambientC: detail.ambientTempC, cellC: detail.cellTempC, at: row.t };
  }
  return null;
}

export async function latestBandStatus(store: Store, deviceId: number): Promise<BandStatus> {
  const changes = await loadWearChanges(store, deviceId);
  const lastChange = changes[changes.length - 1];

  let charging: BandStatus['charging'] = null;
  for (const row of await store.latestEventsOf(deviceId, [CHARGING_ON, CHARGING_OFF, CHARGER_REPORT, CHARGER_STATUS], RECENT)) {
    const state = chargingOf(row);
    if (state === null) continue;
    charging = { charging: state, at: row.t };
    break;
  }

  const [boot] = await store.latestEventsOf(deviceId, [BOOT], 1);
  const count = await newestDetail(store, deviceId, BOOT_COUNTER);
  const reboot = await newestDetail(store, deviceId, REBOOT_REASON);
  const info = await newestDetail(store, deviceId, BOOT_DEVICE_INFO);
  const version = info?.kind === 'bootInfo' ? info.signalProcessingVersion : null;

  return {
    wear: lastChange === undefined ? null : { phase: lastChange.phase, since: lastChange.t },
    charging,
    boot: {
      lastBootAt: boot?.t ?? null,
      bootCount: count?.kind === 'bootCounter' ? count.bootCount : null,
      rebootReason: reboot?.kind === 'reboot' ? reboot.preRebootReason : null,
      signalProcessingVersion: version === null ? null : `${version.major}.${version.minor}.${version.patch}`,
    },
    battery: await latestBatteryHealth(store, deviceId),
    batteryTemps: await newestBatteryTemps(store, deviceId),
  };
}

const CHARGING_EVENTS = [CHARGING_ON, CHARGING_OFF, CHARGER_REPORT, CHARGER_STATUS] as const;

export function chargeStartTimes(rows: readonly EventRow[]): number[] {
  const ordered = [...rows].sort((a, b) => a.t - b.t);
  const starts: number[] = [];
  let charging: boolean | null = null;
  for (const row of ordered) {
    const state = chargingOf(row);
    if (state === null) continue;
    const started = row.event === CHARGING_ON ? charging !== true : charging === false;
    if (state && started) starts.push(row.t);
    charging = state;
  }
  return starts;
}

export async function chargeStartsSince(store: Store, deviceId: number, sinceS: number): Promise<number[]> {
  const rows = await store.eventsOf(deviceId, CHARGING_EVENTS);
  return chargeStartTimes(rows).filter((t) => t >= sinceS);
}

export type RecentBandEventKind = 'wearOn' | 'wearOff' | 'chargeStart' | 'chargeStop' | 'reboot' | 'boot';

export interface RecentBandEvent {
  t: number;
  kind: RecentBandEventKind;
  reason: number | null;
}

const RECENT_EVENTS: readonly number[] = [...WEAR_EVENTS, ...CHARGING_EVENTS, BOOT, REBOOT_REASON];
const ROWS_PER_EVENT = 8;

function recentKind(row: EventRow, wear: { last: WearPhase | null }, charge: { last: boolean | null }): RecentBandEvent | null {
  if (row.event === BOOT) return { t: row.t, kind: 'boot', reason: null };
  if (row.event === REBOOT_REASON) {
    const detail = detailOf(row);
    return { t: row.t, kind: 'reboot', reason: detail?.kind === 'reboot' ? detail.preRebootReason : null };
  }
  const phase = wearPhaseOf(row);
  if (phase !== null) {
    if (phase === wear.last) return null;
    wear.last = phase;
    return { t: row.t, kind: phase === 'on' ? 'wearOn' : 'wearOff', reason: null };
  }
  const charging = chargingOf(row);
  if (charging === null || charging === charge.last) return null;
  charge.last = charging;
  return { t: row.t, kind: charging ? 'chargeStart' : 'chargeStop', reason: null };
}

function isWearKind(kind: RecentBandEventKind): boolean {
  return kind === 'wearOn' || kind === 'wearOff';
}

function isChargeKind(kind: RecentBandEventKind): boolean {
  return kind === 'chargeStart' || kind === 'chargeStop';
}

export async function recentBandEvents(store: Store, deviceId: number, limit: number): Promise<RecentBandEvent[]> {
  const window = Math.max(1, limit) * ROWS_PER_EVENT;
  const rows = await store.latestEventsOf(deviceId, RECENT_EVENTS, window);
  const wear: { last: WearPhase | null } = { last: null };
  const charge: { last: boolean | null } = { last: null };
  const out: RecentBandEvent[] = [];
  for (const row of [...rows].reverse()) {
    const event = recentKind(row, wear, charge);
    if (event !== null) out.push(event);
  }
  if (rows.length >= window) {
    const firstWear = out.findIndex((event) => isWearKind(event.kind));
    const firstCharge = out.findIndex((event) => isChargeKind(event.kind));
    const unknownStart = new Set([firstWear, firstCharge]);
    return out.filter((_, index) => !unknownStart.has(index)).reverse().slice(0, limit);
  }
  return out.reverse().slice(0, limit);
}

export interface WearDetection {
  t: number;
  opticalNear: number;
  opticalRatio: number;
  ambient: number;
  skinTempC: number | null;
}

const WEAR_DETECT = 120;
const WEAR_DETECTS_LOOKED_AT = 20;

export async function latestWearDetection(store: Store, deviceId: number): Promise<WearDetection | null> {
  for (const row of await store.latestEventsOf(deviceId, [WEAR_DETECT], WEAR_DETECTS_LOOKED_AT)) {
    const detail = detailOf(row);
    if (detail?.kind !== 'wearDetect') continue;
    return { t: row.t, opticalNear: detail.opticalNear, opticalRatio: detail.opticalRatio, ambient: detail.ambient, skinTempC: detail.skinTempC };
  }
  return null;
}
