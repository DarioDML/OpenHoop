import { render } from '@testing-library/react-native';
import type { ComponentType } from 'react';

let mockParams: Record<string, string | string[] | undefined> = {};
const mockRedirect = jest.fn();

jest.mock('expo-router', () => ({
  useLocalSearchParams: () => mockParams,
  Redirect: ({ href }: { href: unknown }) => {
    mockRedirect(href);
    return null;
  },
}));

import CommunityRedirect from '@/app/community';
import FindRedirect from '@/app/find';
import LoadRedirect from '@/app/load/index';
import MoreRedirect from '@/app/more';
import RecoveryRedirect from '@/app/recovery/index';
import DeviceRedirect from '@/app/settings/device';
import ProfileRedirect from '@/app/profile/index';
import EditProfileRedirect from '@/app/profile/edit';
import AchievementsRedirect from '@/app/profile/achievements';
import AppSettingsRedirect from '@/app/settings/app';
import PrivacyRedirect from '@/app/settings/privacy';
import IntegrationsRedirect from '@/app/settings/integrations';
import ConnectProviderRedirect from '@/app/settings/connect-provider';
import AccuracyRedirect from '@/app/settings/accuracy';
import ImportRedirect from '@/app/settings/import';
import AboutRedirect from '@/app/settings/about';
import SupportRedirect from '@/app/settings/support';

beforeEach(() => {
  mockRedirect.mockClear();
  mockParams = {};
});

describe('retired routes', () => {
  const cases: [string, ComponentType, string][] = [
    ['/load', LoadRedirect, '/training'],
    ['/recovery', RecoveryRedirect, '/readiness'],
    ['/more', MoreRedirect, '/you'],
    ['/community', CommunityRedirect, '/you'],
    ['/settings/device', DeviceRedirect, '/band'],
    ['/find', FindRedirect, '/health/metrics'],
    ['/profile', ProfileRedirect, '/you'],
    ['/profile/edit', EditProfileRedirect, '/you/edit'],
    ['/profile/achievements', AchievementsRedirect, '/you/achievements'],
    ['/settings/app', AppSettingsRedirect, '/you'],
    ['/settings/accuracy', AccuracyRedirect, '/you/accuracy'],
    ['/settings/import', ImportRedirect, '/you/data'],
  ];

  it.each(cases)('%s redirects and keeps the day', async (_old, Route, target) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: { day: '2026-11-28' } });
  });

  it.each(cases)('%s redirects without a query', async (_old, Route, target) => {
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: target, params: {} });
  });
});

describe('retired settings routes that open one section of You', () => {
  const cases: [string, ComponentType, string][] = [
    ['/settings/privacy', PrivacyRedirect, 'privacy'],
    ['/settings/integrations', IntegrationsRedirect, 'connections'],
    ['/settings/connect-provider', ConnectProviderRedirect, 'connections'],
    ['/settings/about', AboutRedirect, 'about'],
    ['/settings/support', SupportRedirect, 'about'],
  ];

  it.each(cases)('%s lands on that section and keeps the query', async (_old, Route, section) => {
    mockParams = { day: '2026-11-28' };
    await render(<Route />);
    expect(mockRedirect).toHaveBeenCalledWith({ pathname: '/you', params: { day: '2026-11-28', section } });
  });
});
