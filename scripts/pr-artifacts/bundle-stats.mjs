import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const HERMES_MAGIC_HEX = 'c61fbc03c103191f';

function walkFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (entry.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function isHermesBytecode(filePath) {
  try {
    const buf = readFileSync(filePath);
    return buf.length >= 8 && buf.subarray(0, 8).toString('hex') === HERMES_MAGIC_HEX;
  } catch {
    return false;
  }
}

/**
 * Inspects an `expo export` output directory and summarizes JS/Hermes bundle and asset sizes.
 * @param {string} exportDir
 */
export function analyzeExpoExport(exportDir) {
  const files = walkFiles(exportDir);
  const bundles = [];
  const assets = [];
  let totalBytes = 0;

  for (const file of files) {
    const rel = relative(exportDir, file).split(sep).join('/');
    const size = statSync(file).size;
    totalBytes += size;

    if (rel.startsWith('_expo/static/js/') || rel.endsWith('.hbc') || rel.endsWith('.js') || rel.endsWith('.jsbundle')) {
      const platform = rel.includes('/android/') || rel.includes('android-')
        ? 'android'
        : rel.includes('/ios/') || rel.includes('ios-')
          ? 'ios'
          : rel.includes('/web/')
            ? 'web'
            : 'other';
      bundles.push({
        path: rel,
        platform,
        bytes: size,
        hermes: isHermesBytecode(file),
      });
    } else if (!rel.endsWith('.json') || rel.startsWith('assets/')) {
      assets.push({ path: rel, bytes: size });
    }
  }

  bundles.sort((a, b) => b.bytes - a.bytes);
  assets.sort((a, b) => b.bytes - a.bytes);

  const byPlatform = {};
  for (const b of bundles) {
    byPlatform[b.platform] = (byPlatform[b.platform] ?? 0) + b.bytes;
  }

  return {
    totalBytes,
    fileCount: files.length,
    bundleBytes: bundles.reduce((sum, b) => sum + b.bytes, 0),
    assetBytes: assets.reduce((sum, a) => sum + a.bytes, 0),
    assetCount: assets.length,
    byPlatform,
    bundles,
    largestAssets: assets.slice(0, 12),
  };
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('bundle-stats.mjs')) {
  const [exportDir, outFile] = process.argv.slice(2);
  if (!exportDir) {
    console.error('Usage: node scripts/pr-artifacts/bundle-stats.mjs <expo-export-dir> [out.json]');
    process.exit(2);
  }
  const summary = analyzeExpoExport(exportDir);
  const json = JSON.stringify(summary, null, 2);
  if (outFile) {
    writeFileSync(outFile, json, 'utf8');
  } else {
    process.stdout.write(`${json}\n`);
  }
}
