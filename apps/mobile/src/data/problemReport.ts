import type { BandModel } from '@openhoop/core';

import type { TranslationKey } from '@/i18n';
import type { Copy } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import { REPO_URL } from '@/ui/manage/links';

export const REPORT_FORMS = { bug: 'bug.yml', wrongNumber: 'wrong-number.yml' } as const;
export type ReportForm = keyof typeof REPORT_FORMS;

export const REPORT_TOPICS = ['number', 'sync', 'screen', 'other'] as const;
export type ReportTopic = (typeof REPORT_TOPICS)[number];

export const REPORT_TOPIC_LABEL: Readonly<Record<ReportTopic, TranslationKey>> = {
  number: 'report.topic.number',
  sync: 'report.topic.sync',
  screen: 'report.topic.screen',
  other: 'report.topic.other',
};

export function reportForm(topic: ReportTopic): ReportForm {
  return topic === 'number' ? 'wrongNumber' : 'bug';
}

/** What the user can switch on or off before anything goes out. None of it is a health value. */
export const REPORT_PARTS = ['appPhone', 'band', 'lastSync', 'calculation'] as const;
export type ReportPart = (typeof REPORT_PARTS)[number];
export type ReportParts = Readonly<Record<ReportPart, boolean>>;

export const ALL_PARTS: ReportParts = { appPhone: true, band: true, lastSync: true, calculation: true };

const PART_LABEL: Readonly<Record<ReportPart, TranslationKey>> = {
  appPhone: 'report.part.appPhone',
  band: 'report.part.band',
  lastSync: 'report.part.lastSync',
  calculation: 'report.part.calculation',
};

const PART_SUB: Readonly<Record<Exclude<ReportPart, 'appPhone'>, TranslationKey>> = {
  band: 'report.part.bandSub',
  lastSync: 'report.part.lastSyncSub',
  calculation: 'report.part.calculationSub',
};

export interface LastSync {
  /** Seconds since the epoch. */
  atS: number;
  /** The code of why the last sync stopped; null when it finished. */
  stopped: string | null;
}

/** Everything a report may carry besides the user's own words. */
export interface ReportFacts {
  appVersion: string;
  platform: 'android' | 'ios';
  osVersion: string;
  bandModel: BandModel | null;
  bandFirmware: string | null;
  lastSync: LastSync | null;
}

/** The number the user came from: its name and how it was made, never the value. */
export interface ReportNumber {
  metric: string;
  day: string;
  calculation: string;
  coverage: number | null;
}

export const REPORT_FIELDS = ['version', 'platform', 'band', 'what', 'metric', 'shown'] as const;
export type ReportField = (typeof REPORT_FIELDS)[number];

const FORM_FIELDS: Readonly<Record<ReportForm, readonly ReportField[]>> = {
  bug: ['version', 'platform', 'band', 'what'],
  wrongNumber: ['version', 'platform', 'band', 'metric', 'shown'],
};

export const REPORT_FIELD_LABEL: Readonly<Record<ReportField, TranslationKey>> = {
  version: 'report.field.version',
  platform: 'report.field.platform',
  band: 'report.field.band',
  what: 'report.field.what',
  metric: 'report.field.metric',
  shown: 'report.field.what',
};

/** The lines are part of the address, so they reach GitHub when the form opens. Shown with them, before that. */
export const REPORT_NOTICE: Copy = { key: 'report.notice' };
export const REPORT_TEXT_MAX = 1_500;

const UNKNOWN = 'unknown';
const MODELS: ReadonlySet<string> = new Set<BandModel>(['5.0', 'MG']);
const VERSION = /^\d{1,5}(?:\.\d{1,5}){0,4}$/;
const API_LEVEL = /^\d{1,3}$/;
const APP_VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}(?:-[a-z]{1,10}(?:\.\d{1,4})?)?$/;
const CODE = /^[a-z][a-z-]{0,23}$/;
const CALCULATION = /^[a-z0-9][a-z0-9.-]{0,30}@\d{1,3}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function matching(text: string | null, pattern: RegExp): string {
  const trimmed = text?.trim() ?? '';
  return pattern.test(trimmed) ? trimmed : UNKNOWN;
}

function matchingOrNull(text: string | null, pattern: RegExp): string | null {
  return text === null ? null : matching(text, pattern);
}

export interface ReportSource {
  appVersion: string | null | undefined;
  os: string;
  /** `Platform.Version`: the API level on Android, the system version on iOS. */
  platformVersion: string | number | null | undefined;
  device: { model: BandModel | null; firmware: string | null };
  lastSync?: { atS: number | null; stopped: string | null } | null;
}

