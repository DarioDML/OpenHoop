import { requireOptionalNativeModule } from 'expo';

import type { WidgetBridge } from './bridge';
import { iosWidgetPayload } from './iosPayload';

interface HomeWidgetsModule {
  available(): boolean;
  placed(): Promise<number>;
  publish(json: string): Promise<void>;
  clear(): Promise<void>;
}

const native = requireOptionalNativeModule<HomeWidgetsModule>('OpenHoopWidgets');

export function iosWidgetsAvailable(): boolean {
  return native !== null && native.available();
}

export const iosWidgetBridge: WidgetBridge = {
  async placed() {
    return native !== null && native.available() ? native.placed() : 0;
  },
  async publish(file) {
    await native?.publish(JSON.stringify(iosWidgetPayload(file)));
  },
  async clear() {
    await native?.clear();
  },
};
