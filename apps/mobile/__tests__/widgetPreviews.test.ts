import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { WIDGET_NAMES } from '@/lib/widgetSnapshot';

const { nightPathOf } = jest.requireActual<{ nightPathOf: (previewImage: string) => string }>('../plugins/withWidgetNightPreviews');

interface WidgetConfig {
  name: string;
  previewImage?: string;
}

const APP_ROOT = join(__dirname, '..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function androidWidgets(): WidgetConfig[] {
  const app = JSON.parse(readFileSync(join(APP_ROOT, 'app.json'), 'utf8')) as { expo: { plugins: unknown[] } };
  const entry = app.expo.plugins.find((plugin): plugin is [string, { widgets: WidgetConfig[] }] => Array.isArray(plugin) && plugin[0] === 'react-native-android-widget');
  if (entry === undefined) throw new Error('react-native-android-widget is not configured');
  return entry[1].widgets;
}

function isPng(relative: string): boolean {
  const path = join(APP_ROOT, relative);
  return existsSync(path) && readFileSync(path).subarray(0, 8).equals(PNG_SIGNATURE);
}

describe('Android widget previews', () => {
  it('configures exactly the widgets the app renders', () => {
    expect(androidWidgets().map((widget) => widget.name).sort()).toEqual([...WIDGET_NAMES].sort());
  });

  it.each(androidWidgets().map((widget) => [widget.name, widget] as const))('%s has a light and a dark preview image', (_name, widget) => {
    expect(widget.previewImage).toBeDefined();
    const previewImage = widget.previewImage ?? '';
    expect(isPng(previewImage)).toBe(true);
    expect(isPng(nightPathOf(previewImage))).toBe(true);
  });

  it('copies the dark preview in after the widget plugin', () => {
    const app = JSON.parse(readFileSync(join(APP_ROOT, 'app.json'), 'utf8')) as { expo: { plugins: unknown[] } };
    const names = app.expo.plugins.map((plugin) => (Array.isArray(plugin) ? plugin[0] : plugin));
    expect(names.indexOf('./plugins/withWidgetNightPreviews')).toBeGreaterThan(names.indexOf('react-native-android-widget'));
  });
});
