import { existsSync, readFileSync } from 'fs';
import { join } from 'path';

import appJson from '../app.json';
import packageJson from '../package.json';
import { REMOVED_COMPONENTS, applyLeanWorkManager } from '../plugins/withLeanWorkManager';
import { RUN_LIMIT_MS } from '@/data/backgroundSync/policy';
import { BACKGROUND_SYNC_TASK, backgroundScheduler } from '@/lib/backgroundSyncNative';

const ROOT = join(__dirname, '..');
const MODULE = join(ROOT, 'modules', 'smart-wake');
const KOTLIN = join(MODULE, 'android', 'src', 'main', 'java', 'app', 'openhoop', 'smartwake');

function text(...parts: string[]): string {
  return readFileSync(join(...parts), 'utf8');
}

jest.mock('expo', () => ({ ...jest.requireActual<object>('expo'), requireOptionalNativeModule: () => null }));

describe('background sync on Android', () => {
  it('asks for no permission of its own', () => {
    const manifest = text(MODULE, 'android', 'src', 'main', 'AndroidManifest.xml');
    const asked = [...manifest.matchAll(/android\.permission\.([A-Z_]+)/g)].map((match) => match[1]);
    expect(asked).toEqual(['SCHEDULE_EXACT_ALARM', 'USE_EXACT_ALARM', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_CONNECTED_DEVICE', 'WAKE_LOCK']);
    expect(appJson.expo.android.permissions.every((permission) => permission.startsWith('android.permission.health.') || permission === 'android.permission.REQUEST_INSTALL_PACKAGES')).toBe(true);
    expect(appJson.expo.android.blockedPermissions).toContain('android.permission.ACCESS_NETWORK_STATE');
  });

  it('adds no package and uses the WorkManager the widgets already bring', () => {
    const names = Object.keys(packageJson.dependencies);
    expect(names).not.toContain('expo-background-task');
    expect(text(ROOT, 'src', 'lib', 'backgroundSyncNative.ts')).not.toContain('expo-task-manager');
    const version = /androidx\.work:work-runtime:([\d.]+)/;
    const ours = version.exec(text(MODULE, 'android', 'build.gradle'))?.[1];
    const widgets = version.exec(text(ROOT, 'node_modules', 'react-native-android-widget', 'android', 'build.gradle'))?.[1];
    expect(ours).toBeDefined();
    expect(ours).toBe(widgets);
  });

  it('never needs the network and waits for a battery that is not low', () => {
    const worker = text(KOTLIN, 'BackgroundSyncWorker.kt');
    expect(worker).not.toContain('NetworkType');
    expect(worker).toContain('setRequiresBatteryNotLow(true)');
    expect(worker).toContain('isPowerSaveMode');
  });

  it('opens a settings page that needs no permission', () => {
    const module = text(KOTLIN, 'SmartWakeModule.kt');
    expect(module).toContain('ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS');
    expect(module).not.toContain('ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS');
  });

  it('runs the task the app registers', () => {
    expect(text(KOTLIN, 'BackgroundSyncWorker.kt')).toContain(`private const val TASK_NAME = "${BACKGROUND_SYNC_TASK}"`);
    const index = text(ROOT, 'index.ts');
    expect(index).toContain('registerHeadlessTask(BACKGROUND_SYNC_TASK');
    expect(index.indexOf('registerHeadlessTask(BACKGROUND_SYNC_TASK')).toBeGreaterThan(index.indexOf("Platform.OS === 'android'"));
  });

  it('gives the transfer less time than the task, and the task less than Android allows', () => {
    const worker = text(KOTLIN, 'BackgroundSyncWorker.kt');
    const value = (name: string): number => Number(new RegExp(`${name} = ([\\d_]+)L`).exec(worker)?.[1]?.replaceAll('_', ''));
    expect(value('TASK_TIMEOUT_MS')).toBeGreaterThan(RUN_LIMIT_MS);
    expect(value('WATCHDOG_MS')).toBeGreaterThan(value('TASK_TIMEOUT_MS'));
    expect(value('WATCHDOG_MS')).toBeLessThan(10 * 60_000);
  });
});

describe('the WorkManager parts the app keeps', () => {
  const G = join(ROOT, 'node_modules', 'react-native-android-widget', 'android', 'build.gradle');

  function manifest(application: Record<string, unknown> = {}): { manifest: { $: Record<string, string>; application: Record<string, unknown>[] } } {
    return { manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, application: [application] } };
  }

  it('removes the untyped foreground service and the diagnostics receiver, and nothing else', () => {
    const lean = applyLeanWorkManager(manifest({ service: [{ $: { 'android:name': 'app.openhoop.smartwake.SmartWakeTaskService' } }] }));
    const application = lean.manifest.application[0] ?? {};
    expect(lean.manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    expect(application.service).toEqual([
      { $: { 'android:name': 'app.openhoop.smartwake.SmartWakeTaskService' } },
      { $: { 'android:name': 'androidx.work.impl.foreground.SystemForegroundService', 'tools:node': 'remove' } },
    ]);
    expect(application.receiver).toEqual([{ $: { 'android:name': 'androidx.work.impl.diagnostics.DiagnosticsReceiver', 'tools:node': 'remove' } }]);
    expect(applyLeanWorkManager(lean)).toEqual(lean);
    expect(Object.values(REMOVED_COMPONENTS).flat()).not.toContain('androidx.work.impl.background.systemalarm.RescheduleReceiver');
    expect(Object.values(REMOVED_COMPONENTS).flat()).not.toContain('androidx.work.impl.background.systemjob.SystemJobService');
  });

  it('is part of the build and keeps blocking the network permission WorkManager asks for', () => {
    expect(appJson.expo.plugins).toContain('./plugins/withLeanWorkManager');
    expect(appJson.expo.android.blockedPermissions).toContain('android.permission.ACCESS_NETWORK_STATE');
    expect(text(G)).toContain('androidx.work:work-runtime:');
  });
});

describe('background sync on iOS', () => {
  it('adds only the safety net to the app bundle, without a package of its own', () => {
    expect(appJson.expo.ios.infoPlist.UIBackgroundModes).toEqual(['bluetooth-central', 'location', 'fetch']);
    expect(appJson.expo.ios.infoPlist.BGTaskSchedulerPermittedIdentifiers).toEqual(['app.openhoop.mobile.sync-refresh']);
    expect(text(MODULE, 'ios', 'SmartWakeModule.swift')).not.toContain('scheduleBackgroundSync');
    expect(existsSync(join(ROOT, 'node_modules', 'expo-background-task'))).toBe(false);
  });

  it('does nothing without the Android module', () => {
    expect(backgroundScheduler.available()).toBe(false);
    backgroundScheduler.schedule(120);
    backgroundScheduler.cancel();
    backgroundScheduler.notBefore(5);
    expect(() => backgroundScheduler.planNext(1_900_000_000, 'AA:00:00:00:00:01')).not.toThrow();
    expect(backgroundScheduler.lastSkip()).toBeNull();
    expect(backgroundScheduler.unrestrictedBattery()).toBeNull();
    expect(backgroundScheduler.openBatterySettings()).toBe(false);
    expect(() => backgroundScheduler.onStop(() => undefined)()).not.toThrow();
  });
});

describe('the controller', () => {
  const source = text(ROOT, 'src', 'data', 'controller.ts');
  const body = (from: string, to: string): string => source.slice(source.indexOf(from), source.indexOf(to, source.indexOf(from)));

  it('lets everything the wearer starts go before a quiet sync', () => {
    for (const from of ['startLive = async', 'readBandConfig = async', 'private async onBand(', 'private async startEcg(', 'private readonly rawStreamSet']) {
      const start = body(from, '});');
      expect(start.indexOf('yieldQuietSync()')).toBeGreaterThan(0);
      const busy = start.indexOf('this.syncRun !== null');
      if (busy > 0) expect(start.indexOf('yieldQuietSync()')).toBeLessThan(busy);
    }
  });

  it('never ends a live session for a quiet sync', () => {
    const run = body('private async runSync(', 'try {');
    expect(run.indexOf('this.bandTaken()')).toBeGreaterThan(0);
    expect(run.indexOf('this.bandTaken()')).toBeLessThan(run.indexOf('stopLiveInternal()'));
  });

  it('releases a link that the background run opened', () => {
    const run = body('backgroundSync = async', 'private refreshBackgroundView');
    expect(run).toContain('this.dropConnection()');
    expect(run).toContain('if (held');
  });
});

describe('background sync on iOS, natively', () => {
  const IOS = join(MODULE, 'ios');

  it('registers the safety net before the app has finished launching, under the name the app asks iOS for', () => {
    expect(text(IOS, 'SyncRefresh.swift')).toContain('"app.openhoop.mobile.sync-refresh"');
    expect(appJson.expo.ios.infoPlist.BGTaskSchedulerPermittedIdentifiers).toContain('app.openhoop.mobile.sync-refresh');
    const delegate = text(IOS, 'SmartWakeAppDelegate.swift');
    expect(delegate.indexOf('SyncRefresh.shared.register()')).toBeGreaterThan(-1);
    expect(delegate.indexOf('SyncRefresh.shared.register()')).toBeLessThan(delegate.indexOf('resumeAfterLaunch()'));
  });

  it('never re-arms the timer for a reason that is running, and waits for the band rather than a timer to sync', () => {
    const swift = text(IOS, 'WakeConnection.swift');
    expect(swift).toMatch(/private var timerAt: Date\? \{\s*running \? nil : at\s*\}/);
    expect(swift).toContain('guard let next = timerAt else { return }');
  });

  it('pushes a sync time that passed while the app was open past the moment the app leaves', () => {
    const swift = text(IOS, 'WakeConnection.swift');
    expect(swift.indexOf('self?.postponeOverdueSync()')).toBeGreaterThan(-1);
    expect(swift.indexOf('self?.postponeOverdueSync()')).toBeLessThan(swift.indexOf('self?.rearm()'));
  });

  it('ends a frozen smart wake as well as a frozen sync when iOS takes the time back', () => {
    const swift = text(IOS, 'WakeConnection.swift');
    const handler = swift.slice(swift.indexOf('beginBackgroundTask(withName:'), swift.indexOf('private func releaseBackgroundIfIdle'));
    expect(handler).toContain('self?.wakeExpired()');
    expect(handler).toContain('self?.syncExpired()');
  });

  it('lets go of the band after an iPhone background run, also when the app held it before', () => {
    const controller = text(ROOT, 'src', 'data', 'controller.ts');
    const run = controller.slice(controller.indexOf('  backgroundSync = async'), controller.indexOf('  private refreshBackgroundView'));
    expect(run).toMatch(/if \(isIos\(\)\) \{\s*await this\.releaseIdleLink\(\);\s*return;\s*\}/);
    expect(run.indexOf('isIos()')).toBeLessThan(run.indexOf('if (held'));
  });

  it('offers the app what it calls', () => {
    const module = text(IOS, 'SmartWakeModule.swift');
    for (const name of ['onSyncWake', 'onSyncStop', 'scheduleSync', 'cancelSync', 'finishSync']) expect(module).toContain(`"${name}"`);
  });
});
