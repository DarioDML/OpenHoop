// @ts-check
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * @typedef {{ clip: string, from: number, to: number, speed?: number, hold?: number, zoom?: { from: number, to: number, seconds: number, focusY: number }, taps?: Tap[], eyebrow?: string, caption: string }} ClipShot
 * @typedef {{ at: number, x: number, y: number }} Tap
 * @typedef {{ card: string, seconds: number }} CardShot
 * @typedef {{ end: string, sub: string, seconds: number }} EndShot
 * @typedef {ClipShot | CardShot | EndShot} Body
 * @typedef {'cut' | 'fade' | 'dip'} Join
 * @typedef {Body & { join?: Join }} Shot
 * @typedef {{ width: number, height: number, fps: number, phoneHeight: number, phoneX: number, captionX: number, shots: Shot[] }} Storyboard
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const STAGE = '#0E1016';
const GLOW = '#282B3D';
const BEZEL = '#2B3040';
const TEXT = '#FFFFFF';
const MUTED = '#A9B3BA';
const EYEBROW = '#C9D3DC';
/** @type {Record<Join, { transition: string, seconds: number }>} */
const JOINS = { cut: { transition: 'fade', seconds: 0.08 }, fade: { transition: 'fade', seconds: 0.35 }, dip: { transition: 'fadeblack', seconds: 0.6 } };

/** @param {unknown} value @param {string} where @returns {number} */
function num(value, where) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${where} must be a number of zero or more`);
  return value;
}

/** @param {unknown} value @param {string} where @returns {number} */
function positive(value, where) {
  const n = num(value, where);
  if (n === 0) throw new Error(`${where} must be more than zero`);
  return n;
}

/** @param {unknown} value @param {string} where @returns {Record<string, unknown>} */
function record(value, where) {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error(`${where} must be an object`);
  return /** @type {Record<string, unknown>} */ (value);
}

/** @param {unknown} value @param {string} where @returns {string} */
function str(value, where) {
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${where} must be text`);
  return value;
}

/** @param {unknown} raw @returns {Storyboard} */
function parseStoryboard(raw) {
  const board = record(raw, 'storyboard.json');
  if (!Array.isArray(board.shots) || board.shots.length === 0) throw new Error('storyboard.json needs shots');
  /** @type {Shot[]} */
  const shots = board.shots.map((entry, index) => {
    const at = `shot ${index + 1}`;
    const shot = record(entry, at);
    const body = parseBody(shot, at);
    if (shot.join === undefined) return body;
    const join = parseJoin(shot.join, `${at}.join`);
    if (lengthOf(body) <= JOINS[join].seconds) throw new Error(`${at} is shorter than its ${join}`);
    return { ...body, join };
  });
  return {
    width: positive(board.width, 'width'),
    height: positive(board.height, 'height'),
    fps: positive(board.fps, 'fps'),
    phoneHeight: positive(board.phoneHeight, 'phoneHeight'),
    phoneX: num(board.phoneX, 'phoneX'),
    captionX: num(board.captionX, 'captionX'),
    shots,
  };
}

/** @param {unknown} value @param {string} where @returns {Join} */
function parseJoin(value, where) {
  if (value === 'cut' || value === 'fade' || value === 'dip') return value;
  throw new Error(`${where} must be cut, fade or dip`);
}

