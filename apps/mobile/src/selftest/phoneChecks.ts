import { printToFileAsync } from 'expo-print';

import { discardReport, type ReportFile } from '@/data/labImport/files';
import { onDeviceAvailable, readOnDevice, type DeviceReadResult } from '@/data/labImport/reader';

const A4 = { width: 595, height: 842 };
const ROWS = [
  ['Ferritin', '85', 'ug/L', '30 - 400'],
  ['Vitamin B12', '312', 'pmol/L', '145 - 569'],
  ['Hemoglobin', '9.1', 'mmol/L', '8.5 - 11.0'],
] as const;

function reportHtml(): string {
  const rows = ROWS.map((row) => `<tr>${row.map((cell) => `<td style="padding: 12px 24px 12px 0">${cell}</td>`).join('')}</tr>`).join('');
  return `<html><body style="font: 20px Helvetica, Arial, sans-serif; color: #000; background: #fff"><h1>Lab report</h1><table>${rows}</table></body></html>`;
}

async function withReport<T>(run: (file: ReportFile) => Promise<T>): Promise<T> {
  if (!onDeviceAvailable()) throw new Error('the report reader is not part of this build');
  const { uri } = await printToFileAsync({ html: reportHtml(), ...A4 });
  try {
    return await run({ uri, kind: 'pdf', mimeType: 'application/pdf', size: null });
  } finally {
    discardReport(uri);
  }
}

function checkRows(read: DeviceReadResult, source: 'text' | 'ocr'): string {
  if (!read.ok) throw new Error(`the report was not read: ${read.error}`);
  if (read.source !== source) throw new Error(`read as ${read.source}, expected ${source}`);
  for (const [name, value] of ROWS) {
    const found = read.lines.some((line) => line.includes(name) && line.includes(value));
    if (!found) throw new Error(`no line holds both ${name} and ${value}: ${read.lines.join(' | ').slice(0, 300)}`);
  }
  return `${read.lines.length} lines`;
}

/** A PDF made by a laboratory holds its text; each result must come back as one line. */
export function checkReportText(): Promise<string> {
  return withReport(async (file) => checkRows(await readOnDevice(file, () => true), 'text'));
}

/** A scanned report is only an image, so the same page is read with text recognition. */
export function checkReportScan(): Promise<string> {
  return withReport(async (file) => checkRows(await readOnDevice(file, () => false), 'ocr'));
}
