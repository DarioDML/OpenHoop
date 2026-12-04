import { fireEvent, render, screen } from '@testing-library/react-native';

import { withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.2.0' } } }));
jest.mock('@/data/changelog.json', () => ({ '0.2.0': '### New\n\n- Synthetic note' }));

import WhatsNewScreen from '@/app/whats-new';
import { WhatsNewSheet } from '@/ui/update/WhatsNewSheet';

describe('WhatsNewSheet', () => {
  it('shows the bundled notes once and is dismissed on close', async () => {
    const dismissWhatsNew = jest.fn();
    await render(withAppData(<WhatsNewSheet />, 'en', { whatsNew: '0.2.0', dismissWhatsNew }));
    expect(screen.getByText("What's new in 0.2.0")).toBeTruthy();
    expect(screen.getByText('New')).toBeTruthy();
    fireEvent.press(screen.getByTestId('whats-new-done'));
    expect(dismissWhatsNew).toHaveBeenCalled();
  });

  it('shows nothing when there is nothing to tell', async () => {
    await render(withAppData(<WhatsNewSheet />, 'en', { whatsNew: null }));
    expect(screen.queryByText("What's new in 0.2.0")).toBeNull();
  });
});

describe('whats-new screen', () => {
  it('shows the notes of the installed version in Dutch', async () => {
    await render(withAppData(<WhatsNewScreen />, 'nl'));
    expect(screen.getByText('Nieuw in 0.2.0')).toBeTruthy();
  });
});
