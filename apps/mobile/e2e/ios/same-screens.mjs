// Fails when several screens in a row look the same below their header: something covered them.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const STEP = 12;
const TOP = 0.4;
const TOLERANCE = 6;
const SAME = 0.995;
const MAX_RUN = 3;

function decode(path) {
  const file = readFileSync(path);
  let offset = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data = [];
  while (offset < file.length) {
    const length = file.readUInt32BE(offset);
    const type = file.toString('latin1', offset + 4, offset + 8);
    const body = file.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      channels = { 2: 3, 6: 4 }[body[9]] ?? 0;
      if (body[8] !== 8 || channels === 0 || body[12] !== 0) throw new Error(`${path}: unexpected PNG format`);
    } else if (type === 'IDAT') data.push(body);
    offset += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x += 1) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= channels ? pixels[y * stride + x - channels] : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x] : 0;
      const corner = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels] : 0;
      let predicted = 0;
      if (filter === 1) predicted = left;
      else if (filter === 2) predicted = up;
      else if (filter === 3) predicted = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const pa = Math.abs(p - left);
        const pb = Math.abs(p - up);
        const pc = Math.abs(p - corner);
        predicted = pa <= pb && pa <= pc ? left : pb <= pc ? up : corner;
      }
      pixels[y * stride + x] = (value + predicted) & 0xff;
    }
  }
  return { width, height, channels, stride, pixels };
}

function samples(path) {
  const { width, height, channels, stride, pixels } = decode(path);
  const out = [];
  for (let y = Math.floor(height * TOP); y < height; y += STEP) for (let x = 0; x < width; x += STEP) for (let c = 0; c < 3; c += 1) out.push(pixels[y * stride + x * channels + c]);
  return out;
}

function alike(a, b) {
  if (a.length !== b.length) return false;
  let same = 0;
  for (let i = 0; i < a.length; i += 1) if (Math.abs(a[i] - b[i]) <= TOLERANCE) same += 1;
  return same / a.length >= SAME;
}

const dir = process.argv[2];
const names = readdirSync(dir)
  .filter((name) => /^\d{3}-.*\.png$/.test(name))
  .sort();
if (names.length === 0) throw new Error(`no screenshots in ${dir}`);

const runs = [];
let run = [];
let previous = null;
for (const name of names) {
  const current = samples(join(dir, name));
  if (previous !== null && alike(previous, current)) run.push(name);
  else {
    if (run.length > MAX_RUN) runs.push(run);
    run = [name];
  }
  previous = current;
}
if (run.length > MAX_RUN) runs.push(run);

console.log(`${names.length} screens compared`);
for (const covered of runs) console.log(`::error::These screens look the same, so something covered them: ${covered.join(', ')}`);
if (runs.length > 0) process.exitCode = 1;
