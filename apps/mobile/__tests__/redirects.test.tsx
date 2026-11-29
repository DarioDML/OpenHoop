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
