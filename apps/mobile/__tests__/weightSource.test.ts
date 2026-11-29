import { insertBodyMeasurement, listBodyMeasurements, openStore, type BodyMeasurement, type SqlDriver, type Store } from '@openhoop/core';
import { openNodeDriver } from '@openhoop/core/node';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createElement } from 'react';

import { currentWeightKg } from '@/data/bodyComposition';
import { bodyProfileFor, missingProfileFields } from '@/data/energyDerived';
import { createFixtureSettings } from '@/data/fixtureSource';
import { CATALOGUE } from '@/data/healthDerived';
import { defaultUserData, serializeUserData, USER_DATA_KEY } from '@/data/userData';
import { seedBodyLogFromProfile, WEIGHT_SEEDED_KEY } from '@/data/weightSeed';
import { todayIsoDate } from '@/lib/dates';

import { FIXTURE_NOW, withAppData } from './support/appData';

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
  useLocalSearchParams: () => ({}),
  Stack: { Screen: () => null },
  Link: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('@noble/hashes/sha2.js', () => ({
  sha256: (data: Uint8Array): Uint8Array => new Uint8Array(jest.requireActual<typeof import('node:crypto')>('node:crypto').createHash('sha256').update(data).digest()),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

import BodyCompositionScreen from '@/app/health/body-composition';
import MetricsScreen from '@/app/health/metrics';
import BodyScreen from '@/app/onboarding/body';
import EditProfileScreen from '@/app/profile/edit';
import ProfileScreen from '@/app/profile/index';

function entry(id: number, day: string, weightKg: number, source: BodyMeasurement['source'] = 'manual', bodyFatPct: number | null = null): BodyMeasurement {
  return { id, day, weightKg, bodyFatPct, createdAt: id, source, origin: null };
}

describe('currentWeightKg', () => {
  it('prefers the newest body-log entry over the profile value', () => {
    expect(currentWeightKg([entry(2, '2026-11-20', 78), entry(1, '2026-11-25', 77.4), entry(3, '2026-11-10', 80)], 82)).toBe(77.4);
  });

  it('takes the later entry on the same day', () => {
    expect(currentWeightKg([entry(5, '2026-11-25', 76), entry(4, '2026-11-25', 79)], null)).toBe(76);
  });

  it('falls back to the profile value only while the log is empty', () => {
    expect(currentWeightKg([], 82)).toBe(82);
    expect(currentWeightKg([], null)).toBeNull();
  });
});

describe('seedBodyLogFromProfile', () => {
  let driver: SqlDriver;
  let store: Store;

  beforeEach(async () => {
    driver = openNodeDriver(':memory:');
    store = await openStore(driver);
  });

  afterEach(async () => {
    await driver.close();
  });

  const withProfileWeight = (weightKg: number | null): Promise<void> => store.setSetting(USER_DATA_KEY, serializeUserData({ ...defaultUserData(), weightKg }));

  it('adds exactly one manual entry dated today when the log is empty', async () => {
    await withProfileWeight(81.3);
    expect(await seedBodyLogFromProfile({ store, driver })).toBe(true);
    const list = await listBodyMeasurements(driver);
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(expect.objectContaining({ day: todayIsoDate(), weightKg: 81.3, bodyFatPct: null, source: 'manual' }));
    expect(await store.getSetting(WEIGHT_SEEDED_KEY)).toBe('1');
  });

  it('adds nothing when the log already has entries and deletes nothing', async () => {
    await withProfileWeight(81.3);
    await insertBodyMeasurement(driver, { day: '2026-11-01', weightKg: 79, bodyFatPct: 18 }, 1);
    expect(await seedBodyLogFromProfile({ store, driver })).toBe(false);
    const list = await listBodyMeasurements(driver);
    expect(list).toHaveLength(1);
    expect(list[0]).toEqual(expect.objectContaining({ day: '2026-11-01', weightKg: 79, bodyFatPct: 18 }));
  });

  it('adds nothing without a profile weight', async () => {
    await withProfileWeight(null);
    expect(await seedBodyLogFromProfile({ store, driver })).toBe(false);
    expect(await listBodyMeasurements(driver)).toEqual([]);
  });

  it('never runs a second time', async () => {
    await withProfileWeight(81.3);
    expect(await seedBodyLogFromProfile({ store, driver })).toBe(true);
    await driver.run('DELETE FROM body_measurements', []);
    expect(await seedBodyLogFromProfile({ store, driver })).toBe(false);
    expect(await listBodyMeasurements(driver)).toEqual([]);
  });
});

describe('saving weight writes the body log', () => {
  it('Edit profile adds a body-log entry dated today when the weight changes', async () => {
    const updateUserData = jest.fn(async () => true);
    const saveBodyMeasurement = jest.fn(async () => true);
    await render(
      withAppData(createElement(EditProfileScreen), 'en', {
        updateUserData,
        saveBodyMeasurement,
        userData: { ...defaultUserData(), weightKg: 82 },
        bodyMeasurements: [entry(1, '2026-11-20', 78)],
      }),
    );
    expect(screen.getByTestId('profile-weight-input').props.value).toBe('78');
    await fireEvent.changeText(screen.getByTestId('profile-weight-input'), '77.5');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(saveBodyMeasurement).toHaveBeenCalledWith(null, { day: todayIsoDate(), weightKg: 77.5, bodyFatPct: null }));
    expect(updateUserData).toHaveBeenCalledWith(expect.objectContaining({ weightKg: 77.5 }));
  });

  it('Edit profile updates today’s manual entry instead of adding a second one', async () => {
    const saveBodyMeasurement = jest.fn(async () => true);
    await render(
      withAppData(createElement(EditProfileScreen), 'en', {
        saveBodyMeasurement,
        bodyMeasurements: [entry(4, todayIsoDate(), 78, 'manual', 21)],
      }),
    );
    await fireEvent.changeText(screen.getByTestId('profile-weight-input'), '77');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(saveBodyMeasurement).toHaveBeenCalledWith(4, { day: todayIsoDate(), weightKg: 77, bodyFatPct: 21 }));
  });

  it('Edit profile leaves the log alone when the weight is unchanged', async () => {
    const updateUserData = jest.fn(async () => true);
    const saveBodyMeasurement = jest.fn(async () => true);
    await render(withAppData(createElement(EditProfileScreen), 'en', { updateUserData, saveBodyMeasurement, bodyMeasurements: [entry(1, '2026-11-20', 78)] }));
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => expect(updateUserData).toHaveBeenCalled());
    expect(saveBodyMeasurement).not.toHaveBeenCalled();
  });

  it('onboarding adds a body-log entry dated today', async () => {
    const saveBodyMeasurement = jest.fn(async () => true);
    const settings = { ...createFixtureSettings('en', FIXTURE_NOW), units: 'metric' as const };
    await render(withAppData(createElement(BodyScreen), 'en', { saveBodyMeasurement, settings, userData: { ...defaultUserData(), onboardingDone: false } }));
    await fireEvent.changeText(screen.getByTestId('weight-input'), '80');
    await fireEvent.press(screen.getByTestId('onboarding-primary'));
    await waitFor(() => expect(saveBodyMeasurement).toHaveBeenCalledWith(null, { day: todayIsoDate(), weightKg: 80, bodyFatPct: null }));
  });
});

