import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import type { ReactElement } from 'react';
import { Text } from 'react-native';
import { Stack } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { renderRouter, screen } from 'expo-router/testing-library';

const APP_DIR = join(__dirname, '..', 'src', 'app');

function routeFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return routeFiles(full);
    return name.endsWith('.tsx') ? [relative(APP_DIR, full).replace(/\\/g, '/').replace(/\.tsx$/, '')] : [];
  });
}

function stubTree(): Record<string, () => ReactElement> {
  const tree: Record<string, () => ReactElement> = {};
  for (const file of routeFiles(APP_DIR)) {
    if (file.startsWith('+')) continue;
    if (file === '_layout') tree[file] = () => <Stack screenOptions={{ headerShown: false }} />;
    else if (file === '(tabs)/_layout') tree[file] = () => <Tabs screenOptions={{ headerShown: false }} />;
    else tree[file] = () => <Text testID="route">{file}</Text>;
  }
  return tree;
}

describe('route tree', () => {
  it.each([
    ['/sleep', '(tabs)/sleep'],
    ['/sleep/need', 'sleep/need'],
    ['/sleep/planner', 'sleep/planner'],
    ['/sleep/tonight', 'sleep/tonight'],
    ['/training', '(tabs)/training'],
    ['/load', 'load/index'],
    ['/load/target', 'load/target'],
    ['/load/week', 'load/week'],
    ['/load/trends', 'load/trends'],
    ['/steps', 'steps'],
    ['/training/target', 'training/target'],
    ['/training/steps', 'training/steps'],
    ['/training/calories', 'training/calories'],
    ['/training/recovery', 'training/recovery'],
    ['/readiness', 'readiness/index'],
    ['/recovery', 'recovery/index'],
    ['/recovery/impacts', 'recovery/impacts'],
    ['/recovery/trends', 'recovery/trends'],
    ['/journal', 'journal/index'],
    ['/journal/insights', 'journal/insights'],
    ['/journal/trends', 'journal/trends'],
    ['/journal/log', 'journal/log'],
    ['/journal/customize', 'journal/customize'],
    ['/health', '(tabs)/health'],
    ['/you', 'you/index'],
    ['/you/looking-back', 'you/looking-back/index'],
    ['/you/looking-back/story', 'you/looking-back/story'],
    ['/you/looking-back/image', 'you/looking-back/image'],
    ['/you/add-ons', 'you/add-ons/index'],
    ['/you/add-ons/buzz', 'you/add-ons/[id]'],
    ['/band', 'band/index'],
    ['/more', 'more'],
    ['/community', 'community'],
    ['/find', 'find'],
    ['/brief', 'brief'],
    ['/day/2026-11-20', 'day/[day]'],
    ['/home/morning-brief', 'home/morning-brief'],
    ['/home/evening-review', 'home/evening-review'],
    ['/notifications', 'notifications'],
    ['/home/notifications', 'home/notifications'],
    ['/settings/device', 'settings/device'],
    ['/band/raw', 'band/raw'],
    ['/band/diagnostics', 'band/diagnostics'],
    ['/band/configuration', 'band/configuration'],
    ['/band/battery-pack', 'band/battery-pack'],
    ['/band/clock', 'band/clock'],
    ['/band/rename', 'band/rename'],
    ['/settings/safety-lock', 'settings/safety-lock'],
  ])('%s resolves to %s', async (url, file) => {
    await renderRouter(stubTree(), { initialUrl: url });
    expect(screen).toHaveSegments(file.split('/').filter((part) => part !== 'index'));
  });
});
