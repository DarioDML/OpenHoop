import type { LabResult, LabResultInput } from '@openhoop/core';

import { BIOMARKER_UNITS, CUSTOM_PICK, LAB_LIMITS, customKey, groupKey, isBiomarkerId, ownMarkers, validateLabDraft, type BiomarkerId, type LabDraft, type LabField } from '@/data/labs';

import type { Censor, LabCandidate } from './parse';
import { normalizeUnit } from './units';

export interface ReviewRow {
  id: string;
  printedName: string;
  printedValue: string;
  printedUnit: string;
  matchedAs: BiomarkerId | null;
  remembered: boolean;
  selected: boolean;
  censored: Censor | null;
  ambiguous: boolean;
  draft: LabDraft;
}

function plain(value: number): string {
  return Number(value.toFixed(4)).toString();
}

function ownGroup(name: string): string {
  return groupKey(customKey(name.slice(0, LAB_LIMITS.nameLength)));
}

function ownSlot(name: string, unit: string, day: string): string {
  return `${ownGroup(name)}|${unit.trim().toLowerCase()}|${day}`;
}

export function rowsFromCandidates(candidates: readonly LabCandidate[], censoredNote: (printed: string) => string, saved: readonly LabResult[] = []): ReviewRow[] {
  const chosen = new Set<string>();
  const own = new Map(ownMarkers(saved).map((marker) => [marker.group, marker.name]));
  return candidates.map((candidate, index) => {
    const printedValue = `${candidate.censored ?? ''}${plain(candidate.value)}`;
    const day = candidate.day ?? '';
    const ownName = candidate.biomarker === null ? (own.get(ownGroup(candidate.name)) ?? null) : null;
    const slot = candidate.biomarker === null ? ownSlot(candidate.name, candidate.unit, day) : `${candidate.biomarker}|${day}`;
    const ambiguous = candidate.ambiguous === true;
    const recognised = candidate.biomarker !== null || ownName !== null;
    const selected = recognised && candidate.censored === null && !ambiguous && !chosen.has(slot);
    if (selected) chosen.add(slot);
    return {
      id: `row-${index}`,
      printedName: candidate.name,
      printedValue,
      printedUnit: candidate.unit,
      matchedAs: candidate.biomarker,
      remembered: ownName !== null,
      selected,
      censored: candidate.censored,
      ambiguous,
      draft: {
        biomarker: candidate.biomarker ?? (ownName === null ? '' : CUSTOM_PICK),
        customName: candidate.biomarker === null ? (ownName ?? candidate.name.slice(0, LAB_LIMITS.nameLength)) : '',
        unit: candidate.unit,
        value: plain(candidate.value),
        day,
        refLow: candidate.refLow === null ? '' : plain(candidate.refLow),
        refHigh: candidate.refHigh === null ? '' : plain(candidate.refHigh),
        note: candidate.censored === null ? '' : censoredNote(printedValue).slice(0, LAB_LIMITS.noteLength),
      },
    };
  });
}

export function sharedDay(rows: readonly ReviewRow[]): string {
  return rows.find((row) => row.draft.day !== '')?.draft.day ?? '';
}

export function withDay(rows: readonly ReviewRow[], day: string): ReviewRow[] {
  return rows.map((row) => ({ ...row, draft: { ...row.draft, day } }));
}

export function remapRow(row: ReviewRow, biomarker: string): ReviewRow {
  if (biomarker === row.draft.biomarker) return row;
  if (isBiomarkerId(biomarker)) {
    const label = normalizeUnit(row.draft.unit);
    const fits = label !== null && BIOMARKER_UNITS[biomarker].some((unit) => unit.label === label);
    return { ...row, draft: { ...row.draft, biomarker, unit: fits ? label : '' } };
  }
  if (biomarker === CUSTOM_PICK) {
    return { ...row, draft: { ...row.draft, biomarker, customName: row.draft.customName === '' ? row.printedName.slice(0, LAB_LIMITS.nameLength) : row.draft.customName } };
  }
  return row;
}

function keepable(row: ReviewRow): boolean {
  return row.draft.biomarker === '' && row.censored === null && !row.ambiguous;
}

export function keepUnmatched(rows: readonly ReviewRow[]): ReviewRow[] {
  const taken = new Set(rows.filter((row) => row.selected && row.draft.biomarker === CUSTOM_PICK).map((row) => ownSlot(row.draft.customName, row.draft.unit, row.draft.day)));
  return rows.map((row) => {
    if (!keepable(row)) return row;
    const kept = remapRow(row, CUSTOM_PICK);
    const slot = ownSlot(kept.draft.customName, kept.draft.unit, kept.draft.day);
    if (taken.has(slot)) return row;
    taken.add(slot);
    return { ...kept, selected: true };
  });
}

export function countUnmatched(rows: readonly ReviewRow[]): number {
  return keepUnmatched(rows).filter((row, index) => row !== rows[index]).length;
}

export type ReviewValidation = { ok: true; inputs: Array<{ id: string; input: LabResultInput }> } | { ok: false; invalid: Record<string, LabField[]> };

export function validateSelected(rows: readonly ReviewRow[], today: string): ReviewValidation {
  const inputs: Array<{ id: string; input: LabResultInput }> = [];
  const invalid: Record<string, LabField[]> = {};
  let failed = false;
  for (const row of rows) {
    if (!row.selected) continue;
    const result = validateLabDraft(row.draft, today);
    if (result.ok) inputs.push({ id: row.id, input: result.value });
    else {
      invalid[row.id] = result.invalid;
      failed = true;
    }
  }
  return failed ? { ok: false, invalid } : { ok: true, inputs };
}
