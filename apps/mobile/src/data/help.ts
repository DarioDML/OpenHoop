import type { Href } from 'expo-router';

import { translate, type TranslationKey } from '@/i18n';
import { copyText, type Copy } from '@/i18n/copy';
import type { TFunction } from '@/i18n/useT';
import { isIos } from '@/lib/platform';
import type { GuideId } from '@/ui/guide/guides';
import type { DeviceStateId } from '@/ui/manage/deviceState';
import { foldText, meaningfulWords } from '@/ui/settings/settingsIndex';

import { DELETE_UNDO_MS } from './activities';
import { REPORT_NOTICE } from './problemReport';
import { tourList, type TourId, type TourListItem } from '@/ui/guide/tours';
import type { Language, LockState } from './types';

export const HELP_GROUPS = ['find', 'sync', 'missing', 'alarms', 'accuracy', 'privacy', 'band'] as const;
export type HelpGroup = (typeof HELP_GROUPS)[number];

export const HELP_GROUP_TITLE: Readonly<Record<HelpGroup, TranslationKey>> = {
  find: 'help.group.find',
  sync: 'help.group.sync',
  missing: 'help.group.missing',
  alarms: 'help.group.alarms',
  accuracy: 'help.group.accuracy',
  privacy: 'help.group.privacy',
  band: 'help.group.band',
};

/** What an answer may depend on. Nothing here is a health value. */
export interface HelpContext {
  smartWakeAvailable: boolean;
}

export interface HelpParagraph extends Copy {
  label?: Copy;
}

export interface HelpLink {
  label: TranslationKey;
  href: Href;
}

export interface HelpEntry {
  id: string;
  group: HelpGroup;
  question: TranslationKey;
  answer: (context: HelpContext) => readonly HelpParagraph[];
  links?: readonly HelpLink[];
  guide?: GuideId;
  /** A tour that shows the answer on the screen it is about. */
  tour?: TourId;
  report?: boolean;
}

const say = (key: TranslationKey, more: Omit<Copy, 'key'> = {}): HelpParagraph => ({ key, ...more });
const always =
  (...paragraphs: readonly HelpParagraph[]): HelpEntry['answer'] =>
  () =>
    paragraphs;

const LEVEL_PARAGRAPHS: readonly HelpParagraph[] = (['A', 'B', 'C', 'D'] as const).map((level) => ({ key: `level.${level}`, label: { key: 'level.label', params: { level } } }));

const DATA_LINK: HelpLink = { label: 'set.importExport', href: '/you/data' };
const DATA_PLACE: Omit<Copy, 'key'> = { terms: { you: 'you.title', data: DATA_LINK.label } };
const BAND_LINK: HelpLink = { label: 'bandPage.title', href: '/band' };
const ALARM_LINK: HelpLink = { label: 'tonight.title', href: { pathname: '/sleep/tonight', params: { section: 'alarm' } } };
const ACCURACY_LINK: HelpLink = { label: 'aboutx.accuracy.title', href: '/you/accuracy' };

/**
 * Two answers that describe what OpenHoop cannot do yet: sync in the background, and read an export back. When it can,
 * only these two change.
 */
const SYNC_SELF: HelpEntry['answer'] = ({ smartWakeAvailable }) => [say(smartWakeAvailable ? (isIos() ? 'help.a.syncSelfIos' : 'help.a.syncSelfAlarm') : 'help.a.syncSelf')];
const BACKUP: HelpEntry['answer'] = () => [say('help.a.backup', DATA_PLACE)];

