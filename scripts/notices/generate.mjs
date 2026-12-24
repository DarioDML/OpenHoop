// Writes THIRD_PARTY_LICENSES.txt from the two lockfiles and the installed packages. With --check it only compares.
// Needs `npm ci` at the root and in apps/mobile first.
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const OUTPUT = 'THIRD_PARTY_LICENSES.txt';
const NOTICES = 'THIRD_PARTY_NOTICES.md';
const LICENCE_FILE = /^(licen[cs]e|copying|notice)([-._].*)?$/i;
const PROJECTS = [
  { folder: '.', label: 'packages and command line', manifests: ['package.json', ...workspaces('packages'), 'apps/cli/package.json'] },
  { folder: 'apps/mobile', label: 'app', manifests: ['apps/mobile/package.json'] },
];

function workspaces(folder) {
  return readdirSync(join(ROOT, folder))
    .map((name) => `${folder}/${name}/package.json`)
    .filter((path) => existsSync(join(ROOT, path)));
}

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const readText = (path) => readFileSync(path, 'utf8').replace(/\r\n?/g, '\n');
const readJson = (path) => JSON.parse(readText(join(ROOT, path)));

function licenceName(entry, manifest) {
  const declared = entry.license ?? manifest?.license ?? manifest?.licenses?.map((item) => item.type).join(' OR ');
  return typeof declared === 'string' && declared !== '' ? declared : 'not stated';
}

/** Packages can bundle the code of others in a subfolder, with its own licence file. Nested packages have a row of their own. */
function licenceFiles(folder) {
  const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) => compare(a.name, b.name));
  const own = entries.filter((entry) => entry.isFile() && LICENCE_FILE.test(entry.name) && !/\.([cm]?[jt]sx?|json|map)$/i.test(entry.name));
  const below = entries.filter((entry) => entry.isDirectory() && entry.name !== 'node_modules');
  return [...own.map((entry) => join(folder, entry.name)), ...below.flatMap((entry) => licenceFiles(join(folder, entry.name)))];
}

function licenceTexts(folder) {
  return [...new Set(licenceFiles(folder).map((path) => readText(path).trim()))].filter((text) => text !== '');
}

function collect() {
  const packages = new Map();
  const locked = new Map();
  for (const project of PROJECTS) {
    const direct = new Set(project.manifests.flatMap((path) => Object.keys(readJson(path).dependencies ?? {})));
    for (const [path, entry] of Object.entries(readJson(join(project.folder, 'package-lock.json')).packages)) {
      const at = path.lastIndexOf('node_modules/');
      if (at < 0 || entry.link === true) continue;
      const alias = path.slice(at + 'node_modules/'.length);
      const name = entry.name ?? alias;
      locked.set(name, (locked.get(name) ?? new Set()).add(entry.version));
      if (entry.dev === true) continue;
      const key = `${name} ${entry.version}`;
      const found = packages.get(key) ?? { name, version: entry.version, licence: null, texts: null, usedBy: new Set() };
      found.usedBy.add(direct.has(alias) && path === `node_modules/${alias}` ? `${project.label} (direct)` : project.label);
      packages.set(key, found);
      // Packages for one operating system are not installed everywhere, so only the lockfile speaks for them.
      if (entry.os !== undefined || entry.cpu !== undefined) {
        found.licence ??= licenceName(entry);
        continue;
      }
      const folder = join(ROOT, project.folder, path);
      if (!existsSync(join(folder, 'package.json'))) {
        throw new Error(`${project.folder}/${path} is not installed. Run npm ci at the root and in apps/mobile, with optional packages.`);
      }
      found.licence = licenceName(entry, JSON.parse(readText(join(folder, 'package.json'))));
      found.texts ??= licenceTexts(folder);
    }
  }
  return { packages: [...packages.values()].sort((a, b) => compare(a.name, b.name) || compare(a.version, b.version)), locked };
}

