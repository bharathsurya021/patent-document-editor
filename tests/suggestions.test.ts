// @vitest-environment jsdom
import { Editor, type JSONContent } from '@tiptap/core';
import { afterEach, describe, expect, it } from 'vitest';
import { createExtensions } from '@/editor/extensions';
import { buildSuggestions, collectContext } from '@/editor/suggestions/context';
import { applyHunks, diffInline } from '@/editor/suggestions/diff';
import { getAnchors, getSuggestions, SuggestionExtension, type EngineEvent } from '@/editor/suggestions/extension';
import { parseInline, serializeInline } from '@/editor/suggestions/inlineMarkdown';
import type { AiEdit } from '@/editor/types';

let editor: Editor;
let events: EngineEvent[] = [];
afterEach(() => editor?.destroy());

const t = (text: string, ...marks: string[]): JSONContent => ({
  type: 'text', text, ...(marks.length ? { marks: marks.map((type) => ({ type })) } : {}),
});
const p = (...content: JSONContent[]): JSONContent => ({ type: 'paragraph', content });
const li = (...content: JSONContent[]): JSONContent => ({ type: 'listItem', content });

function create(...content: JSONContent[]) {
  events = [];
  const extensions = createExtensions().map((extension) =>
    extension.name === 'aiSuggestions'
      ? SuggestionExtension.configure({ onEvent: (event) => events.push(event) })
      : extension,
  );
  editor = new Editor({ extensions, content: { type: 'doc', content } });
  return editor;
}

const meta = { instruction: 'x', groupId: 'g', author: 'Test', mock: true, createdAt: '2026-01-01T00:00:00Z' };

function suggest(edits: AiEdit[], scope: 'document' | 'selection' = 'document') {
  const { anchors, blocks } = collectContext(editor.state, scope);
  editor.commands.openAiRequest('r', anchors);
  const built = buildSuggestions(editor.state.doc, getAnchors(editor.state, 'r'), edits, meta);
  editor.commands.addSuggestions(built.suggestions, 'r');
  return { ...built, blocks };
}
const ids = () => getSuggestions(editor.state).map((s) => s.id);
const replace = (blockId: string, text: string): AiEdit => ({ op: 'replace', blockId, text });

describe('inline markdown', () => {
  const cases: Array<[string, JSONContent[]]> = [
    ['marks', [t('a '), t('bold', 'bold'), t(' and '), t('it', 'italic'), t(' '), t('both', 'bold', 'italic')]],
    ['literal characters', [t('2 * 3 [x] $5 ~~ ` \\ <u> **')]],
    ['math and break', [t('Q '), { type: 'inlineMath', attrs: { latex: 'a^2 * b' } }, { type: 'hardBreak' }, t('z')]],
    ['link', [{ type: 'text', text: 'site', marks: [{ type: 'link', attrs: { href: 'https://e.com/a_(b)' } }] }]],
    ['code', [t('x*`y\\', 'code')]],
    ['nested', [t('a', 'bold'), t('b', 'bold', 'italic'), t('c', 'bold')]],
    ['nested end', [t('a ', 'bold'), t('b', 'bold', 'italic')]],
    ['nested start', [t('b', 'bold', 'italic'), t(' c', 'bold')]],
    ['underline and strike', [t('u', 'underline'), t('s', 'strike')]],
    ['scripts', [t('H'), t('2', 'subscript'), t('O at 10'), t('−3', 'bold', 'superscript'), t(' m')]],
  ];
  it.each(cases)('round-trips %s', (_name, content) => {
    create(p(...content));
    const before = editor.state.doc.firstChild!.content;
    const source = serializeInline(before);
    expect(parseInline(source, editor.schema).toJSON(), source).toEqual(before.toJSON());
  });
  it('keeps unbalanced delimiters and money literal, and drops unsafe links', () => {
    create(p());
    const text = (s: string) => parseInline(s, editor.schema);
    expect(text('a * b ** c').textBetween(0, 10)).toBe('a * b ** c');
    expect(text('$5 and $10').toJSON()).toEqual([t('$5 and $10')]);
    expect(text('a <sup> b').toJSON()).toEqual([t('a <sup> b')]);
    expect(text('[x](javascript:alert)').toJSON()).toEqual([t('x')]);
  });
});

describe('word diff', () => {
  it('reports only changed words and rebuilds the target', () => {
    create(p(t('The quick brown fox jumps over the dog')));
    const before = editor.state.doc.firstChild!.content;
    const after = parseInline('The quick red fox jumps over the lazy dog', editor.schema);
    const hunks = diffInline(before, after);
    expect(hunks.map((h) => [before.textBetween(h.from, h.to), h.insert.textBetween(0, h.insert.size)])).toEqual([
      ['brown', 'red'],
      ['', ' lazy'],
    ]);
    expect(applyHunks(before, hunks).textBetween(0, 41)).toBe('The quick red fox jumps over the lazy dog');
  });
});

