import { mkdir, writeFile } from 'node:fs/promises';
import { arch, platform, release } from 'node:os';
import { dirname, resolve } from 'node:path';
import type { BondResult, ConfigKey, DiscoveredDevice, GattService, LockProbeResult, Transport } from '@openhoop/core';
import { MAX_CLOCK_OFFSET_S, clockTrusted, probeLock, readDeviceInformation, readKeys } from '@openhoop/core';
import type { Session } from '@openhoop/core';
import { GATT, formatFirmware, formatSigprocVersion, isDataLockFirmware, parseFirmware, parseHeartRateMeasurement } from '@openhoop/protocol';
import { UsageError } from '../args';
import type { Command, CommandResult } from '../command';
import type { Context } from '../context';
import { modelFromText } from '../devices';
import { WHOOP4_EXPLANATION, WHOOP4_NEXT_COMMAND, bondWithGuidance, isWhoop4, openSession, pickBand, registerDevice, scanForBands } from '../flows';
import { errorMessage, formatDuration, formatIso, timestampForFile } from '../format';

const SECONDS_PER_PAGE = 13.6;
const DEFAULT_HR_SECONDS = 10;
const DEFAULT_SCAN_SECONDS = 8;

export type Step<T> = ({ status: 'ok' } & T) | { status: 'failed'; error: string } | { status: 'skipped'; reason: string };

interface HeartRateSummary {
  seconds: number;
  notifications: number;
  beats: number;
  hr: { min: number; avg: number; max: number } | null;
  rrIntervals: number;
  rrSampleMs: number[];
}

interface SessionSummary {
  firmware: string;
  battery: number;
  onWrist: boolean | null;
  charging: boolean | null;
  hrBroadcast: boolean | null;
  sigprocVersion: string | null;
  hwVersion: string | null;
  pcbaId: number | null;
  bandClockUnixS: number;
  laptopClockUnixS: number;
  clockOffsetS: number | null;
  dataRange: {
    readPage: number;
    writePage: number;
    trimPage: number;
    totalPages: number;
    pagesBehind: number | null;
    newestUnix: number | null;
  };
  backlogHours: number | null;
}

export type Verdict = {
  label: 'OPEN' | 'LOCKED' | 'LOCK NOT INITIALISED' | 'NO DATA' | 'NOT SUPPORTED';
  line: string;
  explanation: string;
  nextCommand: string;
  clock: string | null;
};

export interface Snapshot {
  version: 1;
  generatedAt: string;
  simulated: boolean;
  bluetoothPath: 'real' | 'simulated';
  firmware: string | null;
  state: 'open' | 'locked' | 'no-data' | 'unknown';
  verdict: Verdict | null;
  warnings: string[];
  found: DiscoveredDevice[];
  device: DiscoveredDevice | null;
  steps: {
    scan: Step<{ chosen: DiscoveredDevice }>;
    gatt: Step<{ services: GattService[] }>;
    deviceInformation: Step<{ firmware: string | null; serial: string | null; model: string | null; battery: number | null }>;
    heartRate: Step<{ summary: HeartRateSummary }>;
    bond: Step<{ result: string }>;
    session: Step<{ summary: SessionSummary }>;
    featureFlags: Step<{ keys: ConfigKey[] }>;
    deviceConfig: Step<{ keys: ConfigKey[] }>;
    lockProbe: Step<{
      state: 'open' | 'locked' | 'no-data';
      pagesBehind: number | null;
      sawHistory: boolean;
      sawRealtime: boolean;
      waitedMs: number;
      helloSupported: boolean | null;
      helloLocked: boolean | null;
      lockUninitialized: boolean;
      certRemainingS: number | null;
    }>;
  };
  simulator?: { forbiddenReceived: number; writesReceived: number; dangerousReceived: number };
  snapshotFile?: string;
}

function skipped(reason: string): { status: 'skipped'; reason: string } {
  return { status: 'skipped', reason };
}

