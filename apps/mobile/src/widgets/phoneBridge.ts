import { isIos } from '@/lib/platform';

import { androidWidgetBridge, type WidgetBridge } from './bridge';
import { iosWidgetBridge } from './iosBridge';

export const phoneWidgetBridge: WidgetBridge = isIos() ? iosWidgetBridge : androidWidgetBridge;
