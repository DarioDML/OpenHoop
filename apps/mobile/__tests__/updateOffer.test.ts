import { defaultUserData, parseUserData, type UserData } from '@/data/userData';
import { acceptOffer, showOffer } from '@/lib/updates/offer';

function data(overrides: Partial<UserData> = {}): UserData {
  return { ...defaultUserData(), onboardingDone: true, ...overrides };
}

describe('acceptOffer', () => {
  it('turns on the network switch and Updates only, when the network was off', () => {
    const before = data({ network: { enabled: false, features: { coach: false, maps: true, labs: false, strava: false, updates: false } } });
    expect(acceptOffer(before).network).toEqual({ enabled: true, features: { coach: false, maps: false, labs: false, strava: false, updates: true } });
  });

  it('keeps the other features as they were when the network was already on', () => {
    const before = data({ network: { enabled: true, features: { coach: false, maps: true, labs: false, strava: false, updates: false } } });
    expect(acceptOffer(before).network.features).toEqual({ coach: false, maps: true, labs: false, strava: false, updates: true });
  });

  it('switches the other kinds off when notifications were off, so only update news arrives', () => {
    const before = data();
    expect(before.notifications.enabled).toBe(false);
    const after = acceptOffer(before).notifications;
    expect(after).toMatchObject({ morningDigest: false, syncProblems: false, goals: false, coachCheckins: false, appUpdates: true });
    expect(after.enabled).toBe(false);
  });

  it('leaves the other kinds alone when notifications were on', () => {
    const before = data({ notifications: { ...defaultUserData().notifications, enabled: true, appUpdates: false } });
    expect(acceptOffer(before).notifications).toEqual({ ...before.notifications, appUpdates: true });
  });

  it('records the answer', () => {
    expect(acceptOffer(data()).updateOffer).toBe('yes');
  });
});

describe('showOffer', () => {
  it('asks once, after onboarding, while Updates is off', () => {
    expect(showOffer(data())).toBe(true);
    expect(showOffer(data({ onboardingDone: false }))).toBe(false);
    expect(showOffer(data({ updateOffer: 'no' }))).toBe(false);
    expect(showOffer(data({ updateOffer: 'yes' }))).toBe(false);
    expect(showOffer(data({ network: { enabled: true, features: { coach: false, maps: false, labs: false, strava: false, updates: true } } }))).toBe(false);
  });

  it('stores the answer and reads anything else as not asked', () => {
    expect(defaultUserData().updateOffer).toBe('unasked');
    expect(parseUserData(JSON.stringify({ updateOffer: 'no' })).updateOffer).toBe('no');
    expect(parseUserData(JSON.stringify({ updateOffer: 'maybe' })).updateOffer).toBe('unasked');
  });
});
