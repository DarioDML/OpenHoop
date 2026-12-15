import { CANDIDATE_METRICS, READINESS_BASELINE_Z, compareCandidates, isCandidateMetric, listVendorData, offNightRate } from '@openhoop/core';
import type { CandidateMetric, FitParams, MetricReport, VersionReport } from '@openhoop/core';
import { UsageError } from '../args';
import type { Command, CommandResult } from '../command';
import type { Context } from '../context';
import { chooseStored } from '../devices';
import { table } from '../format';

const NAMES: Readonly<Record<CandidateMetric, string>> = {
  hrv: 'HRV',
  restingHr: 'Resting heart rate',
  respiratory: 'Breathing rate',
  skinTemp: 'Skin temperature change',
  readiness: 'Readiness',
  sleepScore: 'Sleep score',
  maxHr: 'Load (through max heart rate)',
  load: 'Load (curve)',
  stages: 'Sleep stages (deep and REM share)',
};

function fixed(value: number | null | undefined, digits: number): string {
  return value === null || value === undefined ? '-' : value.toFixed(digits);
}

function short(value: number): string {
  return String(Number(value.toFixed(3)));
}

function paramsText(params: FitParams | null): string {
  if (params === null) return '-';
  return Object.entries(params)
    .map(([key, value]) => `${key}=${short(value)}`)
    .join(' ');
}

function versionRow(v: VersionReport): string[] {
  const a = v.heldOut;
  return [
    v.kind,
    v.probe === null ? v.algo : `${v.algo} (${v.probe})`,
    String(v.available),
    fixed(a?.bias, 2),
    a === null ? '-' : `${a.loaLow.toFixed(2)}..${a.loaHigh.toFixed(2)}`,
    fixed(a?.mae, 2),
    fixed(a?.ccc, 3),
    fixed(a?.zCcc, 3),
    paramsText(v.params),
    v.verdict,
  ];
}

const HEALTHY_ALARMS_PER_MONTH = 0.66;

export function offNightLine(rate: { nights: number; perThirty: number }): string {
  if (rate.nights === 0) return '  Unusual nights: no nights with a usual range yet';
  return `  Unusual nights: ${rate.perThirty.toFixed(2)} first alerts per 30 nights over ${rate.nights} nights (Mishra et al. 2020: ${HEALTHY_ALARMS_PER_MONTH} alarms a month in 73 healthy controls)`;
}

export function formatMetric(report: MetricReport, nights: boolean): string[] {
  const lines = [
    `${NAMES[report.metric]} (${report.metric}): ${report.shared} shared nights, ${report.fitNights} fit, ${report.heldOutNights} held out`,
  ];
  const header = ['Kind', 'Version', 'Nights', 'Bias', 'Limits', 'MAE', 'CCC', 'z CCC', 'Fitted', 'Verdict'];
  for (const line of table(header, report.versions.map(versionRow), [2, 3, 5, 6, 7])) lines.push(`  ${line}`);
  const cluster = report.atBaseline;
  if (cluster !== null) {
    lines.push(
      `  Official recovery when Readiness z is within ±${READINESS_BASELINE_Z}: n ${cluster.n}, median ${short(cluster.median)}, quartiles ${short(cluster.q1)} to ${short(cluster.q3)}`,
    );
  }
  if (nights && report.nights.length > 0) {
    const rows = report.nights.map((n) => [n.day, n.heldOut ? 'held out' : 'fit', fixed(n.reference, 2), ...n.values.map((v) => fixed(v, 2))]);
    const names = report.versions.map((v) => (v.probe === null ? v.algo : `${v.algo} (${v.probe})`));
    for (const line of table(['Night', 'Set', 'Official', ...names], rows)) lines.push(`  ${line}`);
  }
  return lines;
}

async function run(ctx: Context): Promise<CommandResult> {
  const metric = ctx.args.string('metric');
  if (metric !== undefined && !isCandidateMetric(metric)) {
    throw new UsageError(`--metric must be one of ${CANDIDATE_METRICS.join(', ')}, got "${metric}"`);
  }
  const nights = ctx.args.flag('nights');
  const store = await ctx.store();
  const device = chooseStored(await store.listDevices(), ctx.deviceSelector);
  ctx.log('This uses the CLI profile. Set it with `openhoop profile` to match the app first.');
  const vendor = await listVendorData(store.driver);
  if (vendor.cycles.length === 0 && vendor.sleeps.length === 0) {
    ctx.log('This database has no imported official data, so there is nothing to compare.');
    return { json: { deviceId: device.id, from: null, to: null, metrics: [] } };
  }
  const profile = await ctx.loadProfile();
  ctx.log('Running every calculation over the exported days...');
  const report = await compareCandidates(store, vendor, { deviceId: device.id, profile, tzOffsetS: ctx.tzOffsetS });
  const metrics = metric === undefined ? report.metrics : report.metrics.filter((m) => m.metric === metric);
  ctx.log(`Nights ${report.from ?? '-'} to ${report.to ?? '-'}; the older two-thirds fit, the newest third is held out.`);
  const stored = report.from === null || report.to === null ? [] : await store.listDays(device.id, report.from, report.to);
  for (const m of metrics) {
    ctx.log('');
    for (const line of formatMetric(m, nights)) ctx.log(line);
    if (m.metric === 'readiness') ctx.log(offNightLine(offNightRate(stored)));
  }
  return { json: { deviceId: device.id, ...report, metrics } };
}

export const compareCommand: Command = {
  name: 'compare',
  summary: 'Developer tool: judge each calculation night by night against imported official data',
  usage: ['compare [--metric <name>] [--nights]'],
  options: { metric: { type: 'string' }, nights: { type: 'boolean' } },
  bluetooth: false,
  run,
};
