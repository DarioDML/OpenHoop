import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { computeDays } from '../src/engine/index';
import { samplesFromRows } from '../src/engine/samples';
import { SCENARIO_PROFILE, dayScenarios } from './dayScenarios';

const PACKAGES = fileURLToPath(new URL('../..', import.meta.url));
const ENTRY = join(PACKAGES, 'core/src/engine/index.ts');
const WORKSPACE: Readonly<Record<string, string>> = { '@openhoop/analytics': join(PACKAGES, 'analytics/src/index.ts') };
const GUARDS = '@openhoop/protocol/guards';
const GUARDS_FILE = join(PACKAGES, 'protocol/src/guards.ts');
const FORBIDDEN_GLOBALS = new Set(['Intl', 'performance', 'crypto', 'process', 'fetch', 'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'globalThis', 'require']);
const LOCALE_METHODS = /^(toLocale\w*|localeCompare)$/;

function parse(file: string, text: string): ts.SourceFile {
  return ts.createSourceFile(file, text, ts.ScriptTarget.ES2022, true);
}

function valueImports(source: ts.SourceFile): string[] {
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword && ts.isStringLiteral(node.moduleSpecifier)) out.push(node.moduleSpecifier.text);
    if (ts.isExportDeclaration(node) && !node.isTypeOnly && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier)) out.push(node.moduleSpecifier.text);
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) out.push('import()');
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

/** Everything in a file that would make a result depend on when, where or how often it runs. */
function impurities(source: ts.SourceFile): string[] {
  const out: string[] = [];
  const report = (node: ts.Node): void => {
    out.push(`${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${node.getText()}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isTypeNode(node)) return;
    if (ts.isPropertyAccessExpression(node)) {
      const { name } = node;
      const of = node.expression.getText();
      if (LOCALE_METHODS.test(name.text) || (of === 'Math' && name.text === 'random')) report(node);
      if (of === 'Date' && name.text === 'UTC') return;
    }
    if (ts.isIdentifier(node)) {
      const isName = (ts.isPropertyAccessExpression(node.parent) && node.parent.name === node) || (ts.isPropertyAssignment(node.parent) && node.parent.name === node);
      if (!isName && (node.text === 'Date' || FORBIDDEN_GLOBALS.has(node.text))) report(node.parent);
      if (!isName && node.text === 'Math' && !ts.isPropertyAccessExpression(node.parent)) report(node.parent);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return out;
}

function importsNothing(source: ts.SourceFile): boolean {
  return valueImports(source).length === 0 && !source.statements.some((s) => ts.isImportDeclaration(s) || ts.isImportEqualsDeclaration(s) || (ts.isExportDeclaration(s) && s.moduleSpecifier !== undefined));
}

function locate(from: string, specifier: string): string | null {
  if (specifier === GUARDS) return importsNothing(parse(GUARDS_FILE, readFileSync(GUARDS_FILE, 'utf8'))) ? GUARDS_FILE : null;
  if (!specifier.startsWith('.')) return WORKSPACE[specifier] ?? null;
  const base = resolve(dirname(from), specifier);
  return [`${base}.ts`, join(base, 'index.ts')].find((file) => existsSync(file)) ?? null;
}

function engineFiles(): { files: Map<string, ts.SourceFile>; outside: string[] } {
  const files = new Map<string, ts.SourceFile>();
  const outside: string[] = [];
  const queue = [ENTRY];
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (files.has(file)) continue;
    const source = parse(file, readFileSync(file, 'utf8'));
    files.set(file, source);
    for (const specifier of valueImports(source)) {
      const found = locate(file, specifier);
      if (found === null) outside.push(`${shortName(file)} imports ${specifier}`);
      else queue.push(found);
    }
  }
  return { files, outside };
}

function shortName(file: string): string {
  return relative(PACKAGES, file).replaceAll('\\', '/');
}

describe('the engine is pure', () => {
  const { files, outside } = engineFiles();
  const names = [...files.keys()].map(shortName);

  it('covers the formulas, the day stages and the versions they choose from', () => {
    expect(names).toEqual(
      expect.arrayContaining(['analytics/src/hrv.ts', 'analytics/src/readiness.ts', 'core/src/day/effort.ts', 'core/src/day/sleepScores.ts', 'core/src/candidates/hrv.ts', 'core/src/engine/day.ts', 'core/src/sleepEdits.ts', 'core/src/tzTimeline.ts', 'core/src/clockDrift.ts']),
    );
  });

  it('uses no package but analytics and the type guards, which import nothing', () => {
    expect(outside).toEqual([]);
    expect(locate(ENTRY, GUARDS)).toBe(GUARDS_FILE);
    expect(locate(ENTRY, '@openhoop/protocol')).toBeNull();
  });

  it.each(["import { a } from './a';", "import type { A } from './a';", "import './a';", "export * from './a';", "export type { A } from './a';", "const a = import('./a');"])('would not allow guards with %s', (code) => {
    expect(importsNothing(parse('guards.ts', code))).toBe(false);
  });

  it('never reaches the store, the pipeline, the band or the app', () => {
    expect(names.filter((name) => name !== shortName(GUARDS_FILE) && (name.startsWith('core/src/store/') || !/^(analytics\/src|core\/src)\//.test(name)))).toEqual([]);
    expect(names).not.toContain('core/src/pipeline.ts');
  });

  it('reads no clock, chance, locale or time zone', () => {
    expect([...files].flatMap(([file, source]) => impurities(source).map((found) => `${shortName(file)}:${found}`))).toEqual([]);
  });

  it.each(['Date.now()', 'new Date()', 'new Date(0).getHours()', 'Date()', 'const now = Date.now', 'Math.random()', 'const { random } = Math', '(1).toLocaleString()', "'a'.localeCompare('b')", 'new Intl.DateTimeFormat()', 'performance.now()', 'globalThis.Date'])(
    'would catch %s',
    (code) => {
      expect(impurities(parse('example.ts', code))).not.toEqual([]);
    },
  );

  it('allows arithmetic and Date.UTC, which depend on nothing', () => {
    expect(impurities(parse('example.ts', 'const t = Date.UTC(2026, 0, 1) + Math.floor(2.5); const o: { day: Date } | null = null;'))).toEqual([]);
  });

  describe('without a clock', () => {
    afterEach(() => vi.unstubAllGlobals());

    it('gives the same days', () => {
      const stretch = dayScenarios(1).find((s) => s.name === 'two naps')?.build().stretches[0];
      if (stretch === undefined) throw new Error('missing scenario');
      const input = { deviceId: 1, samples: samplesFromRows(stretch.rows), profile: SCENARIO_PROFILE, zones: [{ from: 0, offsetS: stretch.tzOffsetS }] };
      const expected = computeDays(input);
      const refuse = (): never => {
        throw new Error('the engine asked for the time');
      };
      vi.stubGlobal('Date', Object.assign(refuse, { now: refuse, parse: refuse, UTC: Date.UTC }));
      vi.stubGlobal('Intl', new Proxy({}, { get: refuse }));
      const random = vi.spyOn(Math, 'random').mockImplementation(refuse);
      try {
        expect(JSON.stringify(computeDays(input)) === JSON.stringify(expected)).toBe(true);
      } finally {
        random.mockRestore();
      }
    });
  });
});
