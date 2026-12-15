import { useEffect, useState } from 'react';
import { AppState, View } from 'react-native';

import { syncDay, type SyncAttempt } from '@/data/backgroundSync/log';
import type { SkipReason } from '@/data/backgroundSync/policy';
import type { BandChecks, BackgroundSyncView } from '@/data/backgroundSync/view';
import type { BandEventView } from '@/data/types';
import { useAppData } from '@/data/context';
import { countKey, type TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { deviceTzOffsetS } from '@/lib/dates';
import { formatClock } from '@/lib/format';
import { isIos } from '@/lib/platform';
import { AppText } from '@/ui/AppText';
import { Card } from '@/ui/Card';
import { Button, Toggle } from '@/ui/controls';
import { bandPaired } from '@/ui/band/missing';
import { Icon } from '@/ui/Icon';
import { ListRow } from '@/ui/ListGroup';
import { radius, spacing, useTheme } from '@/ui/theme';

const DAY_S = 24 * 3600;
const TICKS_S = [18 * 3600, 12 * 3600, 6 * 3600] as const;
/** As long as the band page says "just now". */
const JUST_NOW_S = 60;

function clock(unixS: number): string {
  return formatClock(unixS, deviceTzOffsetS(new Date(unixS * 1000)));
}

export function reasonKey(reason: SkipReason | 'out-of-reach' | 'failed'): TranslationKey {
  return `autoSync.reason.${reason}`;
}

function brought(entry: SyncAttempt): boolean {
  return entry.result === 'done' || entry.result === 'cut-short';
}

function tried(entry: SyncAttempt): boolean {
  return brought(entry) || entry.result === 'failed' || entry.result === 'out-of-reach';
}

export type SyncLead =
  | { kind: 'none' }
  | { kind: 'synced'; at: number; samples: number; justNow: boolean }
  /** Only when the newest try failed and nothing synced after it. */
  | { kind: 'failed'; at: number; reason: 'out-of-reach' | 'failed'; lastSync: SyncAttempt | null };

/** What the card says first: the newest outcome, whatever happened earlier in the day. */
export function syncLead(log: readonly SyncAttempt[], nowS: number): SyncLead {
  const tries = log.filter(tried).sort((a, b) => a.at - b.at);
  const newest = tries.at(-1);
  if (newest === undefined) return { kind: 'none' };
  if (brought(newest)) return { kind: 'synced', at: newest.at, samples: newest.samples, justNow: nowS - newest.at < JUST_NOW_S };
  const lastSync = [...tries].reverse().find(brought) ?? null;
  return { kind: 'failed', at: newest.at, reason: newest.result === 'out-of-reach' ? 'out-of-reach' : 'failed', lastSync };
}

function syncedText(entry: { at: number; samples: number }, t: (key: TranslationKey, params?: Record<string, string | number>) => string): string {
  return t(countKey(entry.samples, 'autoSync.lastOne', 'autoSync.last'), { time: clock(entry.at), count: entry.samples });
}

function leadHeadline(lead: SyncLead, t: (key: TranslationKey, params?: Record<string, string | number>) => string): string {
  return lead.kind === 'none'
    ? t('autoSync.never')
    : lead.kind === 'failed'
      ? t('autoSync.failedAt', { time: clock(lead.at) })
      : lead.justNow
        ? t(countKey(lead.samples, 'autoSync.justNowOne', 'autoSync.justNow'), { count: lead.samples })
        : syncedText(lead, t);
}

function SyncLeadLines({ lead, next }: { lead: SyncLead; next: number | null }) {
  const { t } = useT();
  const { colors } = useTheme();
  const headline = leadHeadline(lead, t);
  return (
    <View style={{ gap: 2 }} testID="auto-sync-lead">
      <AppText variant="bodyStrong" color={lead.kind === 'failed' ? colors.warning : undefined} testID="auto-sync-last">
        {headline}
      </AppText>
      {lead.kind === 'failed' ? (
        <AppText variant="label" soft testID="auto-sync-failed-why">
          {[t(reasonKey(lead.reason)), ...(lead.lastSync === null ? [] : [`${syncedText(lead.lastSync, t)}.`])].join(' ')}
        </AppText>
      ) : null}
      {next === null ? null : (
        <AppText variant="label" soft testID="auto-sync-next">
          {t('autoSync.next', { time: clock(next) })}
        </AppText>
      )}
    </View>
  );
}

/** Syncs that ran without being asked join what the band did, newest first. */
export function withOwnSyncs(events: readonly BandEventView[] | null, log: readonly SyncAttempt[], limit: number): BandEventView[] | null {
  if (events === null) return null;
  const own = log
    .filter((entry) => (entry.trigger === 'background' || entry.trigger === 'refresh' || entry.trigger === 'opened') && brought(entry) && entry.samples > 0)
    .map((entry): BandEventView => ({ t: entry.at, kind: 'sync', text: countKey(entry.samples, 'bandPage.event.syncedSelfOne', 'bandPage.event.syncedSelf'), params: { count: entry.samples } }));
  return [...events, ...own].sort((a, b) => b.t - a.t).slice(0, limit);
}

/** The last 24 hours of tries as marks on a line: a sync, or a try that could not sync. */
export function SyncStrip({ log, nowS }: { log: readonly SyncAttempt[]; nowS: number }) {
  const { t } = useT();
  const { colors } = useTheme();
  const day = syncDay(log, nowS);
  const gap = day.longestGap;
  const label =
    gap === null ? t('autoSync.strip.label', { count: day.syncs }) : t('autoSync.strip.labelGap', { count: day.syncs, from: clock(gap.from), to: clock(gap.to) });
  const marks = log.filter((entry) => entry.at > nowS - DAY_S && entry.at <= nowS && (brought(entry) || entry.result === 'failed' || entry.result === 'out-of-reach'));
  const at = (t0: number): `${number}%` => `${Math.min(100, Math.max(0, ((t0 - (nowS - DAY_S)) / DAY_S) * 100))}%`;
  return (
    <View style={{ gap: spacing.xs }} testID="sync-strip">
      <View accessible accessibilityRole="image" accessibilityLabel={label} style={{ height: 28, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, overflow: 'hidden' }}>
        {gap === null ? null : <View style={{ position: 'absolute', top: 0, bottom: 0, left: at(gap.from), width: `${((gap.to - gap.from) / DAY_S) * 100}%`, backgroundColor: colors.warningSoft }} testID="sync-strip-gap" />}
        {marks.map((entry) => (
          <View
            key={`${entry.at}-${entry.trigger}`}
            style={{ position: 'absolute', top: 4, bottom: 4, left: at(entry.at), width: 3, marginLeft: -1, borderRadius: 2, backgroundColor: brought(entry) ? colors.accent : colors.warning }}
            testID={brought(entry) ? 'sync-strip-sync' : 'sync-strip-failed'}
          />
        ))}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {TICKS_S.map((back) => (
          <AppText key={back} variant="label" muted numeric>
            {clock(nowS - back)}
          </AppText>
        ))}
        <AppText variant="label" muted>
          {t('autoSync.strip.now')}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.lg, rowGap: spacing.xs }}>
        <Legend color={colors.accent} text={t('autoSync.legend.sync')} />
        <Legend color={colors.warning} text={t('autoSync.legend.failed')} />
      </View>
      {gap === null ? null : <GapNote gap={gap} log={log} />}
    </View>
  );
}

