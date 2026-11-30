import { readFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import ts from 'typescript';

import { allTranslations } from '@/i18n';

const SRC = join(__dirname, '..', 'src');

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sources(full);
    return /\.tsx?$/.test(name) ? [full] : [];
  });
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface Uses {
  literals: ReadonlySet<string>;
  patterns: readonly RegExp[];
}

function usesOf(files: readonly string[]): Uses {
  const literals = new Set<string>();
  const patterns = new Set<string>();
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node)) literals.add(node.text);
    if (ts.isTemplateExpression(node)) {
      const parts = [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
      const key = parts.every((part) => /^[\w.@+-]*$/.test(part)) && parts.join('').includes('.');
      if (key && /[a-z]/i.test(parts.join(''))) patterns.add(`^${parts.map(escaped).join('.+')}$`);
    }
    ts.forEachChild(node, visit);
  };
  for (const file of files) visit(ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS));
  return { literals, patterns: [...patterns].map((pattern) => new RegExp(pattern)) };
}

function unused(keys: readonly string[], { literals, patterns }: Uses): string[] {
  return keys.filter((key) => !literals.has(key) && !patterns.some((pattern) => pattern.test(key)));
}

describe('translation keys', () => {
  const uses = usesOf(sources(SRC));

  it.each(['en', 'nl'] as const)('are all used by the app (%s)', (language) => {
    expect(unused(Object.keys(allTranslations[language]), uses)).toEqual([]);
  });

  it('flags a key nothing refers to', () => {
    expect(unused(['tabs.today', 'made.up.key'], uses)).toEqual(['made.up.key']);
  });
});
