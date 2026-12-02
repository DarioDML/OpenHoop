import { isSampleCsv } from '@openhoop/core/sample-csv';
import { strFromU8 } from 'fflate';

import type { SourceFile } from './vendorExport/sources';

export interface SampleFile {
  name: string;
  text: string;
}

export interface SampleFilesResult {
  added: number;
  present: number;
  skipped: number;
}

const HEADER_BYTES = 96;

export function splitSampleFiles(files: readonly SourceFile[]): { samples: SampleFile[]; rest: SourceFile[] } {
  const samples: SampleFile[] = [];
  const rest: SourceFile[] = [];
  for (const file of files) {
    if (isSampleCsv(strFromU8(file.bytes.subarray(0, HEADER_BYTES)))) samples.push({ name: file.name, text: strFromU8(file.bytes) });
    else rest.push(file);
  }
  return { samples, rest };
}