describe('one weight everywhere', () => {
  const userData = { ...defaultUserData(), onboardingDone: true, heightCm: 180, weightKg: 82, sex: 'male' as const };
  const bodyMeasurements = [entry(1, '2026-11-10', 80), entry(2, '2026-11-20', 78)];
  const profile = { birthYear: 1990, maxHeartRate: null };

  const imperial = { ...createFixtureSettings('en', FIXTURE_NOW), units: 'imperial' as const };

  it('feeds the Calories inputs the newest body-log weight', () => {
    const weightKg = currentWeightKg(bodyMeasurements, userData.weightKg);
    expect(weightKg).toBe(78);
    expect(bodyProfileFor(userData, weightKg, profile, 2026)?.weightKg).toBe(78);
    expect(missingProfileFields(userData, weightKg, profile)).not.toContain('weight');
    expect(missingProfileFields(userData, null, profile)).toContain('weight');
  });

  it('shows that weight on the Profile row with the entry date as caption', async () => {
    await render(withAppData(createElement(ProfileScreen), 'en', { userData, bodyMeasurements, profile }));
    expect(screen.getByTestId('profile-row-weight-value')).toHaveTextContent('78.0 kg');
    expect(screen.getByTestId('profile-row-weight-text')).toHaveTextContent(/Last entry 11\/20$/);
  });

  it('shows the profile value without a caption while the log is empty', async () => {
    await render(withAppData(createElement(ProfileScreen), 'nl', { userData, bodyMeasurements: [], profile }));
    expect(screen.getByTestId('profile-row-weight-value')).toHaveTextContent('82,0 kg');
    expect(screen.getByTestId('profile-row-weight-text')).not.toHaveTextContent(/Laatste meting/);
  });

  it('shows the same weight on the Body screen', async () => {
    await render(withAppData(createElement(BodyCompositionScreen), 'en', { userData, bodyMeasurements, profile }));
    expect(screen.getByTestId('body-latest')).toHaveTextContent(/78\.0/);
  });

  it('shows the same weight in the metric list', async () => {
    await render(withAppData(createElement(MetricsScreen), 'en', { userData, bodyMeasurements, profile }));
    expect(screen.getByTestId('metric-weight')).toHaveTextContent(/78\.0 kg/);
  });

  it('follows the units setting on the Profile row', async () => {
    await render(withAppData(createElement(ProfileScreen), 'en', { userData, bodyMeasurements, profile, settings: imperial }));
    expect(screen.getByTestId('profile-row-weight-value')).toHaveTextContent('172.0 lb');
  });

  it('follows the units setting in the metric list', async () => {
    await render(withAppData(createElement(MetricsScreen), 'en', { userData, bodyMeasurements, profile, settings: imperial }));
    expect(screen.getByTestId('metric-weight')).toHaveTextContent(/172\.0 lb/);
  });

  it('reads the metric list weight row from the given weight', () => {
    const item = CATALOGUE.find((candidate) => candidate.id === 'weight');
    expect(item?.read([], 78, profile)).toEqual({ kind: 'weight', kg: 78 });
  });
});
