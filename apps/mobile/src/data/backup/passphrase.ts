export const MIN_PASSPHRASE = 12;
export const MAX_PASSPHRASE = 128;
const MIN_DIFFERENT = 5;

export type PassphraseProblem = 'short' | 'long' | 'simple' | 'characters' | 'different';

/** Phones write the same accented letter in two ways, so both ends must agree on one. */
export function cleanPassphrase(text: string): string {
  return text.normalize('NFC').trim();
}

function hasControl(text: string): boolean {
  return Array.from(text).some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return code < 32 || code === 127 || (code >= 0xd800 && code <= 0xdfff);
  });
}

// SQLCipher reads x'…' with 64 or 96 hex digits as a ready-made key and then skips its own key stretching.
const RAW_KEY = /^x'(?:[0-9a-f]{64}|[0-9a-f]{96})'$/i;

export function passphraseProblem(text: string): PassphraseProblem | null {
  const clean = cleanPassphrase(text);
  const length = Array.from(clean).length;
  if (length < MIN_PASSPHRASE) return 'short';
  if (length > MAX_PASSPHRASE) return 'long';
  if (hasControl(clean) || RAW_KEY.test(clean)) return 'characters';
  if (new Set(Array.from(clean.toLowerCase())).size < MIN_DIFFERENT) return 'simple';
  return null;
}

export function newPassphraseProblem(text: string, repeated: string): PassphraseProblem | null {
  return passphraseProblem(text) ?? (cleanPassphrase(text) === cleanPassphrase(repeated) ? null : 'different');
}

/** The passphrase of an existing backup only has to be something SQLCipher can be given. */
export function openablePassphrase(text: string): string | null {
  const clean = cleanPassphrase(text);
  return clean === '' || Array.from(clean).length > MAX_PASSPHRASE || hasControl(clean) ? null : clean;
}