function Legend({ color, text }: { color: string; text: string }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
      <View style={{ width: 3, height: 14, borderRadius: 2, backgroundColor: color }} />
      <AppText variant="label" soft>
        {text}
      </AppText>
    </View>
  );
}

/** A stretch without a sync is told after the newest outcome, in the past tense once a sync ended it. */
function GapNote({ gap, log }: { gap: { from: number; to: number; reasons: SkipReason[] }; log: readonly SyncAttempt[] }) {
  const { t } = useT();
  const failed = log.some((entry) => entry.at > gap.from && entry.at < gap.to && (entry.result === 'out-of-reach' || entry.result === 'failed'));
  const reasons = [...gap.reasons.map(reasonKey), ...(failed && gap.reasons.length === 0 ? [reasonKey('out-of-reach')] : [])].map((key) => t(key));
  const after = log.find((entry) => entry.at >= gap.to && brought(entry));
  if (after === undefined && reasons.length === 0) return null;
  const opening = after === undefined ? t('autoSync.gapSince', { from: clock(gap.from) }) : t('autoSync.gap', { from: clock(gap.from), to: clock(gap.to) });
  return (
    <AppText variant="label" soft testID="sync-strip-gap-note">
      {[opening, ...reasons, ...(after === undefined ? [] : [t('autoSync.kept', { time: clock(after.at) })])].join(' ')}
    </AppText>
  );
}

function Check({ ok, text, testID }: { ok: boolean; text: string; testID: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 32 }} testID={testID}>
      <Icon name={ok ? 'check' : 'close'} size={18} strokeWidth={2.5} color={ok ? colors.positive : colors.warning} />
      <AppText variant="body" style={{ flex: 1, minWidth: 0 }}>
        {text}
      </AppText>
    </View>
  );
}

function lastLine(view: BackgroundSyncView, waiting: SkipReason | null, t: (key: TranslationKey, params?: Record<string, string | number>) => string): string | null {
  const last = view.last;
  if (last === null || last.outcome.kind !== 'skipped' || last.outcome.reason === 'recent' || last.outcome.reason === 'off' || last.outcome.reason === waiting) return null;
  return t('autoSync.lastSkip', { time: clock(last.at), reason: t(reasonKey(last.outcome.reason)) });
}