/** Picks the facts and nothing else; the band's name and serial number are not read. */
export function reportFacts({ appVersion, os, platformVersion, device, lastSync }: ReportSource): ReportFacts {
  const platform = os === 'ios' ? 'ios' : 'android';
  const raw = platformVersion === null || platformVersion === undefined ? null : String(platformVersion);
  const at = lastSync?.atS ?? null;
  return {
    appVersion: matching(appVersion ?? null, APP_VERSION),
    platform,
    osVersion: matching(raw, platform === 'ios' ? VERSION : API_LEVEL),
    bandModel: device.model !== null && MODELS.has(device.model) ? device.model : null,
    bandFirmware: device.firmware === null ? null : matching(device.firmware, VERSION),
    lastSync: at === null || !Number.isFinite(at) || at <= 0 ? null : { atS: Math.floor(at), stopped: matchingOrNull(lastSync?.stopped ?? null, CODE) },
  };
}

export function reportNumber(metric: string, day: string, calculation: string, coverage: number | null): ReportNumber {
  return {
    metric: metric.trim().slice(0, 40),
    day: DAY.test(day) ? day : UNKNOWN,
    calculation: matching(calculation, CALCULATION),
    coverage: coverage === null || !Number.isFinite(coverage) ? null : Math.min(1, Math.max(0, coverage)),
  };
}

function syncText({ atS, stopped }: LastSync): string {
  const at = new Date(atS * 1000).toISOString().slice(0, 16).replace('T', ' ');
  return stopped === null ? `last sync ${at} UTC, finished` : `last sync ${at} UTC, stopped: ${stopped}`;
}

function numberText({ metric, day, calculation, coverage }: ReportNumber, withCalculation: boolean): string {
  const base = `${metric}, ${day}`;
  if (!withCalculation) return base;
  return `${base}; calculation ${calculation}${coverage === null ? '' : `, coverage ${Math.round(coverage * 100)} %`}`;
}

export interface ReportInput {
  topic: ReportTopic;
  /** The user's own words, as typed. */
  what: string;
  parts: ReportParts;
  facts: ReportFacts;
  number: ReportNumber | null;
}

export function reportFields({ topic, what, parts, facts, number }: ReportInput): Partial<Record<ReportField, string>> {
  const fields: Partial<Record<ReportField, string>> = {};
  if (parts.appPhone) {
    fields.version = `OpenHoop ${facts.appVersion}`;
    fields.platform = facts.platform === 'ios' ? `iOS ${facts.osVersion}` : `Android API ${facts.osVersion}`;
  }
  const band = facts.bandModel === null && facts.bandFirmware === null ? UNKNOWN : `${facts.bandModel ?? UNKNOWN}, firmware ${facts.bandFirmware ?? UNKNOWN}`;
  const sync = parts.lastSync && facts.lastSync !== null ? syncText(facts.lastSync) : null;
  if (parts.band || sync !== null) fields.band = [parts.band ? band : null, sync].filter((part): part is string => part !== null).join('; ');
  const words = what.trim().slice(0, REPORT_TEXT_MAX);
  if (topic === 'number') {
    if (number !== null) fields.metric = numberText(number, parts.calculation);
    if (words !== '') fields.shown = words;
  } else if (words !== '') {
    fields.what = words;
  }
  return fields;
}

export interface ReportLine {
  field: ReportField;
  label: TranslationKey;
  value: string;
}

/** A report ready to be read: the address exists only together with the lines it carries and the notice to show first. */
export interface ReportDraft {
  form: ReportForm;
  lines: readonly ReportLine[];
  notice: Copy;
  url: string;
}

export function reportDraft(input: ReportInput): ReportDraft {
  const form = reportForm(input.topic);
  const fields = reportFields(input);
  const lines = FORM_FIELDS[form].flatMap((field): ReportLine[] => {
    const value = fields[field];
    return value === undefined ? [] : [{ field, label: REPORT_FIELD_LABEL[field], value }];
  });
  const query = lines.map(({ field, value }) => `${field}=${encodeURIComponent(value)}`);
  return { form, lines, notice: REPORT_NOTICE, url: [`${REPO_URL}/issues/new?template=${REPORT_FORMS[form]}`, ...query].join('&') };
}

/** The same lines as text, for "Read it first" and for sharing or saving instead of opening the page. */
export function reportText(draft: ReportDraft, t: TFunction): string {
  return draft.lines.map((line) => `${t(line.label)}: ${line.value}`).join('\n');
}

export interface ReportPartView {
  part: ReportPart;
  title: string;
  sub: string;
}

/** The switches the screen shows; how the number was made only when there is one. */
export function reportPartViews(input: Pick<ReportInput, 'topic' | 'facts' | 'number'>, t: TFunction): readonly ReportPartView[] {
  const app = reportFields({ ...input, what: '', parts: { ...ALL_PARTS, band: false, lastSync: false } });
  return REPORT_PARTS.flatMap((part): ReportPartView[] => {
    if (part === 'calculation' && (input.topic !== 'number' || input.number === null)) return [];
    if (part === 'lastSync' && input.facts.lastSync === null) return [];
    const sub = part === 'appPhone' ? [app.version, app.platform].filter((x): x is string => x !== undefined).join(', ') : t(PART_SUB[part]);
    return [{ part, title: t(PART_LABEL[part]), sub }];
  });
}
