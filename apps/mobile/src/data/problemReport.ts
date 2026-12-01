import type { BandModel } from '@openhoop/core';

import type { TranslationKey } from '@/i18n';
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

const UNKNOWN = 'unknown';
const PLATFORM_NAME: Readonly<Record<ReportFacts['platform'], string>> = { android: 'Android', ios: 'iOS' };
const MODELS: ReadonlySet<string> = new Set<BandModel>(['5.0', 'MG']);
const VERSION = /^\d{1,5}(?:\.\d{1,5}){0,4}$/;
const APP_VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}(?:-[a-z]{1,10}(?:\.\d{1,4})?)?$/;

function version(text: string | null, pattern: RegExp = VERSION): string {
  const trimmed = text?.trim() ?? '';
  return pattern.test(trimmed) ? trimmed : UNKNOWN;
}

export interface ReportSource {
  appVersion: string | null | undefined;
  os: string;
  osVersion: string | number | null | undefined;
  device: { model: BandModel | null; firmware: string | null };
}

/** Picks the five facts and nothing else; the band's name and serial number are not read. */
export function reportFacts({ appVersion, os, osVersion, device }: ReportSource): ReportFacts {
  return {
    appVersion: version(appVersion ?? null, APP_VERSION),
    platform: os === 'ios' ? 'ios' : 'android',
    osVersion: version(osVersion === null || osVersion === undefined ? null : String(osVersion)),
    bandModel: device.model !== null && MODELS.has(device.model) ? device.model : null,
    bandFirmware: device.firmware === null ? null : version(device.firmware),
  };
}

export function reportFields(facts: ReportFacts): Readonly<Record<ReportField, string>> {
  return {
    version: `OpenHoop ${facts.appVersion}`,
    platform: `${PLATFORM_NAME[facts.platform]} ${facts.osVersion}`,
    band: facts.bandModel === null && facts.bandFirmware === null ? UNKNOWN : `${facts.bandModel ?? UNKNOWN}, firmware ${facts.bandFirmware ?? UNKNOWN}`,
  };
}

export interface ReportLine {
  field: ReportField;
  label: TranslationKey;
  value: string;
}

/** The exact text that goes into the form, for the user to read before the browser opens. */
export function reportLines(facts: ReportFacts): readonly ReportLine[] {
  const fields = reportFields(facts);
  return REPORT_FIELDS.map((field) => ({ field, label: REPORT_FIELD_LABEL[field], value: fields[field] }));
}

export function reportUrl(form: ReportForm, facts: ReportFacts): string {
  const query = reportLines(facts).map(({ field, value }) => `${field}=${encodeURIComponent(value)}`);
  return [`${REPO_URL}/issues/new?template=${REPORT_FORMS[form]}`, ...query].join('&');
}
