import { render, screen } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { translate } from '@/i18n';
import { setThemePreference } from '@/lib/themePreference';
import { TABS, TabBarView } from '@/ui/TabBar';

import { withAppData } from './support/appData';

jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

type Style = ViewStyle & TextStyle;

const MASTER = {
  dark: { surface: '#283036', active: '#FFFFFF', inactive: '#A9B3BA', plus: '#FFFFFF', coachSurface: '#22233A' },
  light: { surface: '#EBEEF1', active: '#0D1114', inactive: '#525D66', plus: '#0D1114', coachSurface: '#E4E4F2' },
} as const;

function styleOf(node: { props: { style?: unknown } }): Style {
  return StyleSheet.flatten(node.props.style as Style) ?? {};
}

function bar() {
  return <TabBarView items={TABS.map((tab, i) => ({ key: tab.name, name: tab.name, label: translate('en', tab.title), focused: i === 0 }))} onSelect={jest.fn()} />;
}

afterEach(() => setThemePreference('system'));

describe.each(['dark', 'light'] as const)('the bottom bar in the %s theme looks as it always did', (mode) => {
  it('keeps its surface, label colours, label type and buttons', async () => {
    setThemePreference(mode);
    await render(withAppData(bar()));
    const expected = MASTER[mode];
    const list = screen.getByTestId('tab-index').parent;
    if (list === null) throw new Error('the tabs sit in no bar');
    expect(list.props.accessibilityRole).toBe('tablist');
    expect(styleOf(list)).toMatchObject({ height: 64, borderRadius: 999, backgroundColor: expected.surface, shadowColor: '#000000', shadowOpacity: 0.45, shadowRadius: 16, elevation: 12 });
    const active = screen.getByText('Today');
    const inactive = screen.getByText('Sleep');
    expect(styleOf(active)).toMatchObject({ color: expected.active, fontSize: 11, lineHeight: 14, fontWeight: '600', fontFamily: 'Inter_500Medium' });
    expect(styleOf(inactive)).toMatchObject({ color: expected.inactive, fontSize: 11, lineHeight: 14, fontWeight: '500' });
    expect(active.props.maxFontSizeMultiplier).toBe(1.3);
    expect(styleOf(screen.getByTestId('tab-action-center'))).toMatchObject({ width: 52, height: 52, backgroundColor: expected.plus });
    expect(styleOf(screen.getByTestId('tab-coach'))).toMatchObject({ width: 64, height: 64, padding: 3 });
    const coachIcon = screen.getByTestId('tab-coach').children.filter((child) => typeof child !== 'string').map((child) => (typeof child === 'string' ? null : styleOf(child).backgroundColor));
    expect(coachIcon).toContain(expected.coachSurface);
  });
});
