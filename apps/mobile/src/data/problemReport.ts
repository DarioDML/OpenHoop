import type { BandModel } from '@openhoop/core';

import type { TranslationKey } from '@/i18n';
import type { Copy } from '@/i18n/copy';
import { REPO_URL } from '@/ui/manage/links';

export const REPORT_FORMS = { bug: 'bug.yml', wrongNumber: 'wrong-number.yml' } as const;
export type ReportForm = keyof typeof REPORT_FORMS;

/** Everything a report may contain. The form's other fields stay empty for the user to fill in on GitHub. */
export interface ReportFacts {
  appVersion: string;
  platform: 'android' | 'ios';
  osVersion: string;
  bandModel: BandModel | null;
  bandFirmware: string | null;
}

export const REPORT_FIELDS = ['version', 'platform', 'band'] as const;
export type ReportField = (typeof REPORT_FIELDS)[number];

export const REPORT_FIELD_LABEL: Readonly<Record<ReportField, TranslationKey>> = {
  version: 'report.field.version',
  platform: 'report.field.platform',
  band: 'report.field.band',
};

/** The lines are part of the address, so they reach GitHub when the form opens. Shown with them, before that. */
export const REPORT_NOTICE: Copy = { key: 'report.notice' };

const UNKNOWN = 'unknown';
const MODELS: ReadonlySet<string> = new Set<BandModel>(['5.0', 'MG']);
const VERSION = /^\d{1,5}(?:\.\d{1,5}){0,4}$/;
const API_LEVEL = /^\d{1,3}$/;
const APP_VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}(?:-[a-z]{1,10}(?:\.\d{1,4})?)?$/;

function matching(text: string | null, pattern: RegExp): string {
  const trimmed = text?.trim() ?? '';
  return pattern.test(trimmed) ? trimmed : UNKNOWN;
}

export interface ReportSource {
  appVersion: string | null | undefined;
  os: string;
  /** `Platform.Version`: the API level on Android, the system version on iOS. */
  platformVersion: string | number | null | undefined;
  device: { model: BandModel | null; firmware: string | null };
}

/** Picks the five facts and nothing else; the band's name and serial number are not read. */
export function reportFacts({ appVersion, os, platformVersion, device }: ReportSource): ReportFacts {
  const platform = os === 'ios' ? 'ios' : 'android';
  const raw = platformVersion === null || platformVersion === undefined ? null : String(platformVersion);
  return {
    appVersion: matching(appVersion ?? null, APP_VERSION),
    platform,
    osVersion: matching(raw, platform === 'ios' ? VERSION : API_LEVEL),
    bandModel: device.model !== null && MODELS.has(device.model) ? device.model : null,
    bandFirmware: device.firmware === null ? null : matching(device.firmware, VERSION),
  };
}

export function reportFields(facts: ReportFacts): Readonly<Record<ReportField, string>> {
  return {
    version: `OpenHoop ${facts.appVersion}`,
    platform: facts.platform === 'ios' ? `iOS ${facts.osVersion}` : `Android API ${facts.osVersion}`,
    band: facts.bandModel === null && facts.bandFirmware === null ? UNKNOWN : `${facts.bandModel ?? UNKNOWN}, firmware ${facts.bandFirmware ?? UNKNOWN}`,
  };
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

export function reportDraft(form: ReportForm, facts: ReportFacts): ReportDraft {
  const fields = reportFields(facts);
  const lines = REPORT_FIELDS.map((field) => ({ field, label: REPORT_FIELD_LABEL[field], value: fields[field] }));
  const query = lines.map(({ field, value }) => `${field}=${encodeURIComponent(value)}`);
  return { form, lines, notice: REPORT_NOTICE, url: [`${REPO_URL}/issues/new?template=${REPORT_FORMS[form]}`, ...query].join('&') };
}