/** The short form for the band page: the switch, the newest outcome and the next try. */
export function AutoSyncRow() {
  const { t } = useT();
  const { backgroundSync, backgroundSyncActions, settings, device, backup } = useAppData();
  if (settings.dataSource !== 'band') return null;
  const nowS = Math.floor(Date.now() / 1000);
  const android = backgroundSync.available;
  const on = android && backgroundSync.on;
  const running = on && bandPaired(device) && !backup.pairAgain;
  const next = running && backgroundSync.nextTryAt !== null && backgroundSync.nextTryAt > nowS ? backgroundSync.nextTryAt : null;
  const lines = [`${leadHeadline(syncLead(backgroundSync.log, nowS), t)}.`, ...(next === null ? [] : [t('autoSync.next', { time: clock(next) })])];
  if (!android) lines.push(t(isIos() ? 'autoSync.body.ios' : 'autoSync.body.off'));
  return (
    <ListRow
      title={t('youBand.autoSync')}
      subtitle={lines.join(' ')}
      chevron={false}
      right={android ? <Toggle label={t('autoSync.switch')} value={on} onChange={(choice) => void backgroundSyncActions.set(choice)} testID="auto-sync-row-toggle" /> : undefined}
      testID="auto-sync-row"
    />
  );
}

/** Whether and how the band syncs without being asked, with the last day of tries and what may stop them. */
export function AutoSyncCard() {
  const { t } = useT();
  const { backgroundSync, backgroundSyncActions, settings, device, backup } = useAppData();
  const [checks, setChecks] = useState<BandChecks | null>(null);
  const nowS = Math.floor(Date.now() / 1000);
  const available = backgroundSync.available;
  const ios = isIos();
  const realBand = settings.dataSource === 'band' && bandPaired(device);
  const on = available && backgroundSync.on;
  const waiting: SkipReason | null = !on ? null : !realBand ? 'no-band' : backup.pairAgain ? 'pair-again' : null;
  const running = on && waiting === null;

  useEffect(() => {
    if (!available || !realBand) return undefined;
    let alive = true;
    const look = (): void => {
      void backgroundSyncActions.checkBand().then(
        (next) => {
          if (alive) setChecks(next);
        },
        () => undefined,
      );
    };
    look();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') look();
    });
    return () => {
      alive = false;
      subscription.remove();
    };
  }, [available, realBand, backgroundSyncActions]);

  if (settings.dataSource !== 'band') return null;
  const lead = syncLead(backgroundSync.log, nowS);
  const next = running && backgroundSync.nextTryAt !== null && backgroundSync.nextTryAt > nowS ? backgroundSync.nextTryAt : null;
  const skip = lastLine(backgroundSync, waiting, t);
  const body = available ? (running ? (ios ? 'autoSync.body.onIos' : 'autoSync.body.on') : 'autoSync.body.off') : ios ? 'autoSync.body.ios' : 'autoSync.body.off';
  return (
    <Card style={{ gap: spacing.md }} testID="auto-sync">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <AppText variant="cardTitle" style={{ flex: 1, minWidth: 0 }}>
          {t(running ? 'autoSync.title.on' : 'autoSync.title.off')}
        </AppText>
        {available ? <Toggle label={t('autoSync.switch')} value={on} onChange={(choice) => void backgroundSyncActions.set(choice)} testID="auto-sync-toggle" /> : null}
      </View>
      <SyncLeadLines lead={lead} next={next} />
      <AppText variant="body" soft testID="auto-sync-body">
        {t(body)}
      </AppText>
      {running && ios ? (
        <AppText variant="label" soft testID="auto-sync-swipe">
          {t('autoSync.swipe')}
        </AppText>
      ) : null}
      {waiting === null ? null : (
        <AppText variant="label" soft testID="auto-sync-waiting">
          {t(reasonKey(waiting))}
        </AppText>
      )}
      <SyncStrip log={backgroundSync.log} nowS={nowS} />
      {skip === null ? null : (
        <AppText variant="label" soft testID="auto-sync-skip">
          {skip}
        </AppText>
      )}
      {available && checks !== null ? (
        <View style={{ gap: spacing.xs }} testID="auto-sync-checks">
          <Check ok={checks.bluetoothOn !== false} text={t(checks.bluetoothOn === false ? 'autoSync.check.bluetoothOff' : 'autoSync.check.bluetoothOn')} testID="check-bluetooth" />
          <Check ok={checks.permission} text={t(checks.permission ? 'autoSync.check.permissionYes' : 'autoSync.check.permissionNo')} testID="check-permission" />
          {checks.paired === false ? <Check ok={false} text={t('autoSync.check.pairedNo')} testID="check-paired" /> : null}
          {checks.unrestrictedBattery === null ? null : (
            <Check ok={checks.unrestrictedBattery} text={t(checks.unrestrictedBattery ? 'autoSync.check.backgroundYes' : 'autoSync.check.backgroundNo')} testID="check-background" />
          )}
        </View>
      ) : null}
      {running && !ios && checks?.unrestrictedBattery !== true ? (
        <View style={{ gap: spacing.sm }} testID="auto-sync-battery">
          <AppText variant="label" soft>
            {t('autoSync.battery.note')}
          </AppText>
          <Button label={t('autoSync.battery.open')} variant="secondary" compact onPress={() => backgroundSyncActions.openBatterySettings()} testID="auto-sync-battery-open" style={{ alignSelf: 'flex-start' }} />
        </View>
      ) : null}
    </Card>
  );
}
