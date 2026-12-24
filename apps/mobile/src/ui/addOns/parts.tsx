import { router } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import type { TranslationKey } from '@/i18n';
import { useT } from '@/i18n/useT';
import { addOnsNative } from '@/lib/addOnsNative';
import { signedWithReleaseKey } from '@/lib/updates/buildKind';
import { AppText } from '@/ui/AppText';
import { Button } from '@/ui/controls';
import { Icon, type IconName } from '@/ui/Icon';
import { openInAppBrowser } from '@/ui/manage/inAppBrowser';
import { REPO_URL } from '@/ui/manage/links';
import { radius, spacing, useTheme } from '@/ui/theme';

import { statusOf } from './addOnView';
import { ADD_ON_CONTENT } from './content';
import type { InstallStep } from './installSteps';
import type { AddOnItem } from './useAddOns';

interface ItemProps {
  item: AddOnItem;
}

export function AddOnHead({ item }: ItemProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const { text, icon, tone } = statusOf(item);
  const color = tone === 'muted' ? colors.textMuted : colors[tone];
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      <View style={{ width: 48, height: 48, borderRadius: 14, backgroundColor: colors.accentSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={ADD_ON_CONTENT[item.addOn.id].icon} size={24} color={colors.accent} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <AppText variant="cardTitle">{item.addOn.name}</AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {icon === null ? null : <Icon name={icon} size={16} color={color} strokeWidth={2} />}
          <AppText variant="label" color={color} accessibilityLiveRegion="polite" style={{ flexShrink: 1 }} testID={`add-on-status-${item.addOn.id}`}>
            {t(text)}
          </AppText>
        </View>
      </View>
    </View>
  );
}

export function AboutRow({ item, last = false }: ItemProps & { last?: boolean }) {
  const { t } = useT();
  const { colors } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: '/you/add-ons/[id]', params: { id: item.addOn.id } })}
      testID={`add-on-about-${item.addOn.id}`}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.md,
        minHeight: 52,
        paddingVertical: 6,
        borderTopWidth: 1,
        borderBottomWidth: last ? 0 : 1,
        borderColor: colors.border,
        marginBottom: last ? -spacing.md : 0,
        opacity: pressed ? 0.7 : 1,
      })}>
      <AppText variant="body" color={colors.link} style={{ flex: 1, fontWeight: '500' }}>
        {t('addOns.about')}
      </AppText>
      <Icon name="chevronRight" size={18} color={colors.textMuted} />
    </Pressable>
  );
}

interface Problem {
  title: TranslationKey;
  body: TranslationKey;
}

function problemOf(step: InstallStep): Problem | null {
  if (step.kind === 'closed') return { title: 'addOns.fail.android.title', body: 'addOns.fail.android.body' };
  if (step.kind !== 'failed') return null;
  switch (step.reason) {
    case 'network-off':
      return { title: 'addOns.fail.network.title', body: 'addOns.fail.network.body' };
    case 'download-failed':
      return { title: 'addOns.fail.download.title', body: 'addOns.fail.download.body' };
    case 'hash-mismatch':
      return { title: 'addOns.fail.hash.title', body: 'addOns.fail.hash.body' };
    case 'not-ours':
      return { title: 'addOns.fail.signer.title', body: 'addOns.fail.signer.body' };
    case 'install-failed':
      return { title: 'addOns.fail.android.title', body: 'addOns.fail.installer.body' };
  }
}

/** What went wrong with the last attempt, only while the add-on still has to be installed or updated. */
export function InstallProblem({ item }: ItemProps) {
  const { t } = useT();
  const { colors } = useTheme();
  const problem = item.state === 'missing' || item.state === 'outdated' ? problemOf(item.step) : null;
  if (problem === null) return null;
  return (
    <View style={{ flexDirection: 'row', gap: 10, backgroundColor: colors.negativeSoft, borderRadius: radius.sm, padding: spacing.md }} testID={`add-on-problem-${item.step.kind === 'failed' ? item.step.reason : 'closed'}`}>
      <Icon name="alert" size={20} color={colors.negative} strokeWidth={2} />
      <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
        <AppText variant="bodyStrong" accessibilityLiveRegion="polite">
          {t(problem.title)}
        </AppText>
        <AppText variant="label" soft>
          {t(problem.body)}
        </AppText>
      </View>
    </View>
  );
}

