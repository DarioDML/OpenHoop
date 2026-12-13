import type { Wrist } from '@openhoop/protocol';
import type { CandidateMetric } from '@openhoop/core/calculations';

import type { AlarmPlan } from '../alarm';
import type { AppData, Profile, Settings } from '../types';
import type { UserData } from '../userData';
import type { SettingsNow, SettingsPlan } from './file';

/** The date the file says the band was first worn, kept until a band is paired on this phone. */
export const START_FROM_FILE_KEY = 'band.startFromFile';

export type SettingsSource = Pick<AppData, 'settings' | 'profile' | 'userData' | 'alarm' | 'algoChoices' | 'motion' | 'ecgWrist'>;

export function settingsNowOf(data: SettingsSource): SettingsNow {
  return {
    language: data.settings.language,
    units: data.settings.units,
    profile: data.profile,
    userData: data.userData,
    alarm: data.alarm.plan,
    algoChoices: data.algoChoices,
    highRate: data.motion.highRate,
    autoSets: data.motion.autoSets,
    ecgWrist: data.ecgWrist,
  };
}

export interface ApplyHost {
  updateSettings(patch: Partial<Settings>): Promise<void>;
  updateProfile(patch: Partial<Profile>): Promise<void>;
  updateUserData(patch: Partial<UserData>): Promise<boolean>;
  saveAlarm(plan: AlarmPlan): Promise<void>;
  saveEcgWrist(wrist: Wrist): Promise<void>;
  setHighRate(on: boolean): Promise<boolean>;
  setAutoSets(on: boolean): Promise<boolean>;
  setAlgoChoice(metric: CandidateMetric, algo: string | null): Promise<boolean>;
}

/** False as soon as a step fails. Every step is safe to repeat: reading the file again plans only what is left. */
export async function applySettingsPlan(host: ApplyHost, plan: SettingsPlan): Promise<boolean> {
  if (plan.language !== null || plan.units !== null) {
    await host.updateSettings({ ...(plan.language === null ? {} : { language: plan.language }), ...(plan.units === null ? {} : { units: plan.units }) });
  }
  if (plan.profile !== null) await host.updateProfile(plan.profile);
  if (Object.keys(plan.userData).length > 0 && !(await host.updateUserData(plan.userData))) return false;
  if (plan.alarm !== null) await host.saveAlarm(plan.alarm);
  if (plan.ecgWrist !== null) await host.saveEcgWrist(plan.ecgWrist);
  if (plan.autoSets !== null && !(await host.setAutoSets(plan.autoSets))) return false;
  if (plan.highRate !== null && !(await host.setHighRate(plan.highRate))) return false;
  for (const { metric, algo } of plan.calculations) if (!(await host.setAlgoChoice(metric, algo))) return false;
  return true;
}
