const mockExtra: { value: unknown } = { value: undefined };
jest.mock('expo-constants', () => ({ __esModule: true, default: { get expoConfig() { return { extra: mockExtra.value }; } } }));

import { isReleaseBuild } from '@/lib/updates/buildKind';

describe('isReleaseBuild', () => {
  it('is true only when the build says so with a literal true', () => {
    mockExtra.value = { releaseBuild: true };
    expect(isReleaseBuild()).toBe(true);
    mockExtra.value = { releaseBuild: 'true' };
    expect(isReleaseBuild()).toBe(false);
    mockExtra.value = {};
    expect(isReleaseBuild()).toBe(false);
    mockExtra.value = undefined;
    expect(isReleaseBuild()).toBe(false);
  });
});