/** @param {Record<string, unknown>} shot @param {string} at @returns {Body} */
function parseBody(shot, at) {
  if (typeof shot.card === 'string') return { card: str(shot.card, at), seconds: positive(shot.seconds, `${at}.seconds`) };
  if (typeof shot.end === 'string') return { end: str(shot.end, at), sub: str(shot.sub, `${at}.sub`), seconds: positive(shot.seconds, `${at}.seconds`) };
  const clip = str(shot.clip, `${at}.clip`);
  if (!/^[a-z0-9-]+$/.test(clip)) throw new Error(`${at}.clip must be a scene name`);
  /** @type {ClipShot} */
  const parsed = { clip, from: num(shot.from, `${at}.from`), to: num(shot.to, `${at}.to`), caption: str(shot.caption, `${at}.caption`) };
  if (parsed.to <= parsed.from) throw new Error(`${at}.to must come after from`);
  if (shot.speed !== undefined) parsed.speed = positive(shot.speed, `${at}.speed`);
  if (shot.hold !== undefined) parsed.hold = num(shot.hold, `${at}.hold`);
  if (shot.eyebrow !== undefined) parsed.eyebrow = str(shot.eyebrow, `${at}.eyebrow`);
  if (shot.zoom !== undefined) {
    const zoom = record(shot.zoom, `${at}.zoom`);
    parsed.zoom = { from: num(zoom.from, `${at}.zoom.from`), to: zoom.to === undefined ? 1 : num(zoom.to, `${at}.zoom.to`), seconds: positive(zoom.seconds, `${at}.zoom.seconds`), focusY: num(zoom.focusY, `${at}.zoom.focusY`) };
    if (parsed.zoom.from < 1 || parsed.zoom.to < 1 || parsed.zoom.focusY > 1) throw new Error(`${at}.zoom must not zoom out, and focusY is a fraction of the screen`);
  }
  if (shot.taps !== undefined) {
    if (!Array.isArray(shot.taps)) throw new Error(`${at}.taps must be a list`);
    if (parsed.zoom !== undefined) throw new Error(`${at} cannot both zoom and show taps`);
    parsed.taps = shot.taps.map((tap, n) => {
      const where = `${at}.taps[${n}]`;
      const raw = record(tap, where);
      const x = num(raw.x, `${where}.x`);
      const y = num(raw.y, `${where}.y`);
      if (x > 1 || y > 1) throw new Error(`${where} x and y are fractions of the screen`);
      return { at: num(raw.at, `${where}.at`), x, y };
    });
  }
  return parsed;
}

/** @param {Body} shot @returns {number} */
function lengthOf(shot) {
  if ('clip' in shot) return (shot.to - shot.from) / (shot.speed ?? 1) + (shot.hold ?? 0);
  return shot.seconds;
}

/** @param {string[]} args @param {string} cwd */
function ffmpeg(args, cwd) {
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { cwd, stdio: 'inherit' });
}

/** @param {string} file @returns {{ width: number, height: number }} */
function sizeOf(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim();
  const [width, height] = out.split(',').map(Number);
  if (width === undefined || height === undefined || !(width > 0) || !(height > 0)) throw new Error(`cannot read the size of ${file}`);
  return { width, height };
}

/** Text drawn from a file, so captions need no filter escaping. */
function text(/** @type {string} */ file, /** @type {string} */ font, /** @type {number} */ size, /** @type {string} */ color, /** @type {string} */ x, /** @type {string} */ y, /** @type {number} */ start, /** @type {number} */ end) {
  const fade = 0.3;
  const alpha = `if(lt(t,${start}),0,if(lt(t,${start + fade}),(t-${start})/${fade},if(lt(t,${end - fade}),1,if(lt(t,${end}),(${end}-t)/${fade},0))))`;
  return `drawtext=fontfile=${font}:textfile=${file}:fontsize=${size}:fontcolor=${color}:line_spacing=${Math.round(size * 0.28)}:x=${x}:y=${y}:alpha='${alpha}'`;
}

