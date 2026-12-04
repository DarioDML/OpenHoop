import { parseNotes } from '@/lib/updates/notesBlocks';

describe('parseNotes', () => {
  it('reads headings, bullets, bold text and https links', () => {
    expect(parseNotes('### New\n\n- **Body age:** text [docs](https://github.com/x)')).toEqual([
      { kind: 'heading', text: [{ text: 'New', bold: false, href: null }] },
      {
        kind: 'bullet',
        text: [
          { text: 'Body age:', bold: true, href: null },
          { text: ' text ', bold: false, href: null },
          { text: 'docs', bold: false, href: 'https://github.com/x' },
        ],
      },
    ]);
  });

  it('joins wrapped lines into one paragraph and splits on blank lines', () => {
    expect(parseNotes('First line\nsecond line\n\nNext')).toEqual([
      { kind: 'paragraph', text: [{ text: 'First line second line', bold: false, href: null }] },
      { kind: 'paragraph', text: [{ text: 'Next', bold: false, href: null }] },
    ]);
  });

  it('keeps a link that is not https as plain text', () => {
    expect(parseNotes('[x](javascript:alert(1)) and [y](http://example.com)')).toEqual([
      { kind: 'paragraph', text: [{ text: 'x and y', bold: false, href: null }] },
    ]);
  });

  it('shows raw HTML as literal text', () => {
    expect(parseNotes('<img src=x onerror=alert(1)>')).toEqual([
      { kind: 'paragraph', text: [{ text: '<img src=x onerror=alert(1)>', bold: false, href: null }] },
    ]);
  });

  it('accepts * bullets and #, ## headings and returns nothing for empty notes', () => {
    expect(parseNotes('# A\n## B\n* c').map((b) => b.kind)).toEqual(['heading', 'heading', 'bullet']);
    expect(parseNotes('  \n')).toEqual([]);
  });
});
