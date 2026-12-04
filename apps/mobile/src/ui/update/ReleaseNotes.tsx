import { View } from 'react-native';

import type { Inline, NotesBlock } from '@/lib/updates/notesBlocks';
import { AppText } from '@/ui/AppText';
import { openInAppBrowser } from '@/ui/manage/inAppBrowser';
import { spacing, useTheme } from '@/ui/theme';

function Pieces({ pieces }: { pieces: Inline[] }) {
  const { colors } = useTheme();
  return pieces.map((piece, index) => {
    const href = piece.href;
    return (
      <AppText
        key={index}
        variant={href === null ? (piece.bold ? 'bodyStrong' : 'body') : 'link'}
        onPress={href === null ? undefined : () => void openInAppBrowser(href, colors)}
        accessibilityRole={href === null ? undefined : 'link'}
      >
        {piece.text}
      </AppText>
    );
  });
}

export function ReleaseNotes({ blocks, testID }: { blocks: NotesBlock[]; testID?: string }) {
  return (
    <View style={{ gap: spacing.sm }} testID={testID}>
      {blocks.map((block, index) => {
        if (block.kind === 'heading') {
          return (
            <AppText key={index} variant="cardTitle" accessibilityRole="header" style={{ marginTop: index === 0 ? 0 : spacing.sm }}>
              <Pieces pieces={block.text} />
            </AppText>
          );
        }
        if (block.kind === 'bullet') {
          return (
            <View key={index} style={{ flexDirection: 'row', gap: spacing.sm }}>
              <AppText variant="body">•</AppText>
              <AppText variant="body" style={{ flex: 1 }}>
                <Pieces pieces={block.text} />
              </AppText>
            </View>
          );
        }
        return (
          <AppText key={index} variant="body">
            <Pieces pieces={block.text} />
          </AppText>
        );
      })}
    </View>
  );
}
