import type { RecentBandEvent } from '@openhoop/core';

import { countKey } from '@/i18n';

import type { BandEventView, SyncCounts } from './types';

function hex(reason: number): string {
  return `0x${reason.toString(16).padStart(4, '0')}`;
}

function viewOf(event: RecentBandEvent): BandEventView {
  switch (event.kind) {
    case 'wearOn':
      return { t: event.t, kind: 'wear', text: 'bandPage.event.wearOn' };
    case 'wearOff':
      return { t: event.t, kind: 'wear', text: 'bandPage.event.wearOff' };
    case 'chargeStart':
      return { t: event.t, kind: 'charger', text: 'bandPage.event.chargeStart' };
    case 'chargeStop':
      return { t: event.t, kind: 'charger', text: 'bandPage.event.chargeStop' };
    case 'reboot':
      return event.reason === null
        ? { t: event.t, kind: 'reboot', text: 'bandPage.event.rebootPlain' }
        : { t: event.t, kind: 'reboot', text: 'bandPage.event.reboot', params: { reason: hex(event.reason) } };
    case 'boot':
      return { t: event.t, kind: 'boot', text: 'bandPage.event.boot' };
  }
}

export function bandEventViews(events: readonly RecentBandEvent[], sync: { at: number; counts: SyncCounts | null } | null, limit: number): BandEventView[] {
  const views = events.map(viewOf);
  if (sync !== null) {
    views.push(
      sync.counts === null
        ? { t: sync.at, kind: 'sync', text: 'bandPage.event.syncedPlain' }
        : { t: sync.at, kind: 'sync', text: countKey(sync.counts.saved, 'bandPage.event.syncedOne', 'bandPage.event.synced'), params: { count: sync.counts.saved } },
    );
  }
  return views.sort((a, b) => b.t - a.t).slice(0, limit);
}