async function attempt<T extends object>(ctx: Context, title: string, work: () => Promise<T>): Promise<Step<T>> {
  ctx.log(`\n${title}`);
  try {
    return { status: 'ok', ...(await work()) };
  } catch (error) {
    const message = errorMessage(error);
    ctx.log(`  failed: ${message}`);
    return { status: 'failed', error: message };
  }
}

function pause(ms: number): Promise<void> {
  return new Promise((resolveWait) => {
    setTimeout(resolveWait, ms);
  });
}

async function sampleHeartRate(ctx: Context, transport: Transport, seconds: number): Promise<{ summary: HeartRateSummary }> {
  const rates: number[] = [];
  const rr: number[] = [];
  let notifications = 0;
  const unsubscribe = await transport.subscribe(GATT.heartRateService, GATT.heartRateMeasurement, (data) => {
    notifications += 1;
    const { heartRate, rrMs } = parseHeartRateMeasurement(data);
    if (heartRate > 0) rates.push(heartRate);
    rr.push(...rrMs);
  });
  try {
    await pause(seconds * 1000);
  } finally {
    await unsubscribe().catch(() => undefined);
  }
  const summary: HeartRateSummary = {
    seconds,
    notifications,
    beats: rates.length,
    hr:
      rates.length === 0
        ? null
        : { min: Math.min(...rates), avg: Math.round(rates.reduce((a, b) => a + b, 0) / rates.length), max: Math.max(...rates) },
    rrIntervals: rr.length,
    rrSampleMs: rr.slice(0, 20),
  };
  if (summary.hr === null) ctx.log(`  no heart-rate notifications in ${seconds} s (the band may need to be worn, or it withholds this service)`);
  else {
    ctx.log(`  ${summary.beats} readings, ${summary.hr.min}-${summary.hr.max} bpm (avg ${summary.hr.avg}), ${summary.rrIntervals} R-R intervals`);
  }
  return { summary };
}

async function describeSession(session: Session, laptopNowS: number): Promise<{ summary: SessionSummary }> {
  const hello = session.hello;
  if (hello === null) throw new Error('session has no hello');
  const range = await session.dataRange();
  const behind = range.pagesBehind;
  return {
    summary: {
      firmware: formatFirmware(hello.firmware),
      battery: hello.batteryPercent,
      onWrist: hello.onWrist ?? null,
      charging: hello.charging ?? null,
      hrBroadcast: hello.hrBroadcast ?? null,
      sigprocVersion: hello.sigprocVersion === undefined ? null : formatSigprocVersion(hello.sigprocVersion),
      hwVersion: hello.hwVersion?.join('.') ?? null,
      pcbaId: hello.pcbaId ?? null,
      bandClockUnixS: hello.unixS,
      laptopClockUnixS: Math.floor(laptopNowS),
      clockOffsetS: session.clockOffsetS(),
      dataRange: {
        readPage: range.readPage,
        writePage: range.writePage,
        trimPage: range.trimPage,
        totalPages: range.totalPages,
        pagesBehind: behind,
        newestUnix: range.newestUnix,
      },
      backlogHours: behind === null ? null : Math.round(((behind * SECONDS_PER_PAGE) / 3600) * 10) / 10,
    },
  };
}

function helloLines(s: SessionSummary): string[] {
  const state = (value: boolean | null, yes: string, no: string): string => (value === null ? 'not reported' : value ? yes : no);
  return [
    `  reported by the band: on wrist ${state(s.onWrist, 'yes', 'no')}, charging ${state(s.charging, 'yes', 'no')}, heart rate broadcast ${state(s.hrBroadcast, 'on', 'off')}`,
    `  signal processing ${s.sigprocVersion ?? 'not reported'}, hardware ${s.hwVersion ?? 'not reported'}, board (PCBA) ${s.pcbaId ?? 'not reported'}`,
  ];
}

function helloLockText(probe: LockProbeResult): string {
  if (probe.helloSupported === false) return ', hello rev 3 not supported by this firmware';
  const cert = probe.certRemainingS === null ? '' : ` (cert ${formatDuration(probe.certRemainingS)} / ${probe.certRemainingS} s)`;
  if (probe.lockUninitialized) return `, hello lock NOT INITIALISED (0x80 set)${cert}`;
  return probe.helloLocked === null ? '' : `, hello lock ${probe.helloLocked ? 'LOCKED' : 'unlocked'}${cert}`;
}

