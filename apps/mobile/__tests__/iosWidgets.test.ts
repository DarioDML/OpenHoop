import fs from 'node:fs';
import path from 'node:path';

import appJson from '../app.json';
import { addWidgetTarget, infoPlist } from '../plugins/withIosWidgets';
import type { WidgetFile } from '@/lib/widgetSnapshot';
import { iosWidgetPayload, timelineTimes } from '@/widgets/iosPayload';

jest.mock('expo-localization', () => ({ getLocales: () => [{ languageCode: 'en' }] }));

const NOW = new Date(2026, 10, 30, 22, 15, 0);
const nowS = Math.floor(NOW.getTime() / 1000);
const metric = (value: number) => ({ value, reason: null });
const file: WidgetFile = {
  v: 1,
  kind: 'values',
  language: 'en',
  day: '2026-11-30',
  syncedAt: nowS - 600,
  readiness: metric(72),
  calibrating: false,
  nightsLeft: null,
  sleep: metric(81),
  load: metric(9.5),
  restingHr: metric(52),
  hrv: metric(64),
  loadTarget: { low: 8, high: 12 },
  battery: { percent: 60, charging: false, packPercent: 80 },
  stress: { latestScore: 1.2, level: 'medium', highMinutes: 10 },
  steps: { total: 8000, briskMinutes: 30 },
  hidden: [],
};

describe('iosWidgetPayload', () => {
  it('has a moment for now, each coming hour and each midnight', () => {
    const times = timelineTimes(NOW);
    expect(times[0]).toBe(nowS);
    expect(times).toContain(nowS + 3600);
    expect(times).toContain(Math.floor(new Date(2026, 11, 1).getTime() / 1000));
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('ages by itself: the numbers of today become numbers from a past day and then stale', () => {
    const { entries } = iosWidgetPayload(file, NOW);
    const first = entries[0];
    const last = entries[entries.length - 1];
    if (first === undefined || last === undefined || !('values' in first) || !('values' in last)) throw new Error('expected values');
    expect(first.values.stale).toBe(false);
    expect(first.values.scores.map((line) => line.key)).toEqual(['readiness', 'sleep', 'load']);
    expect([first.values.battery.value, first.values.stress.value, first.values.steps.value]).toEqual(['60%', '1.2', '8000']);
    expect(last.values.stale).toBe(true);
    expect(last.values.age).toMatch(/^From /);
  });

  it('stores no number when values are off', () => {
    const payload = iosWidgetPayload({ v: 1, kind: 'off', language: 'nl' }, NOW);
    expect(payload.entries).toHaveLength(1);
    expect(JSON.stringify(payload.entries)).not.toMatch(/"value"/);
  });

  it('can be written out for the check that draws the widgets on a Mac', () => {
    const target = process.env.WIDGET_PAYLOAD_OUT;
    const text = JSON.stringify(iosWidgetPayload(file, NOW));
    if (target !== undefined && target !== '') fs.writeFileSync(target, text);
    expect(JSON.parse(text)).toMatchObject({ v: 1 });
  });

  it('sends only plain hex colours, which is all the widget parses', () => {
    const { light, dark } = iosWidgetPayload(null, NOW);
    for (const color of [...Object.values(light), ...Object.values(dark)]) expect(color).toMatch(/^#[0-9A-Fa-f]{6}$/);
  });
});

describe('the widget extension', () => {
  const sources = path.join(__dirname, '../ios-widgets');
  const swift = fs.readdirSync(sources).map((name) => fs.readFileSync(path.join(sources, name), 'utf8')).join('\n');

  it('offers the same eight home-screen widgets as Android', () => {
    const plugin = (appJson.expo.plugins as (string | [string, { widgets?: { name: string }[] }])[]).find((entry) => Array.isArray(entry) && entry[0] === 'react-native-android-widget');
    const names = Array.isArray(plugin) ? (plugin[1].widgets ?? []).map((widget) => widget.name) : [];
    expect(names).toHaveLength(8);
    for (const name of names) expect(swift).toContain(`kind: "${name}"`);
  });

  it('is added to the Xcode project once, inside the app bundle id', () => {
    const calls: string[] = [];
    const configurations = { A: { buildSettings: {} as Record<string, string> } };
    let added = false;
    const project = {
      hash: { project: { objects: {} } },
      pbxTargetByName: () => (added ? {} : undefined),
      addTarget: (...args: string[]) => {
        added = true;
        calls.push(args.join(' '));
        return { uuid: 'T', pbxNativeTarget: { buildConfigurationList: 'L' } };
      },
      addBuildPhase: jest.fn(),
      addPbxGroup: () => ({ uuid: 'G' }),
      addToPbxGroup: jest.fn(),
      getFirstProject: () => ({ firstProject: { mainGroup: 'M' } }),
      pbxXCBuildConfigurationSection: () => configurations,
      pbxXCConfigurationList: () => ({ L: { buildConfigurations: [{ value: 'A' }] } }),
    };
    const options = { bundleIdentifier: 'app.openhoop.mobile', version: '0.1.0', buildNumber: '1000', sources: ['A.swift'] };
    addWidgetTarget(project, options);
    addWidgetTarget(project, options);
    expect(calls).toEqual(['OpenHoopWidgets app_extension OpenHoopWidgets app.openhoop.mobile.widgets']);
    expect(configurations.A.buildSettings.APPLICATION_EXTENSION_API_ONLY).toBe('YES');
  });

  it('carries the version of the app, which iOS requires of an extension', () => {
    const plist = infoPlist({ version: '1.2.3', ios: { buildNumber: '1002003' } });
    expect(plist.CFBundleShortVersionString).toBe('1.2.3');
    expect(plist.CFBundleVersion).toBe('1002003');
  });
});
