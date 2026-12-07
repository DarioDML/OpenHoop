import { LOAD_MAX } from '@openhoop/analytics';
import type { DayRecord, Derived } from '@openhoop/core';
import appConfig from '../../mobile/app.json' with { type: 'json' };

export const APP_VERSION: string = appConfig.expo.version;

export interface MetricDefinition {
  name: string;
  unit: string;
  level: 'A' | 'B' | 'C' | 'D';
  meaning: string;
}

interface Reading {
  value: number | null;
  reason: string | null;
}

interface MetricSpec extends MetricDefinition {
  decimals: number;
  read: (day: DayRecord) => Reading;
}

function minutes({ value, reason }: Reading): Reading {
  return { value: value === null ? null : value / 60, reason };
}

function measured(value: number | null, reason: string): Reading {
  return { value, reason: value === null ? reason : null };
}

function shownReadiness(day: DayRecord): Derived {
  if (!day.readinessCalibrating || day.readiness.value === null) return day.readiness;
  return { ...day.readiness, value: null, reason: 'needs-history' };
}

function shownLoad({ value, reason }: Derived): Reading {
  return { value: value === null ? null : Math.min(100, Math.max(0, (value * 100) / LOAD_MAX)), reason };
}

const SPECS = {
  readiness: {
    name: 'Readiness',
    unit: '0 to 100',
    level: 'C',
    meaning: "Last night's HRV, resting heart rate and sleep against your own earlier nights; 50 is a usual night.",
    decimals: 0,
    read: shownReadiness,
  },
  sleep_score: {
    name: 'Sleep score',
    unit: '0 to 100',
    level: 'B',
    meaning: 'How well last night covered what you needed.',
    decimals: 0,
    read: (d) => d.sleep.score,
  },
  load: {
    name: 'Load',
    unit: '0 to 100',
    level: 'B',
    meaning: 'How hard your heart worked over the day.',
    decimals: 0,
    read: (d) => shownLoad(d.load),
  },
  time_asleep: {
    name: 'Time asleep',
    unit: 'minutes',
    level: 'B',
    meaning: 'Time asleep in the main night, naps not counted.',
    decimals: 0,
    read: (d) => minutes(measured(d.sleep.asleepS, 'no-sleep')),
  },
  time_in_bed: {
    name: 'Time in bed',
    unit: 'minutes',
    level: 'B',
    meaning: 'Length of the main night, awake time included.',
    decimals: 0,
    read: (d) => minutes(measured(d.sleep.inBedS, 'no-sleep')),
  },
  sleep_need: {
    name: 'Sleep need',
    unit: 'minutes',
    level: 'B',
    meaning: 'How long you needed to sleep that night, with extra after short nights and hard days.',
    decimals: 0,
    read: (d) => minutes(d.sleep.need),
  },
  sleep_debt: {
    name: 'Sleep debt',
    unit: 'minutes',
    level: 'B',
    meaning: 'Sleep you were still short after that night.',
    decimals: 0,
    read: (d) => minutes(d.sleep.debt),
  },
  hrv: {
    name: 'HRV',
    unit: 'ms',
    level: 'B',
    meaning: 'Variation between heartbeats during sleep (RMSSD); compare it with your own nights only.',
    decimals: 0,
    read: (d) => d.hrv,
  },
  resting_heart_rate: {
    name: 'Resting heart rate',
    unit: 'bpm',
    level: 'B',
    meaning: 'Lowest 5-minute average heart rate during sleep.',
    decimals: 0,
    read: (d) => d.restingHr,
  },
  respiratory_rate: {
    name: 'Respiratory rate',
    unit: 'breaths per minute',
    level: 'B',
    meaning: 'Breathing rate during sleep.',
    decimals: 1,
    read: (d) => d.respiratoryRate,
  },
  blood_oxygen: {
    name: 'Blood oxygen',
    unit: '%',
    level: 'A',
    meaning: 'Average oxygen saturation during sleep, as the band reports it.',
    decimals: 0,
    read: (d) => d.spo2,
  },
  skin_temperature: {
    name: 'Skin temperature',
    unit: '°C',
    level: 'A',
    meaning: 'Average skin temperature during sleep.',
    decimals: 1,
    read: (d) => d.skinTempC,
  },
  skin_temperature_change: {
    name: 'Skin temperature change',
    unit: '°C',
    level: 'A',
    meaning: 'How much warmer or cooler your skin was than on your usual nights.',
    decimals: 1,
    read: (d) => d.skinTempDeviationC,
  },
  steps: {
    name: 'Steps',
    unit: 'steps',
    level: 'A',
    meaning: 'Steps the band counted that day.',
    decimals: 0,
    read: (d) => measured(d.steps, 'no-data'),
  },
} satisfies Record<string, MetricSpec>;

export type MetricKey = keyof typeof SPECS;

const KEYS = Object.keys(SPECS) as MetricKey[];

export const METRICS = Object.fromEntries(
  KEYS.map((key) => {
    const { name, unit, level, meaning } = SPECS[key];
    return [key, { name, unit, level, meaning }];
  }),
) as Record<MetricKey, MetricDefinition>;

export type ExportedDay = Record<MetricKey, number | null> & {
  day: string;
  reasons: Partial<Record<MetricKey, string>>;
  flags: string[];
};

export interface DaysExport {
  generated_at: string;
  app_version: string;
  metrics: Record<MetricKey, MetricDefinition>;
  days: ExportedDay[];
}

function exportDay(record: DayRecord): ExportedDay {
  const reasons: Partial<Record<MetricKey, string>> = {};
  const values = Object.fromEntries(
    KEYS.map((key) => {
      const spec: MetricSpec = SPECS[key];
      const { value, reason } = spec.read(record);
      const shown = value === null || !Number.isFinite(value) ? null : Number(value.toFixed(spec.decimals));
      if (shown === null && reason !== null) reasons[key] = reason;
      return [key, shown];
    }),
  ) as Record<MetricKey, number | null>;
  return { day: record.day, ...values, reasons, flags: record.flags };
}

export function buildDaysExport(records: readonly DayRecord[], meta: { generatedAt: Date; appVersion: string }): DaysExport {
  return {
    generated_at: meta.generatedAt.toISOString(),
    app_version: meta.appVersion,
    metrics: METRICS,
    days: [...records].sort((a, b) => a.day.localeCompare(b.day)).map(exportDay),
  };
}
