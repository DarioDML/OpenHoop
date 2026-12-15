import type { TranslationKey } from '@/i18n';

export const DIAGNOSTICS_PARTS = ['connection', 'sync', 'console', 'restarts', 'selftest'] as const;
export type DiagnosticsPart = (typeof DIAGNOSTICS_PARTS)[number];

export const DIAGNOSTICS_PART_TITLE: Readonly<Record<DiagnosticsPart, TranslationKey>> = {
  connection: 'youBand.part.connection',
  sync: 'youBand.part.sync',
  console: 'youBand.part.console',
  restarts: 'youBand.part.restarts',
  selftest: 'set.selfTest',
};

export const DIAGNOSTICS_PART_BODY: Readonly<Record<DiagnosticsPart, TranslationKey>> = {
  connection: 'youBand.part.connectionBody',
  sync: 'youBand.part.syncBody',
  console: 'youBand.part.consoleBody',
  restarts: 'youBand.part.restartsBody',
  selftest: 'help.row.selfTestSub',
};

export const RAW_PARTS = ['live', 'data'] as const;
export type RawPart = (typeof RAW_PARTS)[number];

function pick<T extends string>(options: readonly T[], value: string | string[] | undefined): T | null {
  return typeof value === 'string' ? (options.find((option) => option === value) ?? null) : null;
}

export function diagnosticsPart(value: string | string[] | undefined): DiagnosticsPart | null {
  return pick(DIAGNOSTICS_PARTS, value);
}

export function rawPart(value: string | string[] | undefined): RawPart | null {
  return pick(RAW_PARTS, value);
}