describe('suggestions', () => {
  it('never puts suggested text in the document until accepted', () => {
    create(p(t('Hello old world')));
    const before = editor.getJSON();
    suggest([replace('b1', 'Hello new world')]);
    expect(ids()).toHaveLength(1);
    expect(editor.getJSON()).toEqual(before);
    expect(editor.view.dom.querySelector('.aie-ins')?.textContent).toBe('new');
    expect(editor.view.dom.querySelector('.aie-del')?.textContent).toBe('old');
    editor.commands.acceptSuggestions([ids()[0]]);
    expect(editor.getText()).toBe('Hello new world');
    expect(events.map((e) => e.type)).toEqual(['added', 'accepted']);
  });

  it('keeps the original on reject', () => {
    create(p(t('Hello old world')));
    const before = editor.getJSON();
    suggest([replace('b1', 'Hello new world')]);
    editor.commands.rejectSuggestions('all');
    expect(editor.getJSON()).toEqual(before);
    expect(ids()).toEqual([]);
    expect(events.at(-1)?.type).toBe('rejected');
  });

  it('keeps formatting of unchanged words', () => {
    create(p(t('Keep '), t('this bold', 'bold'), t(' change me')));
    suggest([replace('b1', 'Keep **this bold** alter me')]);
    editor.commands.acceptSuggestions('all');
    expect(editor.getJSON().content![0].content).toEqual([t('Keep '), t('this bold', 'bold'), t(' alter me')]);
  });

  it('replaces only the selected part of a paragraph', () => {
    create(p(t('one two three four')));
    editor.commands.setTextSelection({ from: 5, to: 14 });
    const { blocks } = suggest([replace('b1', '2 3')], 'selection');
    expect(blocks[0].text).toBe('two three');
    editor.commands.acceptSuggestions('all');
    expect(editor.getText()).toBe('one 2 3 four');
  });

  it('follows edits elsewhere and goes outdated when its own text changes', () => {
    create(p(t('First')), p(t('Hello old world')));
    suggest([replace('b2', 'Hello new world')]);
    editor.commands.insertContentAt(1, 'Very ');
    editor.commands.acceptSuggestions('all');
    expect(editor.getText()).toBe('Very First\n\nHello new world');

    suggest([replace('b1', 'Very Last')]);
    editor.commands.insertContentAt(8, 'xx');
    expect(editor.commands.acceptSuggestions('all')).toBe(false);
    expect(ids()).toHaveLength(1);
    expect(editor.getText()).toContain('Fixxrst');
  });

  it('skips edits for text changed while the request ran', () => {
    create(p(t('Hello')));
    editor.commands.openAiRequest('r', collectContext(editor.state, 'document').anchors);
    editor.commands.insertContentAt(3, 'zz');
    const built = buildSuggestions(editor.state.doc, getAnchors(editor.state, 'r'), [replace('b1', 'Bye')], meta);
    expect(built).toEqual({ suggestions: [], skipped: 1 });
  });

  it('inserts and deletes list items so numbering follows', () => {
    create({ type: 'orderedList', content: [li(p(t('a'))), li(p(t('b'))), li(p(t('c')))] });
    suggest([
      { op: 'insert_after', blockId: 'b1', blockType: 'paragraph', text: 'a2' },
      { op: 'insert_after', blockId: 'b1', blockType: 'paragraph', text: 'a3' },
      { op: 'delete', blockId: 'b2' },
    ]);
    // Accept the later insertion first: order must hold.
    editor.commands.acceptSuggestions([ids()[1]]);
    editor.commands.acceptSuggestions([ids()[0]]);
    editor.commands.acceptSuggestions('all');
    const items = (editor.getJSON() as JSONContent).content![0].content!.map((item: JSONContent) => item.content![0].content![0].text);
    expect(items).toEqual(['a', 'a2', 'a3', 'c']);
  });

  it('removes a list when all of its items are deleted, and never empties the document', () => {
    create({ type: 'orderedList', content: [li(p(t('a'))), li(p(t('b')))] }, p(t('end')));
    suggest([{ op: 'delete', blockId: 'b1' }, { op: 'delete', blockId: 'b2' }, { op: 'delete', blockId: 'b3' }]);
    editor.commands.acceptSuggestions('all');
    editor.state.doc.check();
    expect(editor.getText().trim()).toBe('');
    expect(editor.getJSON().content!.every((n: JSONContent) => n.type === 'paragraph')).toBe(true);
  });

  it('turns extra paragraphs into separate insertions and can write into an empty document', () => {
    create(p());
    suggest([replace('b1', 'One\n\nTwo')]);
    expect(getSuggestions(editor.state).map((s) => s.kind)).toEqual(['insert', 'insert']);
    editor.commands.acceptSuggestions('all');
    expect(editor.getText().trim()).toBe('One\n\nTwo');
  });

  it('restores a suggestion on undo and resolves it again on redo', () => {
    create(p(t('Hello old world')), p(t('Other text here')));
    suggest([replace('b1', 'Hello new world'), replace('b2', 'Other words here')]);
    const [first, second] = ids();
    editor.commands.acceptSuggestions([first]);
    editor.commands.rejectSuggestions([second]);
    editor.commands.undo();
    expect(editor.getText()).toContain('old');
    expect(ids()).toEqual([first]);
    editor.commands.redo();
    expect(editor.getText()).toContain('new');
    expect(ids()).toEqual([]);
  });

  it('discards suggestions whose text is deleted or superseded', () => {
    create(p(t('Hello old world')), p(t('keep')));
    suggest([replace('b1', 'Hello new world')]);
    suggest([replace('b1', 'Hello brave world')]);
    expect(ids()).toHaveLength(1);
    editor.commands.deleteRange({ from: 0, to: 17 });
    expect(ids()).toEqual([]);
    expect(events.map((e) => e.type)).toEqual(['added', 'discarded', 'added', 'discarded']);
  });

  it('survives a JSON round trip with the document', () => {
    create(p(t('Hello old world')));
    suggest([replace('b1', 'Hello new world')]);
    const saved = JSON.parse(JSON.stringify({ doc: editor.getJSON(), s: getSuggestions(editor.state) }));
    editor.destroy();
    create(...saved.doc.content);
    editor.commands.loadSuggestions(saved.s);
    editor.commands.acceptSuggestions('all');
    expect(editor.getText()).toBe('Hello new world');
  });
});