export const HELP_ENTRIES: readonly HelpEntry[] = [
  { id: 'fixSleep', group: 'find', question: 'help.q.fixSleep', answer: always(say('sleepx.editIntro'), say('sleepx.editRecalc'), say('sleepx.editPhysio')), guide: 'fixSleep' },
  { id: 'setAlarm', group: 'find', question: 'help.q.setAlarm', answer: always(say('sleepx.alarmIntro')), guide: 'setAlarm' },
  { id: 'addActivity', group: 'find', question: 'help.q.addActivity', answer: always(say('activity.add.formIntro'), say('activity.add.hrNote')), guide: 'addActivity' },
  { id: 'removeWorkout', group: 'find', question: 'help.q.removeWorkout', answer: always(say('help.a.removeWorkout', { params: { seconds: DELETE_UNDO_MS / 1000 }, terms: { training: 'tabs.training', edit: 'activity.details.editShort', delete: 'activity.delete' } })), guide: 'removeWorkout' },
  { id: 'removeNap', group: 'find', question: 'help.q.removeNap', answer: always(say('help.a.removeNap', { terms: { edit: 'lastNight.edit', delete: 'editSleep.delete' } })), guide: 'removeNap' },

  {
    id: 'pair',
    group: 'sync',
    question: 'help.q.pair',
    answer: always(say('onboarding.pair.subtitle'), say('onboarding.official.subtitle'), say('onboarding.official.guideOnlyBody')),
    links: [{ label: 'band.pair', href: '/onboarding/pair' }],
  },
  { id: 'notConnected', group: 'sync', question: 'help.q.notConnected', answer: always(say('states.notConnected.body'), say('onboarding.official.guideOnlyBody')), links: [BAND_LINK] },
  { id: 'syncStopped', group: 'sync', question: 'help.q.syncStopped', answer: always(say('help.a.syncStopped')), links: [BAND_LINK] },
  { id: 'syncOften', group: 'sync', question: 'help.q.syncOften', answer: always(say('help.a.syncOften')), links: [BAND_LINK] },
  { id: 'syncSelf', group: 'sync', question: 'help.q.syncSelf', answer: SYNC_SELF, links: [BAND_LINK] },
  { id: 'switchApps', group: 'sync', question: 'help.q.switchApps', answer: always(say('help.a.officialFirmware'), say('onboarding.official.switchBody'), say('onboarding.official.guideSwitchBody')) },

  {
    id: 'rings',
    group: 'missing',
    question: 'help.q.rings',
    answer: always(say('help.a.rings', { terms: { sleep: 'metric.sleepScore', readiness: 'score.readiness', load: 'score.load' } })),
    tour: 'today',
  },
  { id: 'usualRange', group: 'missing', question: 'help.q.usualRange', answer: always(say('term.normalRange.body')) },
  { id: 'noSync', group: 'sync', question: 'help.q.noSync', answer: always(say('help.a.noSync', { terms: { band: 'bandPage.title' } })), links: [BAND_LINK] },
  { id: 'noNumber', group: 'missing', question: 'help.q.noNumber', answer: always(say('help.a.noNumber'), say('why.footer.noGuessDay')) },
  { id: 'firstNight', group: 'missing', question: 'help.q.firstNight', answer: always(say('states.waitingForData.body'), say('help.a.firstNight')) },
  { id: 'thinSignal', group: 'missing', question: 'help.q.thinSignal', answer: always(say('why.thin.body'), say('why.thin.fit')) },
  {
    id: 'wear',
    group: 'missing',
    question: 'help.q.wear',
    answer: always(say('onboarding.wear.tip1'), say('onboarding.wear.tip2'), say('onboarding.wear.tip4'), say('onboarding.wear.tip5')),
  },
  { id: 'needsMg', group: 'missing', question: 'help.q.needsMg', answer: always(say('states.needsMg.body')) },
  { id: 'wrongNumber', group: 'missing', question: 'help.q.wrongNumber', answer: always(say('help.a.wrongNumber')), report: true },

  { id: 'alarmAlone', group: 'alarms', question: 'help.q.alarmAlone', answer: always(say('alarm.howBody')), links: [ALARM_LINK], guide: 'setAlarm' },
  { id: 'alarmPending', group: 'alarms', question: 'help.q.alarmPending', answer: always(say('alarm.status.pending'), say('help.a.alarmPending')), links: [ALARM_LINK] },
  {
    id: 'alarmNextDay',
    group: 'alarms',
    question: 'help.q.alarmNextDay',
    answer: ({ smartWakeAvailable }) => [say(smartWakeAvailable ? 'alarmx.rearmNote' : 'alarmx.rearmWarning')],
    links: [ALARM_LINK],
  },
  {
    id: 'smartWake',
    group: 'alarms',
    question: 'help.q.smartWake',
    answer: ({ smartWakeAvailable }) => [say('alarmx.deepHint'), say(smartWakeAvailable ? (isIos() ? 'alarm.smart.needsIos' : 'alarm.smart.needs') : isIos() ? 'alarm.smart.unavailableIos' : 'alarm.smart.unavailable')],
  },

  { id: 'levels', group: 'accuracy', question: 'help.q.levels', answer: always(...LEVEL_PARAGRAPHS), links: [ACCURACY_LINK] },
  { id: 'differ', group: 'accuracy', question: 'help.q.differ', answer: always(say('help.a.differ')) },
  { id: 'compare', group: 'accuracy', question: 'help.q.compare', answer: always(say('aboutx.accuracy.noneBody')), links: [ACCURACY_LINK] },
  { id: 'changed', group: 'accuracy', question: 'help.q.changed', answer: always(say('help.a.changed')) },
  { id: 'medical', group: 'accuracy', question: 'help.q.medical', answer: always(say('about.disclaimer')) },

  {
    id: 'where',
    group: 'privacy',
    question: 'help.q.where',
    answer: () => [say('help.a.where', { terms: { you: 'you.title', privacy: 'set.section.privacy' } }), say('help.a.whereFiles', { terms: { raw: 'set.rawSessions' } }), say(isIos() ? 'hc.introIos' : 'hc.intro')],
  },
  { id: 'export', group: 'privacy', question: 'help.q.export', answer: always(say('help.a.export', DATA_PLACE), say('privacy.export.databaseBody')), links: [DATA_LINK] },
  { id: 'backup', group: 'privacy', question: 'help.q.backup', answer: BACKUP, links: [DATA_LINK] },
  { id: 'retention', group: 'privacy', question: 'help.q.retention', answer: always(say('privacy.retentionBody')) },
  { id: 'delete', group: 'privacy', question: 'help.q.delete', answer: always(say('privacy.deleteAllBody')) },
  { id: 'report', group: 'privacy', question: 'help.q.report', answer: always(say('help.a.report'), REPORT_NOTICE), report: true },

  { id: 'firmware', group: 'band', question: 'help.q.firmware', answer: always(say('device.firmwareBody'), say('onboarding.official.firmwareBody')) },
  { id: 'lock', group: 'band', question: 'help.q.lock', answer: always(say('help.a.lock')) },
  { id: 'clock', group: 'band', question: 'help.q.clock', answer: always(say('sync.stop.clock')), links: [BAND_LINK] },
  { id: 'charging', group: 'band', question: 'help.q.charging', answer: always(say('states.charging.body')), links: [BAND_LINK] },
];

