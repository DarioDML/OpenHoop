import type { ReactElement } from 'react';
import { Pressable, View } from 'react-native';

import type { ParityLevel } from '@/data/types';
import { useT } from '@/i18n/useT';

import { AppText } from './AppText';
import { madeTarget, useExplain, type ExplainTarget } from './explain/ExplainProvider';
import { Icon } from './Icon';
import { levelWord } from './levelWord';
import { radius, spacing, useTheme } from './theme';

interface Props {
  level: ParityLevel;
  text: string;
  target?: ExplainTarget;
  title?: string;
  testID?: string;
}

interface BodyProps {
  heading: string;
  text: string;
  open: boolean;
  testID?: string;
}

function NoteBody({ heading, text, open, testID }: BodyProps): ReactElement {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 68, paddingVertical: 10 }}>
      <View style={{ width: 40, height: 40, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="info" size={20} color={colors.textSoft} />
      </View>
      <View style={{ flex: 1, gap: 3, minWidth: 0 }}>
        <AppText variant="name" testID={testID === undefined ? undefined : `${testID}-title`}>
          {heading}
        </AppText>
        <AppText variant="label" soft testID={testID === undefined ? undefined : `${testID}-text`}>
          {text}
        </AppText>
      </View>
      {open ? <Icon name="chevronRight" size={18} color={colors.textSoft} /> : null}
    </View>
  );
}

function OpenNote({ target, heading, text, testID }: { target: ExplainTarget; heading: string; text: string; testID?: string }): ReactElement {
  const { colors } = useTheme();
  const explain = useExplain();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${heading}. ${text}`}
      onPress={() => explain.detail(madeTarget(target))}
      testID={testID}
      style={({ pressed }) => ({ backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: 4, opacity: pressed ? 0.8 : 1 })}>
      <NoteBody heading={heading} text={text} open testID={testID} />
    </Pressable>
  );
}

/** How a page's numbers are made: the level as a word, never a letter, and the number sheet one tap away when the note has a target. */
export function LevelNote({ level, text, target, title, testID }: Props): ReactElement {
  const { t } = useT();
  const { colors } = useTheme();
  if (target !== undefined) return <OpenNote target={target} heading={title ?? t('made.row.many')} text={text} testID={testID} />;
  const heading = levelWord(t, level);
  return (
    <View
      accessible
      accessibilityLabel={`${heading}. ${text}`}
      testID={testID}
      style={{ backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: spacing.lg, paddingVertical: 4 }}>
      <NoteBody heading={heading} text={text} open={false} testID={testID} />
    </View>
  );
}

/** A level in words with the note that explains it, for a note inside a card. The letter stays on the number sheet and the accuracy page. */
export function LevelLine({ level, text, testID }: { level: ParityLevel; text: string; testID?: string }): ReactElement {
  const { t } = useT();
  const word = levelWord(t, level);
  return (
    <AppText variant="caption" muted accessibilityLabel={`${word}. ${text}`} testID={testID}>
      <AppText variant="caption" soft style={{ fontWeight: '600' }}>{`${word}. `}</AppText>
      {text}
    </AppText>
  );
}
