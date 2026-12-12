import { addStrengthSet, logSetWithAutoSets, runAutoSets, type SqlDriver, type Store, type StrengthSession, type StrengthSetInput, type UpNext } from '@openhoop/core';

export const HIGH_RATE_MOTION_KEY = 'strength.highRateMotion';
export const AUTO_SETS_KEY = 'strength.autoSets';

export interface AutoSetsContext {
  on: boolean;
  deviceId: number | null;
  offsetS: number;
}

export interface DetectMoment {
  nowS: number;
  /** The workout ends now, so a set that is still going on counts. */
  closeNow?: boolean;
  upNext?: UpNext | null;
}

export async function detectSetsFor(driver: SqlDriver, ctx: AutoSetsContext, session: StrengthSession | null, moment: DetectMoment): Promise<number> {
  if (!ctx.on || ctx.deviceId === null || session === null || session.endedAt !== null) return 0;
  const nowBand = moment.nowS + ctx.offsetS;
  return runAutoSets(driver, ctx.deviceId, session, { offsetS: ctx.offsetS, nowBand, upNext: moment.upNext ?? null, ...(moment.closeNow === true ? { closeAt: nowBand } : {}) });
}

export async function logSetFor(driver: SqlDriver, ctx: AutoSetsContext, session: StrengthSession | null, sessionId: number, input: StrengthSetInput, nowS: number): Promise<boolean> {
  if (!ctx.on || ctx.deviceId === null || session === null || session.id !== sessionId) return (await addStrengthSet(driver, sessionId, input, nowS)) !== null;
  return logSetWithAutoSets(driver, ctx.deviceId, session, input, nowS, ctx.offsetS);
}

export async function saveAutoSets(store: Pick<Store, 'getSetting' | 'setSetting'>, on: boolean): Promise<{ autoSets: boolean; highRate: boolean }> {
  await store.setSetting(AUTO_SETS_KEY, on ? '1' : '');
  if (on) await store.setSetting(HIGH_RATE_MOTION_KEY, '1');
  return { autoSets: on, highRate: (await store.getSetting(HIGH_RATE_MOTION_KEY)) === '1' };
}
