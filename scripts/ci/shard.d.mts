export interface FileTime {
  work: number;
  wait: number;
}

export function readTimes(path: string): Map<string, FileTime>;
export function longestFirst(files: readonly string[], times: ReadonlyMap<string, FileTime>): string[];
export function split(files: readonly string[], times: ReadonlyMap<string, FileTime>, count: number): string[][];
