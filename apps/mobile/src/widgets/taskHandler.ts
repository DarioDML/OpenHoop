import type { WidgetTaskHandlerProps } from 'react-native-android-widget';
import { isOneOf } from '@openhoop/protocol/guards';

import { deleteWidgetFile, readWidgetFile } from '@/data/widgetStorage';
import { nativeHiddenMetrics } from '@/data/stealth';
import { stealthNative } from '@/lib/stealthNative';
import { WIDGET_NAMES, withStealthMask, type WidgetName } from '@/lib/widgetSnapshot';

import { placedWidgetIds } from './bridge';
import { currentView } from './currentView';
import { renderWidget } from './OpenHoopWidget';

function isWidgetName(name: string): name is WidgetName {
  return isOneOf(WIDGET_NAMES, name);
}

export async function widgetTaskHandler({ widgetInfo, widgetAction, renderWidget: draw }: WidgetTaskHandlerProps): Promise<void> {
  if (widgetAction === 'WIDGET_DELETED') {
    const remaining = (await placedWidgetIds()).filter((id) => id !== widgetInfo.widgetId);
    if (remaining.length === 0) deleteWidgetFile();
    return;
  }
  if (!isWidgetName(widgetInfo.widgetName)) return;
  draw(renderWidget(widgetInfo.widgetName, currentView(withStealthMask(readWidgetFile(), nativeHiddenMetrics(stealthNative.read())))));
}
