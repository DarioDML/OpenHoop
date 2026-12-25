import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { watchForClosedPipe } from '../src/pipe';

const ROOT = resolve(fileURLToPath(new URL('../../..', import.meta.url)));
const MAIN = join(ROOT, 'apps', 'cli', 'src', 'main.ts');

function writeError(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`write ${code}`), { code });
}

describe('watchForClosedPipe', () => {
  it('marks the stream closed on EPIPE instead of throwing', () => {
    const stream = new EventEmitter();
    const closed = watchForClosedPipe(stream);
    expect(closed()).toBe(false);
    expect(() => stream.emit('error', writeError('EPIPE'))).not.toThrow();
    expect(closed()).toBe(true);
  });

  it('calls onClose once, however many writes fail after the pipe closes', () => {
    const stream = new EventEmitter();
    let calls = 0;
    watchForClosedPipe(stream, () => {
      calls += 1;
    });
    stream.emit('error', writeError('EPIPE'));
    stream.emit('error', writeError('EPIPE'));
    expect(calls).toBe(1);
  });

  it('still throws any other write error', () => {
    const stream = new EventEmitter();
    const closed = watchForClosedPipe(stream);
    expect(() => stream.emit('error', writeError('ENOSPC'))).toThrow('write ENOSPC');
    expect(closed()).toBe(false);
  });
});

interface Stopped {
  code: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
  closedEarly: boolean;
}

/** Starts the real program and closes its stdout after the first chunk, as `| head` does. */
function cliClosedEarly(...args: string[]): Promise<Stopped> {
  return new Promise((resolveRun, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx', MAIN, ...args], {
      cwd: ROOT,
      env: { ...process.env, NO_COLOR: '1' },
    });
    let stderr = '';
    let closedEarly = false;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.stdout.once('data', () => {
      closedEarly = true;
      child.stdout.destroy();
    });
    child.on('error', reject);
    child.on('close', (code, signal) => resolveRun({ code, signal, stderr, closedEarly }));
  });
}

describe.concurrent('a reader that stops early', () => {
  let dir: string;
  let frames: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'openhoop-pipe-'));
    frames = join(dir, 'frames.txt');
    // Far more output than a pipe holds, so writes go on after the reader has gone.
    writeFileSync(frames, 'aa0108000001e67123019101363e5c8d\n'.repeat(20_000));
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it.each([
    ['text', []],
    ['--json', ['--json']],
  ])('ends quietly with %s output', async (_label, extra) => {
    const run = await cliClosedEarly('decode', frames, ...extra);
    expect(run.closedEarly).toBe(true);
    expect(run.signal).toBeNull();
    expect(run.code).toBe(0);
    expect(run.stderr).not.toContain('EPIPE');
    expect(run.stderr).not.toContain('Error');
  }, 60_000);

  it('stops live early instead of waiting for --seconds', async () => {
    const started = Date.now();
    const run = await cliClosedEarly('live', '--sim', '--seconds', '120', '--db', join(dir, 'live.db'));
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(run.closedEarly).toBe(true);
    expect(run.signal).toBeNull();
    expect(run.stderr).not.toContain('EPIPE');
    expect(run.stderr).not.toContain('error:');
  }, 90_000);
});