/** Copyright (0) and licence (13) from the `name` table of a TrueType font. */
function fontNames(path) {
  const data = readFileSync(path);
  const tables = data.readUInt16BE(4);
  const found = new Map();
  for (let i = 0; i < tables; i++) {
    const record = 12 + i * 16;
    if (data.toString('latin1', record, record + 4) !== 'name') continue;
    const table = data.readUInt32BE(record + 8);
    const strings = table + data.readUInt16BE(table + 4);
    for (let n = 0; n < data.readUInt16BE(table + 2); n++) {
      const at = table + 6 + n * 12;
      if (data.readUInt16BE(at) !== 3) continue;
      const id = data.readUInt16BE(at + 6);
      const start = strings + data.readUInt16BE(at + 10);
      const bytes = Buffer.from(data.subarray(start, start + data.readUInt16BE(at + 8)));
      if (!found.has(id)) found.set(id, bytes.swap16().toString('utf16le'));
    }
  }
  return { copyright: found.get(0), licence: found.get(13) };
}

function fonts() {
  const source = readText(join(ROOT, 'apps/mobile/src/ui/fonts.ts'));
  const files = [...source.matchAll(/from ['"](@expo-google-fonts\/[a-z0-9-]+)\/(\w+)['"]/g)];
  if (files.length !== source.split('@expo-google-fonts/').length - 1) throw new Error('fonts.ts imports a font in a way this script does not read');
  const families = new Map();
  for (const [, family, weight] of files) {
    const folder = join(ROOT, 'apps/mobile/node_modules', family, weight);
    const ttf = readdirSync(folder).find((name) => name.endsWith('.ttf'));
    if (ttf === undefined) throw new Error(`No font file in ${folder}`);
    const names = fontNames(join(folder, ttf));
    if (names.copyright === undefined || names.licence === undefined) throw new Error(`${ttf} carries no copyright or licence`);
    const lines = families.get(family) ?? new Set();
    families.set(family, lines.add(`${names.copyright}\n${names.licence}`));
  }
  return [...families].sort(([a], [b]) => compare(a, b));
}

function render(packages) {
  const numbers = new Map();
  const rows = packages.map((item) => {
    const ids = (item.texts ?? []).map((text) => {
      const id = numbers.get(text) ?? numbers.size + 1;
      numbers.set(text, id);
      return `[${id}]`;
    });
    const texts = ids.length > 0 ? ids.join(' ') : item.texts === null ? 'text not collected (one operating system only)' : 'ships no licence file';
    return `${item.name} ${item.version} | ${item.licence} | ${[...item.usedBy].sort(compare).join(', ')} | ${texts}`;
  });
  const rule = '='.repeat(78);
  return [
    'Third-party licences',
    '',
    `Generated by scripts/notices/generate.mjs. Do not edit; run "npm run notices". See ${NOTICES} for data sets, ported code and native libraries.`,
    '',
    'Listed: every package that package-lock.json or apps/mobile/package-lock.json does not mark as development-only, and the fonts in the app.',
    'This includes build tools that Expo lists as dependencies and that are not part of the installed app.',
    '',
    rule,
    'Fonts in the app (SIL Open Font License; copyright and licence lines as written in each font file)',
    rule,
    ...fonts().flatMap(([family, lines]) => ['', family, ...[...lines].sort(compare)]),
    '',
    rule,
    `Packages (${packages.length}): name and version | licence as declared | used by | licence texts`,
    rule,
    '',
    ...rows,
    '',
    rule,
    'Licence texts',
    rule,
    ...[...numbers].flatMap(([text, id]) => ['', `[${id}] ${'-'.repeat(70)}`, '', text]),
    '',
  ].join('\n');
}

/** Rows written by hand in the notices must name a version that a lockfile has. Gradle libraries have a colon in their name and no lockfile. */
function outdatedRows(locked) {
  return [...readText(join(ROOT, NOTICES)).matchAll(/^\| `([^`]+)` \| (\d[^ |]*) \|/gm)]
    .filter(([, name, version]) => !name.includes(':') && locked.get(name)?.has(version) !== true)
    .map(([, name, version]) => `${NOTICES} says ${name} ${version}; the lockfile has ${[...(locked.get(name) ?? ['no such package'])].join(', ')}.`);
}

const { packages, locked } = collect();
const wanted = render(packages);
const problems = outdatedRows(locked);
if (process.argv.includes('--check')) {
  const path = join(ROOT, OUTPUT);
  if (!existsSync(path) || readText(path) !== wanted) problems.push(`${OUTPUT} is out of date. Run "npm run notices" and commit the result.`);
} else {
  writeFileSync(join(ROOT, OUTPUT), wanted);
}
for (const problem of problems) console.error(problem);
process.exitCode = problems.length === 0 ? 0 : 1;
