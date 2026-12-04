export interface Inline {
  text: string;
  bold: boolean;
  href: string | null;
}

export type NotesBlock = { kind: 'heading'; text: Inline[] } | { kind: 'bullet'; text: Inline[] } | { kind: 'paragraph'; text: Inline[] };

const HEADING = /^#{1,6}\s+(.*)$/;
const BULLET = /^[-*]\s+(.*)$/;
const TOKEN = /\*\*(.+?)\*\*|\[([^\]]+)\]\(([^()\s]+(?:\([^()\s]*\)[^()\s]*)?)\)/g;

function push(out: Inline[], piece: Inline): void {
  if (piece.text === '') return;
  const last = out.at(-1);
  if (last !== undefined && last.bold === piece.bold && last.href === null && piece.href === null) last.text += piece.text;
  else out.push(piece);
}

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index;
    push(out, { text: text.slice(at, index), bold: false, href: null });
    if (match[1] !== undefined) {
      push(out, { text: match[1], bold: true, href: null });
    } else {
      const label = match[2] ?? '';
      const href = match[3] ?? '';
      push(out, { text: label, bold: false, href: href.startsWith('https://') ? href : null });
    }
    at = index + match[0].length;
  }
  push(out, { text: text.slice(at), bold: false, href: null });
  return out;
}

export function parseNotes(markdown: string): NotesBlock[] {
  const blocks: NotesBlock[] = [];
  let paragraph: string[] = [];
  const flush = (): void => {
    if (paragraph.length > 0) blocks.push({ kind: 'paragraph', text: parseInline(paragraph.join(' ')) });
    paragraph = [];
  };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim();
    const heading = HEADING.exec(line);
    const bullet = BULLET.exec(line);
    if (line === '') {
      flush();
    } else if (heading !== null) {
      flush();
      blocks.push({ kind: 'heading', text: parseInline(heading[1] ?? '') });
    } else if (bullet !== null) {
      flush();
      blocks.push({ kind: 'bullet', text: parseInline(bullet[1] ?? '') });
    } else {
      paragraph.push(line);
    }
  }
  flush();
  return blocks;
}
