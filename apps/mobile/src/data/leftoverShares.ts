import { removeLeftoverBackups } from './backup/files';
import { removeCsvFolder } from './csvShare';
import { removeLeftoverCuffFiles } from './cuffShare';
import { removeLeftoverDonations } from './donation/files';
import { removeLeftoverEcgFiles } from './ecgShare';
import { removeLeftoverExports } from './exportData';
import { removeLeftoverReports } from './reportFiles';
import { HISTORY_SAMPLES_FOLDER, VITAL_FOLDER } from './shareFolders';

const SWEEPS: ReadonlyArray<() => void> = [
  removeLeftoverExports,
  removeLeftoverReports,
  removeLeftoverEcgFiles,
  removeLeftoverCuffFiles,
  () => removeCsvFolder(HISTORY_SAMPLES_FOLDER),
  () => removeCsvFolder(VITAL_FOLDER),
  removeLeftoverDonations,
  removeLeftoverBackups,
];

export function removeLeftoverShares(): void {
  for (const sweep of SWEEPS) {
    try {
      sweep();
    } catch {
      // a leftover share is removed again on the next start
    }
  }
}