function main() {
  const [clipsArg, outArg, modulesArg, boardArg] = process.argv.slice(2);
  if (clipsArg === undefined || outArg === undefined) {
    console.error('Usage: node compose.mjs <folder with scene .mov files> <output folder> [apps/mobile/node_modules] [storyboard.json]');
    process.exit(2);
  }
  const clips = resolve(clipsArg);
  const out = resolve(outArg);
  const work = join(out, 'work');
  mkdirSync(work, { recursive: true });

  const board = parseStoryboard(JSON.parse(readFileSync(boardArg === undefined ? join(HERE, 'storyboard.json') : resolve(boardArg), 'utf8')));
  const fontRoot = modulesArg === undefined || modulesArg === '' ? dirname(dirname(createRequire(join(HERE, '../../../package.json')).resolve('@expo-google-fonts/inter/package.json'))) : join(resolve(modulesArg), '@expo-google-fonts');
  copyFileSync(join(fontRoot, 'inter/600SemiBold/Inter_600SemiBold.ttf'), join(work, 'semibold.ttf'));
  copyFileSync(join(fontRoot, 'inter/500Medium/Inter_500Medium.ttf'), join(work, 'medium.ttf'));
  copyFileSync(join(fontRoot, 'inter/700Bold/Inter_700Bold.ttf'), join(work, 'bold.ttf'));

  const { width: W, height: H, fps, phoneHeight: PH } = board;
  const firstClip = board.shots.find((shot) => 'clip' in shot);
  if (firstClip === undefined || !('clip' in firstClip)) throw new Error('storyboard.json needs at least one clip');
  const source = sizeOf(join(clips, `${firstClip.clip}.mov`));
  const PW = Math.round((PH * source.width) / source.height / 2) * 2;
  const PX = board.phoneX;
  const PY = Math.round((H - PH) / 2);
  const R = Math.round(PW * 0.13);
  const B = 7;

  const rounded = (/** @type {number} */ w, /** @type {number} */ h, /** @type {number} */ r) =>
    `if(gt(abs(X-${w / 2})-${w / 2 - r},0)*gt(abs(Y-${h / 2})-${h / 2 - r},0),if(lte(pow(abs(X-${w / 2})-${w / 2 - r},2)+pow(abs(Y-${h / 2})-${h / 2 - r},2),${r * r}),255,0),255)`;
  ffmpeg(['-f', 'lavfi', '-i', `color=black:s=${PW}x${PH}`, '-frames:v', '1', '-vf', `format=gray,geq=lum='${rounded(PW, PH, R)}'`, 'mask.png'], work);
  ffmpeg(['-f', 'lavfi', '-i', `color=${BEZEL}:s=${PW + 2 * B}x${PH + 2 * B}`, '-frames:v', '1', '-vf', `format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='${rounded(PW + 2 * B, PH + 2 * B, R + B)}'`, 'bezel.png'], work);
  const T = 44;
  ffmpeg(['-f', 'lavfi', '-i', `color=white:s=${T}x${T}`, '-frames:v', '1', '-vf', `format=rgba,geq=r=255:g=255:b=255:a='if(lte(hypot(X-${T / 2},Y-${T / 2}),${T / 2 - 1}),if(gte(hypot(X-${T / 2},Y-${T / 2}),${T / 2 - 5}),230,70),0)'`, 'tap.png'], work);
  ffmpeg(['-f', 'lavfi', '-i', `color=${STAGE}:s=${W}x${H}`, '-f', 'lavfi', '-i', `color=${GLOW}:s=${W}x${H}`, '-frames:v', '1', '-filter_complex', `[1:v]format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*max(0,1-hypot((X-${PX + PW / 2})/${W * 0.55},(Y+${H * 0.1})/${H * 0.95}))'[g];[0:v][g]overlay=format=auto`, 'stage.png'], work);

  /** @type {string[]} */
  const segments = [];
  board.shots.forEach((shot, index) => {
    const seconds = lengthOf(shot);
    const name = `seg${String(index).padStart(2, '0')}.mp4`;
    const stage = ['-loop', '1', '-framerate', String(fps), '-t', String(seconds), '-i', 'stage.png'];
    if ('clip' in shot) {
      const speed = shot.speed ?? 1;
      writeFileSync(join(work, `cap${index}.txt`), shot.caption);
      if (shot.eyebrow !== undefined) writeFileSync(join(work, `eye${index}.txt`), shot.eyebrow);
      const zoom = shot.zoom;
      const phone = zoom === undefined
        ? `scale=${PW}:${PH}:flags=lanczos`
        : `scale=${PW * 2}:${PH * 2}:flags=lanczos,zoompan=z='${zoom.from}+(${zoom.to - zoom.from})*pow(min(1,on/${fps * zoom.seconds}),2)*(3-2*min(1,on/${fps * zoom.seconds}))':x='iw/2-iw/zoom/2':y='(ih-ih/zoom)*${zoom.focusY}':d=1:s=${PW}x${PH}:fps=${fps}`;
      const lines = shot.caption.split('\n').length;
      const captionTop = Math.round((H - (lines * 46 + (lines - 1) * 13)) / 2 + (shot.eyebrow === undefined ? 0 : 20));
      const draw = [
        shot.eyebrow === undefined ? null : text(`eye${index}.txt`, 'bold.ttf', 25, EYEBROW, String(board.captionX), String(captionTop - 54), 0.15, seconds - 0.05),
        text(`cap${index}.txt`, 'semibold.ttf', 46, TEXT, String(board.captionX), String(captionTop), 0.25, seconds - 0.05),
      ].filter((part) => part !== null).join(',');
      const graph = [
        `[1:v]fps=${fps},trim=start=${shot.from}:end=${shot.to},setpts=(PTS-STARTPTS)/${speed},fps=${fps},tpad=stop_mode=clone:stop_duration=${seconds},${phone},trim=duration=${seconds},format=rgba[p]`,
        `[2:v]format=gray,loop=-1:size=1,trim=duration=${seconds}[m]`,
        `[p][m]alphamerge[pm]`,
        `[0:v][3:v]overlay=${PX - B}:${PY - B}[s]`,
        `[s][pm]overlay=${PX}:${PY}:shortest=1[t0]`,
        ...(shot.taps ?? []).map((tap, n) => {
          const start = (tap.at - shot.from) / speed;
          return `[t${n}][4:v]overlay=${Math.round(PX + tap.x * PW - T / 2)}:${Math.round(PY + tap.y * PH - T / 2)}:enable='between(t,${start.toFixed(3)},${(start + 0.45).toFixed(3)})'[t${n + 1}]`;
        }),
        `[t${shot.taps?.length ?? 0}]${draw},format=yuv420p[v]`,
      ].join(';');
      writeFileSync(join(work, `graph${index}.txt`), graph);
      ffmpeg([...stage, '-i', join(clips, `${shot.clip}.mov`), '-i', 'mask.png', '-i', 'bezel.png', '-loop', '1', '-i', 'tap.png', '-/filter_complex', `graph${index}.txt`, '-map', '[v]', '-t', String(seconds), '-r', String(fps), '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', name], work);
    } else if ('card' in shot) {
      writeFileSync(join(work, `card${index}.txt`), shot.card);
      ffmpeg([...stage, '-vf', `${text(`card${index}.txt`, 'semibold.ttf', 52, TEXT, '(w-text_w)/2', '(h-text_h)/2', 0.15, seconds - 0.05)},format=yuv420p`, '-t', String(seconds), '-r', String(fps), '-c:v', 'libx264', '-crf', '14', name], work);
    } else {
      writeFileSync(join(work, `end${index}.txt`), shot.end);
      writeFileSync(join(work, `sub${index}.txt`), shot.sub);
      const draw = [text(`end${index}.txt`, 'bold.ttf', 72, TEXT, '(w-text_w)/2', '(h/2)-text_h+6', 0.2, seconds - 0.1), text(`sub${index}.txt`, 'medium.ttf', 28, EYEBROW, '(w-text_w)/2', '(h/2)+34', 0.5, seconds - 0.1)].join(',');
      ffmpeg([...stage, '-vf', `${draw},format=yuv420p`, '-t', String(seconds), '-r', String(fps), '-c:v', 'libx264', '-crf', '14', name], work);
    }
    segments.push(name);
  });

  let offset = 0;
  /** @type {string[]} */
  const joins = [];
  let last = '[0:v]';
  board.shots.forEach((shot, index) => {
    offset += lengthOf(shot);
    if (index === 0) return;
    const join = JOINS[shot.join ?? 'fade'];
    offset -= join.seconds;
    const label = `[x${index}]`;
    joins.push(`${last}[${index}:v]xfade=transition=${join.transition}:duration=${join.seconds}:offset=${(offset - lengthOf(shot)).toFixed(3)}${label}`);
    last = label;
  });
  const total = offset;
  writeFileSync(join(work, 'join.txt'), joins.length === 0 ? '[0:v]null[out]' : `${joins.join(';')};${last}null[out]`);
  const master = join(out, 'openhoop.mp4');
  ffmpeg([...segments.flatMap((segment) => ['-i', segment]), '-/filter_complex', 'join.txt', '-map', '[out]', '-c:v', 'libx264', '-crf', '18', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', master], work);

  const small = 'fps=15,scale=880:-2:flags=lanczos';
  ffmpeg(['-i', master, '-vf', small, '-c:v', 'libwebp_anim', '-lossless', '0', '-q:v', '72', '-compression_level', '6', '-loop', '0', join(out, 'openhoop.webp')], work);
  ffmpeg(['-i', master, '-vf', `fps=12,scale=880:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=192:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`, '-loop', '0', join(out, 'openhoop.gif')], work);
  ffmpeg(['-ss', String(Math.min(2.5, total / 2)), '-i', master, '-frames:v', '1', join(out, 'poster.png')], work);
  if (!existsSync(master)) throw new Error('the video was not written');
  console.log(`Wrote ${master} (${total.toFixed(1)} s), openhoop.webp, openhoop.gif and poster.png in ${out}`);
}

main();