function keyLine(key: ConfigKey): string {
  const value = key.valueText ?? (key.valueHex === null ? '(unreadable)' : `0x${key.valueHex}`);
  return `  ${key.key} = ${value}`;
}

export function clockVerdict(offsetS: number | null): string | null {
  if (clockTrusted(offsetS)) return null;
  const state = offsetS === null ? 'CLOCK UNSET: the band clock is not set (sentinel value)' : `CLOCK OFF: the band clock is ${offsetS} s off`;
  return `${state}, so \`sync\` will refuse to read history until it is within ${MAX_CLOCK_OFFSET_S} s, or until you run \`sync --ignore-clock\`, which stores every record including any from before you owned the band.`;
}

export function buildVerdict(
  state: 'open' | 'locked' | 'no-data',
  clock: string | null = null,
  lockDetail: { helloLocked?: boolean | null; lockUninitialized?: boolean; certRemainingS?: number | null } = {},
): Verdict {
  const withClock = (line: string): string => (clock === null ? line : `${line} ${clock}`);
  if (state === 'open') {
    const explanation = 'The band sent history or live data when asked, so its data is readable.';
    const nextCommand = 'npm run openhoop -- sync --owner-since <YYYY-MM-DD the band became yours>';
    return { label: 'OPEN', line: withClock(`OPEN: ${explanation} Next: ${nextCommand}`), explanation, nextCommand, clock };
  }
  if (state === 'locked') {
    const nextCommand = 'npm run openhoop -- live --record';
    if (lockDetail.helloLocked === true) {
      const cert =
        lockDetail.certRemainingS === null || lockDetail.certRemainingS === undefined
          ? ''
          : `, certificate remaining ${lockDetail.certRemainingS} s`;
      const explanation = `The band explicitly reported its data-lock flag in GET_HELLO rev 3 (lock bit 0x40 set${cert}) and sent no history; OpenHoop does not try to get around that.`;
      return {
        label: 'LOCKED',
        line: withClock(`LOCKED (data lock active, data withheld): ${explanation} Next: ${nextCommand}`),
        explanation,
        nextCommand,
        clock,
      };
    }
    const explanation =
      'The band was asked for its backlog and sent nothing, which is how firmware 50.43 and later behaves without a vendor-signed certificate; OpenHoop does not try to get around that.';
    return {
      label: 'LOCKED',
      line: withClock(`LOCKED (firmware 50.43+, data withheld): ${explanation} Next: ${nextCommand}`),
      explanation,
      nextCommand,
      clock,
    };
  }
  if (lockDetail.lockUninitialized === true) {
    const explanation =
      'The band sent no data and said in GET_HELLO rev 3 that its lock state is not set up yet or timed out (bit 0x80 set), so OpenHoop cannot tell whether it is locked.';
    const nextCommand = 'wait a few minutes, then run: npm run openhoop -- triage';
    return { label: 'LOCK NOT INITIALISED', line: withClock(`LOCK NOT INITIALISED: ${explanation} Next: ${nextCommand}`), explanation, nextCommand, clock };
  }
  const explanation =
    'The band answered but sent no data within the wait: it may have no backlog and not be worn, or its firmware is older than 50.43 and it is probably not locked.';
  const nextCommand = 'wear the band for a few minutes, then run: npm run openhoop -- triage';
  return { label: 'NO DATA', line: withClock(`NO DATA: ${explanation} Next: ${nextCommand}`), explanation, nextCommand, clock };
}

const WHOOP4_VERDICT: Verdict = {
  label: 'NOT SUPPORTED',
  line: `NOT SUPPORTED: ${WHOOP4_EXPLANATION} Its live heart rate may already work. Next: ${WHOOP4_NEXT_COMMAND}`,
  explanation: WHOOP4_EXPLANATION,
  nextCommand: WHOOP4_NEXT_COMMAND,
  clock: null,
};

