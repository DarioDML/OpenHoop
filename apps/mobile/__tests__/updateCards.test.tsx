import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { UpdateState } from '@/data/updateCheck';
import { defaultUserData } from '@/data/userData';

import { withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Link: ({ children }: { children: React.ReactNode }) => children,
}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '0.2.0' } } }));

import { UpdateBanner } from '@/ui/update/UpdateBanner';
import { UpdateOfferCard } from '@/ui/update/UpdateOfferCard';

const USER = { ...defaultUserData(), onboardingDone: true };
const FOUND: UpdateState = {
  lastCheckAt: 1,
  announced: ['0.3.0'],
  available: { version: '0.3.0', tag: 'v0.3.0', pageUrl: 'https://github.com/DarioDML/OpenHoop/releases/tag/v0.3.0', publishedAt: '', notes: '', assets: [] },
};

describe('UpdateOfferCard', () => {
  it('turns on Updates, asks for notifications and checks at once on Yes', async () => {
    const updateUserData = jest.fn(async () => true);
    const setNotificationsEnabled = jest.fn(async () => 'granted' as const);
    const checkForUpdate = jest.fn(async () => undefined);
    await render(withAppData(<UpdateOfferCard />, 'en', { userData: USER, updateUserData, setNotificationsEnabled, checkForUpdate }));
    expect(screen.getByText('Tell me when a new version is out?')).toBeTruthy();
    fireEvent.press(screen.getByTestId('update-offer-yes'));
    await waitFor(() => expect(checkForUpdate).toHaveBeenCalled());
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ updateOffer: 'yes', network: expect.objectContaining({ enabled: true }) }));
    expect(setNotificationsEnabled).toHaveBeenCalledWith(true);
  });

  it('does not ask for notifications again when they are already on', async () => {
    const setNotificationsEnabled = jest.fn(async () => 'granted' as const);
    const user = { ...USER, notifications: { ...USER.notifications, enabled: true } };
    await render(withAppData(<UpdateOfferCard />, 'en', { userData: user, setNotificationsEnabled }));
    fireEvent.press(screen.getByTestId('update-offer-yes'));
    await waitFor(() => expect(setNotificationsEnabled).not.toHaveBeenCalled());
  });

  it('stores No thanks without touching the network', async () => {
    const updateUserData = jest.fn(async () => true);
    await render(withAppData(<UpdateOfferCard />, 'nl', { userData: USER, updateUserData }));
    expect(screen.getByText('Laten weten als er een nieuwe versie is?')).toBeTruthy();
    fireEvent.press(screen.getByTestId('update-offer-no'));
    expect(updateUserData).toHaveBeenCalledWith({ updateOffer: 'no' });
  });

  it('stays away before onboarding and after an answer', async () => {
    await render(withAppData(<UpdateOfferCard />, 'en', { userData: { ...USER, onboardingDone: false } }));
    expect(screen.queryByTestId('update-offer')).toBeNull();
    await render(withAppData(<UpdateOfferCard />, 'en', { userData: { ...USER, updateOffer: 'no' } }));
    expect(screen.queryByTestId('update-offer')).toBeNull();
  });
});

describe('UpdateBanner', () => {
  const ON = { ...USER, network: { enabled: true, features: { coach: false, maps: false, labs: false, strava: false, updates: true } } };

  it('shows a newer version and opens the update screen', async () => {
    await render(withAppData(<UpdateBanner />, 'en', { update: FOUND, userData: ON }));
    expect(screen.getByText('OpenHoop 0.3.0 is available')).toBeTruthy();
    fireEvent.press(screen.getByTestId('update-banner'));
    expect(jest.mocked(router.push)).toHaveBeenCalledWith('/update');
  });

  it('stays hidden once Updates is switched off, so a stale version does not linger', async () => {
    await render(withAppData(<UpdateBanner />, 'en', { update: FOUND, userData: USER }));
    expect(screen.queryByTestId('update-banner')).toBeNull();
  });

  it('stays hidden without a newer version', async () => {
    await render(withAppData(<UpdateBanner />, 'en', { update: { lastCheckAt: 1, available: null, announced: [] } }));
    expect(screen.queryByTestId('update-banner')).toBeNull();
    const caughtUp: UpdateState = { ...FOUND, available: FOUND.available === null ? null : { ...FOUND.available, version: '0.2.0' } };
    await render(withAppData(<UpdateBanner />, 'en', { update: caughtUp }));
    expect(screen.queryByTestId('update-banner')).toBeNull();
  });
});
