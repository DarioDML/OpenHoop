import { Directory, Paths } from 'expo-file-system';

export function updateFolder(): Directory {
  return new Directory(Paths.cache, 'updates');
}

export function clearUpdateDownloads(): boolean {
  try {
    const folder = updateFolder();
    if (folder.exists) folder.delete();
    return true;
  } catch {
    return false;
  }
}
