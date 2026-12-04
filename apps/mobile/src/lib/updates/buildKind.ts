import Constants from 'expo-constants';

export function isReleaseBuild(): boolean {
  const extra: unknown = Constants.expoConfig?.extra;
  return typeof extra === 'object' && extra !== null && 'releaseBuild' in extra && extra.releaseBuild === true;
}