function outputPath(requested: string | undefined, now: Date): string {
  if (requested !== undefined) {
    if (requested.length === 0 || requested.includes('\0')) throw new UsageError('--out needs a file path');
    return resolve(requested);
  }
  return resolve('openhoop-data', `triage-${timestampForFile(now)}.json`);
}

async function run(ctx: Context): Promise<CommandResult> {
  const hrSeconds = ctx.args.int('hr-seconds', 0, 120) ?? DEFAULT_HR_SECONDS;
  const scanSeconds = ctx.args.int('scan-seconds', 1, 60) ?? DEFAULT_SCAN_SECONDS;
  const now = new Date(ctx.nowMs());
  const target = outputPath(ctx.args.string('out'), now);
  const handle = await ctx.transport();
  const { transport } = handle;
  const store = await ctx.store();

  const snapshot: Snapshot = {
    version: 1,
    generatedAt: now.toISOString(),
    simulated: handle.sim !== null,
    bluetoothPath: handle.sim !== null ? 'simulated' : 'real',
    firmware: null,
    state: 'unknown',
    verdict: null,
    warnings: [],
    found: [],
    device: null,
    steps: {
      scan: skipped('not run'),
      gatt: skipped('not run'),
      deviceInformation: skipped('not run'),
      heartRate: skipped('not run'),
      bond: skipped('not run'),
      session: skipped('not run'),
      featureFlags: skipped('not run'),
      deviceConfig: skipped('not run'),
      lockProbe: skipped('not run'),
    },
  };
  const steps = snapshot.steps;

  ctx.log('OpenHoop triage: read-only. Nothing is written to the band and no history is acknowledged.');

  steps.scan = await attempt(ctx, '[1/7] Scan for bands', async () => {
    snapshot.found = await scanForBands(ctx, transport, scanSeconds);
    const chosen = pickBand(ctx, snapshot.found, await store.listDevices());
    snapshot.device = chosen;
    ctx.log(`  using: ${chosen.name ?? '(no name)'} ${chosen.id}`);
    return { chosen };
  });

  const chosen = snapshot.device;
  const link = { up: false };
  if (chosen === null) {
    steps.gatt = skipped('no band selected');
  } else {
    steps.gatt = await attempt(ctx, '[2/7] Connect and list GATT services', async () => {
      await transport.connect(chosen.id);
      link.up = true;
      const services = await transport.services();
      for (const service of services) {
        ctx.log(`  service ${service.uuid}`);
        for (const characteristic of service.characteristics) {
          ctx.log(`    ${characteristic.uuid}  [${characteristic.properties.join(', ')}]`);
        }
      }
      return { services };
    });
  }

  if (!link.up) {
    steps.deviceInformation = skipped('not connected');
    steps.heartRate = skipped('not connected');
  } else {
    steps.deviceInformation = await attempt(ctx, '[3/7] Read device information and sample heart rate (no bond)', async () => {
      const info = await readDeviceInformation(transport);
      ctx.log(`  firmware ${info.firmware ?? 'unreadable'}, serial ${info.serial ?? 'unreadable'}, model ${info.model ?? 'unreadable'}, battery ${info.battery === null ? 'unreadable' : `${info.battery}%`}`);
      return info;
    });
    if (hrSeconds === 0) steps.heartRate = skipped('--hr-seconds 0');
    else {
      steps.heartRate = await attempt(ctx, `  Sampling standard heart rate for ${hrSeconds} s`, () => sampleHeartRate(ctx, transport, hrSeconds));
    }
  }

  // A band whose services stay unknown may be a 4.0, so it is not paired.
  const services = !link.up ? null : steps.gatt.status === 'ok' ? steps.gatt.services : await transport.services().catch(() => null);
  const whoop4 = services !== null && isWhoop4(services);

  const held: { session: Session | null } = { session: null };
  if (!link.up) {
    steps.bond = skipped('not connected');
    steps.session = skipped('not connected');
  } else if (services === null || whoop4) {
    const reason = whoop4 ? 'WHOOP 4.0' : 'the services of the band could not be listed';
    steps.bond = skipped(reason);
    steps.session = skipped(reason);
  } else {
    steps.bond = await attempt(ctx, '[4/7] Bond', async () => ({ result: await bondWithGuidance(ctx, transport) }));
    steps.session = await attempt(ctx, '[5/7] Open a session', async () => {
      const opened = await openSession(ctx, transport);
      held.session = opened.session;
      const described = await describeSession(opened.session, ctx.nowMs() / 1000);
      const s = described.summary;
      const behind = s.dataRange.pagesBehind;
      ctx.log(`  ring: read ${s.dataRange.readPage}, write ${s.dataRange.writePage}, trim ${s.dataRange.trimPage} of ${s.dataRange.totalPages} pages`);
      ctx.log(
        behind === null
          ? '  backlog: unknown'
          : `  backlog: ${behind} pages, about ${formatDuration(behind * SECONDS_PER_PAGE)} of data (1 page is about ${SECONDS_PER_PAGE} s)`,
      );
      for (const line of helloLines(s)) ctx.log(line);
      ctx.log(`  band clock ${formatIso(s.bandClockUnixS)}, laptop clock ${formatIso(s.laptopClockUnixS)}`);
      return described;
    });
  }

  const open = held.session;
  if (open === null) {
    steps.featureFlags = skipped('no session');
    steps.deviceConfig = skipped('no session');
    steps.lockProbe = skipped('no session');
  } else {
    steps.featureFlags = await attempt(ctx, '[6/7] Feature flags and device config', async () => {
      const keys = await readKeys(open, 'featureFlags');
      ctx.log(`  ${keys.length} feature flags`);
      for (const key of keys) ctx.log(keyLine(key));
      return { keys };
    });
    steps.deviceConfig = await attempt(ctx, '  Device config keys', async () => {
      const keys = await readKeys(open, 'deviceConfig');
      ctx.log(`  ${keys.length} config keys`);
      for (const key of keys) ctx.log(keyLine(key));
      return { keys };
    });
    steps.lockProbe = await attempt(ctx, '[7/7] Lock probe (asks for history, waits, aborts, never acknowledges)', async () => {
      const probe = await probeLock(open);
      ctx.log(
        `  state ${probe.state}: history seen ${probe.sawHistory}, live heart rate seen ${probe.sawRealtime}, waited ${(probe.waitedMs / 1000).toFixed(1)} s${helloLockText(probe)}`,
      );
      return {
        state: probe.state,
        pagesBehind: probe.pagesBehind,
        sawHistory: probe.sawHistory,
        sawRealtime: probe.sawRealtime,
        waitedMs: probe.waitedMs,
        helloSupported: probe.helloSupported,
        helloLocked: probe.helloLocked,
        lockUninitialized: probe.lockUninitialized,
        certRemainingS: probe.certRemainingS,
      };
    });
  }

  if (open !== null) await open.close().catch(() => undefined);
  if (link.up) await transport.disconnect().catch(() => undefined);

  const sessionStep = steps.session;
  const infoStep = steps.deviceInformation;
  snapshot.firmware =
    sessionStep.status === 'ok' ? sessionStep.summary.firmware : infoStep.status === 'ok' ? infoStep.firmware : null;
  const parsedFirmware = snapshot.firmware === null ? null : parseFirmware(snapshot.firmware);
  const lockFirmware = parsedFirmware !== null && isDataLockFirmware(parsedFirmware);
  const clock = sessionStep.status === 'ok' ? clockVerdict(sessionStep.summary.clockOffsetS) : null;
  if (whoop4) snapshot.verdict = WHOOP4_VERDICT;
  if (steps.lockProbe.status === 'ok') {
    snapshot.state = steps.lockProbe.state;
    snapshot.verdict = buildVerdict(steps.lockProbe.state, clock, {
      helloLocked: steps.lockProbe.helloLocked,
      lockUninitialized: steps.lockProbe.lockUninitialized,
      certRemainingS: steps.lockProbe.certRemainingS,
    });
  }
  if (lockFirmware && snapshot.state !== 'locked') {
    snapshot.warnings.push(
      `Firmware ${snapshot.firmware} is 50.43 or later: it withholds data without a vendor-signed certificate. If the band reads OPEN now, the certificate it holds may still expire, so sync soon and keep an export of the database.`,
    );
  }
  if (clock !== null && snapshot.verdict === null) snapshot.warnings.push(clock);
  if (steps.bond.status === 'ok' && (steps.bond.result === 'refused' || steps.bond.result === 'unsupported')) {
    snapshot.warnings.push('The band was not bonded, so the bonded steps may have failed. See the pairing instructions above.');
  }
  if (handle.sim !== null) {
    snapshot.simulator = {
      forbiddenReceived: handle.sim.forbiddenReceived,
      writesReceived: handle.sim.writesReceived,
      dangerousReceived: handle.sim.dangerousReceived,
    };
  }
  snapshot.snapshotFile = target;

  const text = JSON.stringify(snapshot, null, 2);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, text, 'utf8');
  if (chosen !== null && !whoop4) {
    await registerDevice(store, chosen, {
      firmware: snapshot.firmware,
      serial: infoStep.status === 'ok' ? infoStep.serial : null,
      model: infoStep.status === 'ok' ? modelFromText(infoStep.model) : null,
      configSnapshot: text,
    });
  }

  ctx.log('\nVerdict');
  if (snapshot.verdict !== null) ctx.log(snapshot.verdict.line);
  else ctx.log('NO VERDICT: the lock probe did not run (see the failed steps above), so the band was not classified. Next: fix the first failed step and run triage again.');
  for (const warning of snapshot.warnings) ctx.log(`WARNING: ${warning}`);
  if (!whoop4) ctx.log('REMINDER: never connect this band to the official WHOOP app; it may update the firmware, and a later firmware can withhold the data; OpenHoop cannot undo that.');
  ctx.log(whoop4 ? `Snapshot saved to ${target}` : `Snapshot saved to ${target} and to the device row in ${ctx.dbPath}`);
  if (handle.sim !== null) {
    ctx.log(`Simulator counters: forbidden ${snapshot.simulator?.forbiddenReceived ?? 0}, write ${snapshot.simulator?.writesReceived ?? 0}, dangerous ${snapshot.simulator?.dangerousReceived ?? 0}`);
  }
  if (ctx.args.flag('share')) {
    const share = buildShareSummary(snapshot);
    ctx.log('\nSafe to post (copy only the block below):');
    ctx.log(formatShareBlock(share));
    return { json: share, exitCode: snapshot.verdict === null ? 1 : 0 };
  }
  return { json: snapshot, exitCode: snapshot.verdict === null ? 1 : 0 };
}

