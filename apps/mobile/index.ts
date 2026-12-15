import 'expo-router/entry';
import { AppRegistry, Platform } from 'react-native';
import { registerWidgetTaskHandler } from 'react-native-android-widget';

import { appController } from './src/data/controller';
import type { BackgroundTrigger } from './src/data/backgroundSync/log';
import { BACKGROUND_SYNC_TASK, onIosSyncWake } from './src/lib/backgroundSyncNative';
import { SMART_WAKE_TASK, onIosWake } from './src/lib/smartWakeNative';
import { stopOrphanedRouteUpdates } from './src/ui/activity/routeLocationTask';
import { widgetTaskHandler } from './src/widgets/taskHandler';

async function smartWakeTask(): Promise<void> {
  try {
    const controller = appController();
    await controller.start();
    await controller.smartWakeCheck();
  } catch {
    return;
  }
}

async function backgroundSyncTask(trigger: BackgroundTrigger = 'background'): Promise<void> {
  try {
    const controller = appController();
    await controller.start();
    await controller.backgroundSync(trigger);
  } catch {
    return;
  }
}

if (Platform.OS === 'android') {
  registerWidgetTaskHandler(widgetTaskHandler);
  AppRegistry.registerHeadlessTask(SMART_WAKE_TASK, () => smartWakeTask);
  AppRegistry.registerHeadlessTask(BACKGROUND_SYNC_TASK, () => () => backgroundSyncTask());
} else {
  onIosWake(smartWakeTask);
  onIosSyncWake(backgroundSyncTask);
}

void stopOrphanedRouteUpdates();