const STATE_ENTRY: Readonly<Record<DeviceStateId, string>> = {
  syncing: 'syncStopped',
  dataAtRisk: 'syncOften',
  notConnected: 'notConnected',
  waitingForData: 'firstNight',
  firstDay: 'firstNight',
  charging: 'charging',
  lowBattery: 'charging',
};

export function helpEntry(id: string): HelpEntry | null {
  return HELP_ENTRIES.find((entry) => entry.id === id) ?? null;
}

/** The question that fits what the band page is showing, so that page can open Help in the right place. */
export function helpForBand(state: DeviceStateId | null, lock: LockState): HelpEntry | null {
  if (lock === 'locked') return helpEntry('lock');
  return state === null ? null : helpEntry(STATE_ENTRY[state]);
}

export interface HelpEntryView {
  id: string;
  question: string;
  paragraphs: readonly string[];
  links: readonly { label: string; href: Href }[];
  guide: GuideId | null;
  tour: TourId | null;
  report: boolean;
}

export interface HelpGroupView {
  group: HelpGroup;
  title: string;
  entries: readonly HelpEntryView[];
}

function paragraphText(paragraph: HelpParagraph, t: TFunction): string {
  const text = copyText(paragraph, t);
  return paragraph.label === undefined ? text : `${copyText(paragraph.label, t)}: ${text}`;
}