export interface ShareEnvironment {
  os: string;
  node: string;
}

const SHARE_STEPS = [
  'scan',
  'gatt',
  'deviceInformation',
  'heartRate',
  'bond',
  'session',
  'featureFlags',
  'deviceConfig',
  'lockProbe',
] as const satisfies readonly (keyof Snapshot['steps'])[];

type ShareStepName = (typeof SHARE_STEPS)[number];

export interface ShareSummary {
  os: string;
  node: string;
  bluetooth: 'real' | 'simulated' | 'unknown';
  firmware: string | null;
  verdict: Verdict['label'] | 'NO VERDICT';
  steps: Record<ShareStepName, string>;
  featureFlags: string[] | null;
  deviceConfig: string[] | null;
}

/**
 * Fixed allowlist of fields that appear in the `--share` block, in order.
 * Any field added to `Snapshot` later stays out until it is added here.
 */
const SHARE_BLOCK_FIELDS: readonly {
  readonly key: keyof ShareSummary;
  readonly render: (summary: ShareSummary) => string[];
}[] = [
  { key: 'os', render: (summary) => [`OS: ${summary.os}`] },
  { key: 'node', render: (summary) => [`Node: ${summary.node}`] },
  { key: 'bluetooth', render: (summary) => [`Bluetooth: ${summary.bluetooth}`] },
  { key: 'firmware', render: (summary) => [`Firmware: ${summary.firmware ?? 'unknown'}`] },
  { key: 'verdict', render: (summary) => [`Verdict: ${summary.verdict}`] },
  { key: 'steps', render: (summary) => ['Steps:', ...SHARE_STEPS.map((name) => `  ${name}: ${summary.steps[name]}`)] },
  { key: 'featureFlags', render: (summary) => [formatKeyNames('Feature flags', summary.featureFlags)] },
  { key: 'deviceConfig', render: (summary) => [formatKeyNames('Device config', summary.deviceConfig)] },
];