function Hint({ children }: { children: string }) {
  return (
    <AppText variant="caption" muted style={{ textAlign: 'center' }}>
      {children}
    </AppText>
  );
}

export function InstallButtons({ item }: ItemProps) {
  const { t, language } = useT();
  const { colors } = useTheme();
  const [releaseKey] = useState(signedWithReleaseKey);
  const { step, addOn } = item;
  if (!releaseKey) {
    return (
      <AppText variant="label" muted testID="add-on-test-build">
        {t('addOns.testBuild')}
      </AppText>
    );
  }
  const busy = step.kind === 'busy';
  const notAllowed = step.kind === 'failed' && step.reason === 'network-off';
  const blocked = step.kind === 'closed' || (step.kind === 'failed' && step.reason === 'install-failed');
  const first = item.state === 'outdated' ? 'addOns.update' : 'addOns.install';
  const label = busy ? t('update.installing', { percent: Math.round(step.fraction * 100) }) : t(step.kind === 'idle' || notAllowed ? first : 'addOns.retry');
  const guide = `${REPO_URL}/blob/master/docs/${ADD_ON_CONTENT[addOn.id].guide}${language === 'nl' ? '.nl' : ''}.md`;
  return (
    <View style={{ gap: spacing.md }}>
      {notAllowed ? <Button label={t('update.openPrivacy')} onPress={() => router.push('/you/privacy/updates')} testID="add-on-open-privacy" /> : null}
      <Button
        label={label}
        icon="download"
        variant={notAllowed ? 'secondary' : 'primary'}
        busy={busy}
        progress={busy ? step.fraction : undefined}
        onPress={() => void item.install()}
        testID={`add-on-install-${addOn.id}`}
      />
      {blocked ? <Button label={t('addOns.guide')} variant="secondary" icon="link" onPress={() => void openInAppBrowser(guide, colors)} testID="add-on-guide" /> : null}
      {busy ? <Hint>{t('addOns.hint.busy')}</Hint> : step.kind === 'idle' ? <Hint>{t('addOns.hint.install')}</Hint> : null}
    </View>
  );
}

export function openAccess({ addOn }: AddOnItem): void {
  if (addOn.listener !== null) addOnsNative.openNotificationAccess(addOn.packageName, addOn.listener);
}

export function AccessButton({ item, hint }: ItemProps & { hint: string }) {
  const { t } = useT();
  return (
    <View style={{ gap: spacing.md }}>
      <Button label={t('addOns.access.action')} onPress={() => openAccess(item)} testID={`add-on-access-${item.addOn.id}`} />
      <Hint>{hint}</Hint>
    </View>
  );
}

export function OtherCopy({ item }: ItemProps) {
  const { t } = useT();
  const { name } = item.addOn;
  return (
    <View style={{ gap: spacing.md }}>
      <AppText variant="body" soft>
        {t('addOns.other.why', { name })}
      </AppText>
      <AppText variant="body" soft>
        {t('addOns.other.how', { name })}
      </AppText>
      <Button label={t('addOns.other.remove')} variant="outlineDanger" icon="trash" onPress={item.remove} testID={`add-on-remove-${item.addOn.id}`} />
      <Hint>{t('addOns.other.hint')}</Hint>
    </View>
  );
}

interface PointProps {
  lead: { icon: IconName } | { number: number };
  children: ReactNode;
}

export function Point({ lead, children }: PointProps) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
      {'icon' in lead ? (
        <Icon name={lead.icon} size={18} color={colors.textMuted} />
      ) : (
        <View style={{ minWidth: 24, minHeight: 24, paddingHorizontal: 6, borderRadius: radius.pill, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
          <AppText variant="label" soft>
            {lead.number}
          </AppText>
        </View>
      )}
      <AppText variant="body" soft style={{ flex: 1 }}>
        {children}
      </AppText>
    </View>
  );
}
