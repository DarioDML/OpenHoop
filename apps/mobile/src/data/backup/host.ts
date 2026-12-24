import { storageStats, summarizeDatabase } from '@openhoop/core';

import { todayIsoDate } from '@/lib/dates';
import { restartApp } from '@/lib/restartApp';

import { closeAppStore, databaseFolder, databaseKeyForAttach, giveUpRestore, keepingStaging, keptDirectory, keptShelf, openStagingDatabase, reopenAppStore, storeStagingKey, type AppStore } from '../appStore';
import { openMemoryDriver } from '../expoSqliteDriver';
import { installId } from '../installId';
import { SETTING_KEYS } from '../settingsCodec';
import { PAIR_AGAIN_KEY } from './bandIdentity';
import { copyKept, phoneBackupFiles } from './files';
import { keptOn, removeKept } from './keptDatabases';
import type { BackupHost } from './flow';
import { LAST_COPY_KEY, REMINDER_KEY, RESTORED_KEY, serializeCopySummary } from './settings';
import type { BackupView } from './state';

export interface BackupLinks {
  app(): AppStore | null;
  exclusive<T>(task: () => Promise<T>): Promise<T>;
  settle(): Promise<void>;
  quiesce(): Promise<void>;
  closed(): void;
  reopened(app: AppStore): void;
  publish(change: Partial<BackupView>): void;
}

export function phoneBackupHost(links: BackupLinks): BackupHost {
  const saveSetting = async (key: string, value: string): Promise<void> => {
    await links.app()?.store.setSetting(key, value);
  };
  return {
    driver: () => links.app()?.driver ?? null,
    exclusive: (task) => links.exclusive(() => keepingStaging(task)),
    settle: links.settle,
    files: phoneBackupFiles,
    restore: {
      get folder() {
        return databaseFolder();
      },
      openScratch: openMemoryDriver,
      openStaging: openStagingDatabase,
      storeKey: storeStagingKey,
      quiesce: links.quiesce,
      closeCurrent: async () => {
        const app = links.app();
        links.closed();
        closeAppStore();
        await app?.driver.close();
      },
      reopenCurrent: async () => {
        links.reopened(await reopenAppStore());
      },
      restart: restartApp,
    },
    databaseBytes: async () => {
      const app = links.app();
      return app === null ? 0 : ((await storageStats(app.driver)).databaseBytes ?? 0);
    },
    currentBleId: async () => {
      const app = links.app();
      if (app === null || (await app.store.getSetting(PAIR_AGAIN_KEY)) === '1') return null;
      return app.store.getSetting(SETTING_KEYS.bandBleId);
    },
    installId,
    deviceKey: databaseKeyForAttach,
    kept: {
      list: () => keptOn(keptShelf()),
      shelfNames: () => keptShelf().names(),
      remove: (name) => removeKept(keptShelf(), name),
      copy: (name) => copyKept(keptDirectory(), name),
      publish: (kept) => links.publish({ kept }),
    },
    summary: async () => {
      const app = links.app();
      return app === null ? null : summarizeDatabase(app.driver);
    },
    noteBackup: async (copy) => {
      await saveSetting(LAST_COPY_KEY, serializeCopySummary(copy));
      links.publish({ lastCopy: copy });
    },
    setReminder: async (on) => {
      if (links.app() === null) return false;
      await saveSetting(REMINDER_KEY, on ? '1' : '0');
      links.publish({ reminder: on });
      return true;
    },
    clearRestored: async () => {
      links.publish({ restored: null });
      await saveSetting(RESTORED_KEY, '');
    },
    acceptRestoreUndone: async () => {
      const app = links.app();
      if (app !== null) await giveUpRestore(app);
      links.publish({ restoreUndone: false });
    },
    nowS: () => Math.floor(Date.now() / 1000),
    today: todayIsoDate,
    publish: (state) => links.publish({ state }),
  };
}