function shareBluetoothPath(path: Snapshot['bluetoothPath']): 'real' | 'simulated' | 'unknown' {
  return path === 'real' || path === 'simulated' ? path : 'unknown';
}

function shareVerdictLabel(verdict: Verdict | null): Verdict['label'] | 'NO VERDICT' {
  if (verdict === null) return 'NO VERDICT';
  switch (verdict.label) {
    case 'OPEN':
    case 'LOCKED':
    case 'LOCK NOT INITIALISED':
    case 'NO DATA':
    case 'NOT SUPPORTED':
      return verdict.label;
    default:
      return 'NO VERDICT';
  }
}

function shareStepStatus(step: Step<object>): 'ok' | 'failed' | 'skipped' {
  return step.status === 'ok' || step.status === 'failed' || step.status === 'skipped' ? step.status : 'failed';
}

function allowedBondResult(result: string): BondResult | null {
  switch (result) {
    case 'bonded':
    case 'already-bonded':
    case 'refused':
    case 'unsupported':
      return result;
    default:
      return null;
  }
}

function shareBondStep(step: Snapshot['steps']['bond']): string {
  if (step.status !== 'ok') return shareStepStatus(step);
  const result = allowedBondResult(step.result);
  return result === null ? 'ok' : `ok (${result})`;
}

