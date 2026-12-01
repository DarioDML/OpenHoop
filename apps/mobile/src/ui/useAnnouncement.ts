import { useEffect, type ReactNode } from 'react';
import { AccessibilityInfo } from 'react-native';

import { isIos } from '@/lib/platform';

export function plainText(children: ReactNode): string {
  if (typeof children === 'string' || typeof children === 'number') return String(children);
  if (Array.isArray(children)) return children.map((child: ReactNode) => plainText(child)).join('');
  return '';
}

/** iOS has no live regions, so VoiceOver only hears a change that is announced. */
export function useAnnouncement(text: string | null): void {
  useEffect(() => {
    if (isIos() && text !== null && text.trim() !== '') AccessibilityInfo.announceForAccessibility(text);
  }, [text]);
}
