interface TextTree {
  readonly children: readonly (TextTree | string)[];
}

const RAW_SCALE = /\bof 21\b|\bvan 21\b|\/\s?21\b|\b0\s?[–-]\s?21\b/;
const NUMBER = /\d+(?:[.,]\d+)?/g;

export function textOf(node: TextTree): string {
  return node.children.map((child) => (typeof child === 'string' ? child : textOf(child))).join(' ');
}

export function treeText(tree: TextTree | readonly TextTree[] | null): string {
  if (tree === null) return '';
  return 'children' in tree ? textOf(tree) : tree.map(textOf).join(' ');
}

export function expectNoRawLoadScale(texts: readonly string[]): void {
  for (const text of texts) expect(text).not.toMatch(RAW_SCALE);
}

export function expectLoadOnDisplayScale(text: string): void {
  expect(text).not.toMatch(RAW_SCALE);
  for (const value of text.match(NUMBER) ?? []) {
    expect(value).toMatch(/^\d+$/);
    expect(Number(value)).toBeLessThanOrEqual(100);
  }
}