function formatKeyNames(label: string, names: readonly string[] | null): string {
  if (names === null) return `${label}: not read`;
  if (names.length === 0) return `${label} (0): none`;
  return `${label} (${names.length}): ${names.join(', ')}`;
}

export function currentShareEnvironment(): ShareEnvironment {
  return { os: `${platform()} ${release()} (${arch()})`, node: process.version };
}

export function buildShareSummary(snapshot: Snapshot, env: ShareEnvironment = currentShareEnvironment()): ShareSummary {
  return {
    os: env.os,
    node: env.node,
    bluetooth: shareBluetoothPath(snapshot.bluetoothPath),
    firmware: typeof snapshot.firmware === 'string' ? snapshot.firmware : null,
    verdict: shareVerdictLabel(snapshot.verdict),
    steps: {
      scan: shareStepStatus(snapshot.steps.scan),
      gatt: shareStepStatus(snapshot.steps.gatt),
      deviceInformation: shareStepStatus(snapshot.steps.deviceInformation),
      heartRate: shareStepStatus(snapshot.steps.heartRate),
      bond: shareBondStep(snapshot.steps.bond),
      session: shareStepStatus(snapshot.steps.session),
      featureFlags: shareStepStatus(snapshot.steps.featureFlags),
      deviceConfig: shareStepStatus(snapshot.steps.deviceConfig),
      lockProbe: shareStepStatus(snapshot.steps.lockProbe),
    },
    featureFlags: snapshot.steps.featureFlags.status === 'ok' ? snapshot.steps.featureFlags.keys.map((entry) => entry.key) : null,
    deviceConfig: snapshot.steps.deviceConfig.status === 'ok' ? snapshot.steps.deviceConfig.keys.map((entry) => entry.key) : null,
  };
}

export function formatShareBlock(summary: ShareSummary): string {
  return ['```', 'OpenHoop triage (safe to post)', ...SHARE_BLOCK_FIELDS.flatMap((field) => field.render(summary)), '```'].join('\n');
}

export const triage: Command = {
  name: 'triage',
  summary: 'Read-only first look at a band: firmware, lock state, ring buffer, configuration',
  usage: ['triage [--out <file>] [--device <id or name>] [--hr-seconds n] [--scan-seconds n] [--share]'],
  options: {
    out: { type: 'string' },
    'hr-seconds': { type: 'string' },
    'scan-seconds': { type: 'string' },
    share: { type: 'boolean' },
  },
  bluetooth: true,
  run,
};
