import type { ReactNode } from 'react';

import { AppHeader } from '@/ui/AppHeader';
import { Screen } from '@/ui/Screen';
import { TopBar } from '@/ui/TopBar';
import type { Tint } from '@/ui/theme';

interface Props {
  title: string;
  tint?: Tint;
  hero?: ReactNode;
  right?: ReactNode;
  back?: boolean;
  withTabBar?: boolean;
  search?: boolean;
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  children: ReactNode;
  testID?: string;
}

export function HealthPage({ title, tint = 'health', hero, right, back = true, withTabBar = false, search = true, footer, refreshing, onRefresh, children, testID }: Props) {
  return (
    <Screen
      tint={tint}
      withTabBar={withTabBar}
      footer={footer}
      refreshing={refreshing}
      onRefresh={onRefresh}
      testID={testID}
      header={
        <>
          {back ? <TopBar title={title} right={right} /> : <AppHeader title={title} right={right} search={search} />}
          {hero}
        </>
      }>
      {children}
    </Screen>
  );
}
