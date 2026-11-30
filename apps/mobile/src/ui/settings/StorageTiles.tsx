import type { StorageStats } from '@openhoop/core';
import { useEffect, useState, type ReactElement } from 'react';

import { useAppData } from '@/data/context';
import { useT } from '@/i18n/useT';
import { BigStatRow, BigStatTile } from '@/ui/BigStat';
import { compactCount, sizeParts } from '@/ui/manage/storageFormat';

export function StorageTiles(): ReactElement {
  const { userData, storageStats } = useAppData();
  const { t, language } = useT();
  const [stats, setStats] = useState<StorageStats | null>(null);
  const retention = userData.rawRetentionDays;

  useEffect(() => {
    let alive = true;
    void storageStats().then((next) => {
      if (alive) setStats(next);
    });
    return () => {
      alive = false;
    };
  }, [storageStats, retention]);

  const database = stats?.databaseBytes === null || stats === null ? null : sizeParts(stats.databaseBytes, language);
  return (
    <BigStatRow>
      <BigStatTile testID="privacy-database" label={t('privacy.database')} value={database?.value ?? null} unit={database?.unit} missing={t('privacy.statsMissing')} />
      <BigStatTile
        testID="privacy-raw"
        label={t('privacy.rawRecords')}
        value={stats === null ? null : compactCount(stats.rawFrames, language)}
        missing={t('privacy.statsMissing')}
        chip={{ label: retention === null ? t('privacy.rawKeptAll') : t('privacy.rawKeptDays', { days: retention }), tone: 'neutral' }}
      />
    </BigStatRow>
  );
}