export function helpEntryView(entry: HelpEntry, context: HelpContext, t: TFunction): HelpEntryView {
  return {
    id: entry.id,
    question: t(entry.question),
    paragraphs: entry.answer(context).map((paragraph) => paragraphText(paragraph, t)),
    links: (entry.links ?? []).map(({ label, href }) => ({ label: t(label), href })),
    guide: entry.guide ?? null,
    tour: entry.tour ?? null,
    report: entry.report ?? false,
  };
}

function groupViews(entries: readonly HelpEntry[], context: HelpContext, t: TFunction): HelpGroupView[] {
  return HELP_GROUPS.flatMap((group) => {
    const own = entries.filter((entry) => entry.group === group);
    return own.length === 0 ? [] : [{ group, title: t(HELP_GROUP_TITLE[group]), entries: own.map((entry) => helpEntryView(entry, context, t)) }];
  });
}

/** The questions the Help page opens with, in this order. */
export const HELP_OFTEN = ['rings', 'noNumber', 'usualRange', 'noSync', 'fixSleep', 'backup', 'levels'] as const;

export interface HelpRow {
  id: string;
  title: string;
  sub: string;
  /** Null for the problem report, which opens in place. */
  href: Href | null;
}

const PROBLEM_ROWS: readonly { id: string; title: TranslationKey; sub: TranslationKey; href: Href | null }[] = [
  { id: 'report', title: 'help.row.report', sub: 'help.row.reportSub', href: null },
  { id: 'band', title: 'help.row.band', sub: 'help.row.bandSub', href: '/band' },
  { id: 'selfTest', title: 'set.selfTest', sub: 'help.row.selfTestSub', href: '/band/diagnostics' },
];

const LOOK_UP_ROWS: readonly { id: string; title: TranslationKey; sub: TranslationKey; href: Href }[] = [
  { id: 'terms', title: 'terms.title', sub: 'terms.aboutBody', href: '/settings/terms' },
  { id: 'accuracy', title: 'help.row.made', sub: 'help.row.madeSub', href: '/you/accuracy' },
  { id: 'coach', title: 'help.row.coach', sub: 'help.row.coachSub', href: '/coach' },
  { id: 'about', title: 'set.about', sub: 'set.about.sub', href: '/settings/about' },
  { id: 'support', title: 'set.support', sub: 'set.support.sub', href: '/settings/support' },
];

export interface HelpPageView {
  searchHint: string;
  often: readonly HelpEntryView[];
  tours: readonly TourListItem[];
  problems: readonly HelpRow[];
  lookUp: readonly HelpRow[];
  /** Every question by group, for search and for "more questions". */
  groups: readonly HelpGroupView[];
}

export function helpPage(context: HelpContext, t: TFunction): HelpPageView {
  const often = HELP_OFTEN.flatMap((id) => {
    const entry = helpEntry(id);
    return entry === null ? [] : [helpEntryView(entry, context, t)];
  });
  const row = ({ id, title, sub, href }: { id: string; title: TranslationKey; sub: TranslationKey; href: Href | null }): HelpRow => ({ id, title: t(title), sub: t(sub), href });
  return { searchHint: t('help.searchHint'), often, tours: tourList(t), problems: PROBLEM_ROWS.map(row), lookUp: LOOK_UP_ROWS.map(row), groups: helpGroups(context, t) };
}

export function helpGroups(context: HelpContext, t: TFunction): HelpGroupView[] {
  return groupViews(HELP_ENTRIES, context, t);
}

function searchText(entry: HelpEntry, context: HelpContext): string {
  const languages: readonly Language[] = ['en', 'nl'];
  return languages
    .map((language) => {
      const view = helpEntryView(entry, context, (key, params) => translate(language, key, params));
      return foldText([view.question, ...view.paragraphs].join(' '));
    })
    .join(' ');
}

/** Groups with only the questions that contain every word, in either language. No words shows everything. */
export function searchHelp(query: string, context: HelpContext, t: TFunction): HelpGroupView[] {
  const words = meaningfulWords(query);
  if (words.length === 0) return helpGroups(context, t);
  const matches = HELP_ENTRIES.filter((entry) => {
    const text = searchText(entry, context);
    return words.every((word) => text.includes(word));
  });
  return groupViews(matches, context, t);
}
