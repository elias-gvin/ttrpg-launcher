import { describe, expect, it } from 'vitest';
import { chatFromLog, historyBatches, logName, parseInput, safeExt, safeFileName, safeType, sizeText, upsert, validFile, validItem, viewFor, type ChatItem } from './chat';
import { roll } from './dice';

const item = (over: Partial<ChatItem>): ChatItem => ({ id: 'a:1', at: 1, from: 'ann', name: 'Ann', text: 'hi', ...over });

describe('what was typed', () => {
  it('reads messages, rolls and blind rolls', () => {
    expect(parseInput('  hello ')).toEqual({ kind: 'text', text: 'hello' });
    expect(parseInput('/r 2d6 + 1')).toEqual({ kind: 'roll', expr: '2d6+1', blind: false });
    expect(parseInput('/roll d20')).toEqual({ kind: 'roll', expr: 'd20', blind: false });
    expect(parseInput('/BR d20')).toEqual({ kind: 'roll', expr: 'd20', blind: true });
    expect(parseInput('   ').kind).toBe('empty');
    expect(parseInput('/r').kind).toBe('help');
    expect(parseInput('/dance now').kind).toBe('help');
    // A path or a fraction is a message, not a command.
    expect(parseInput('/home/me is the folder').kind).toBe('text');
  });
});

describe('who sees what', () => {
  it('a private message is for its two people only, not for the GM', () => {
    const m = item({ to: 'bob' });
    expect(viewFor(m, 'bob', 'gm')).toBe(m);
    expect(viewFor(m, 'ann', 'gm')).toBe(m);
    expect(viewFor(m, 'gm', 'gm')).toBeNull();
    expect(viewFor(m, 'eve', 'gm')).toBeNull();
  });
  it('a blind roll goes out without its numbers, except to the GM', () => {
    const m = item({ text: undefined, roll: { expr: 'd20', detail: '[7]', total: 7, blind: true } });
    expect(viewFor(m, 'gm', 'gm')).toBe(m);
    expect(viewFor(m, 'ann', 'gm')?.roll).toEqual({ blind: true, expr: 'd20' });
    expect(viewFor(m, 'bob', 'gm')?.roll).toEqual({ blind: true, expr: 'd20' });
  });
  it('a secret roll of the GM does not even say which dice', () => {
    const m = item({ from: 'gm', text: undefined, roll: { expr: 'd20+5', detail: '[7]+5', total: 12, blind: true } });
    expect(viewFor(m, 'ann', 'gm')?.roll).toEqual({ blind: true });
  });
  it('a revealed roll is shown in full', () => {
    const m = item({ text: undefined, roll: { expr: 'd20', detail: '[7]', total: 7, blind: true, revealed: true } });
    expect(viewFor(m, 'bob', 'gm')).toBe(m);
  });
});

describe('history batches', () => {
  it('budgets encoded bytes and omits direct messages and failed rolls before sending', () => {
    const lines = Array.from({ length: 20 }, (_, i) => item({ id: String(i), text: '界'.repeat(2000) }));
    const history = [item({ to: 'friend' }), ...lines, item({ error: true })];
    const batches = [...historyBatches(history, 'guest', 'gm')];
    expect(batches.flat()).toEqual(lines);
    for (const batch of batches) expect(new TextEncoder().encode(JSON.stringify(batch)).length).toBeLessThan(48_002);
  });
});

describe('the list', () => {
  it('keeps reveals when a stale history batch arrives', () => {
    const hidden = item({ roll: { blind: true } });
    const shown = item({ roll: { blind: true, revealed: true, total: 17 } });
    expect(upsert([shown], [hidden])).toEqual([shown]);
    expect(upsert([], [hidden, shown, hidden])).toEqual([shown]);
  });
  it('adds new messages in time order and replaces known ones', () => {
    let list = upsert([], [item({ id: 'b', at: 5 }), item({ id: 'a', at: 2 })]);
    expect(list.map((i) => i.id)).toEqual(['a', 'b']);
    list = upsert(list, [item({ id: 'a', at: 2, text: 'changed' })]);
    expect(list).toHaveLength(2);
    expect(list[0].text).toBe('changed');
  });
  it('refuses things that are not messages', () => {
    expect(validItem(item({}))).toBe(true);
    expect(validItem({ id: 'x', at: 1, from: 'a', name: 'A' })).toBe(false);
    expect(validItem(item({ text: 'x'.repeat(5000) }))).toBe(false);
    expect(validItem({ ...item({}), roll: 'd20' })).toBe(false);
  });
});

describe('the log', () => {
  it('gives the chat back, with reveals applied and broken lines skipped', () => {
    const blind = item({ id: 'r', at: 2, text: undefined, roll: { expr: 'd20', detail: '[7]', total: 7, blind: true } });
    const text = [
      JSON.stringify({ at: 'x', type: 'start', game: 'G' }),
      JSON.stringify({ at: 'x', type: 'chat', item: item({}) }),
      JSON.stringify({ at: 'x', type: 'chat', item: blind }),
      JSON.stringify({ at: 'x', type: 'reveal', id: 'r' }),
      '{"type":"chat","item":{"id":"half',
    ].join('\n');
    const list = chatFromLog(text);
    expect(list.map((i) => i.id)).toEqual(['a:1', 'r']);
    expect(list[1].roll?.revealed).toBe(true);
  });
  it('names the file after the start of the session', () => {
    const at = new Date(2026, 11, 17, 0, 5, 9).getTime();
    expect(logName(at)).toBe('2026-12-17_00-05-09.jsonl');
    expect(logName(at + 1)).toBe('2026-12-17_00-05-09.001.jsonl');
    expect(logName(at + 1, true)).toBe(logName(at));
  });
});

describe('dice', () => {
  it('rolls standard notation and shows each die', async () => {
    const r = await roll('2d6+1');
    expect(r.expr).toBe('2d6+1');
    expect(r.detail).toMatch(/^\[\d, \d\]\+1$/);
    expect(r.total).toBeGreaterThanOrEqual(3);
    expect(r.total).toBeLessThanOrEqual(13);
    expect((await roll('4d6kh3')).total).toBeLessThanOrEqual(18);
    expect((await roll('4dF')).total).toBeLessThanOrEqual(4);
  });
  it('says so when it cannot read the dice', async () => {
    await expect(roll('2d6+')).rejects.toThrow(/Could not read/);
    await expect(roll('100000d6')).rejects.toThrow(/too many/);
  });
});

describe('files (N4)', () => {
  it('file names lose folders, control and direction characters, and leading dots', () => {
    expect(safeFileName('C:\\Users\\me\\map.pdf')).toBe('map.pdf');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('.bashrc')).toBe('bashrc');
    expect(safeFileName('invoice\u202Efdp.exe')).toBe('invoicefdp.exe');
    expect(safeFileName('a\tb\nc  d.txt')).toBe('abc d.txt');
    expect(safeFileName('what?.txt')).toBe('what_.txt');
    expect(safeFileName('...')).toBe('file');
    expect(safeFileName('')).toBe('file');
  });

  it('a long name is cut to 120 characters and keeps its extension', () => {
    const name = safeFileName('x'.repeat(300) + '.docx');
    expect(name).toHaveLength(120);
    expect(name.endsWith('.docx')).toBe(true);
    expect(safeFileName(name)).toBe(name);
  });

  it('line separators and trailing dots or spaces go too, and a second pass changes nothing (review of N4)', () => {
    expect(safeFileName('a\u2028b\u2029c.txt')).toBe('abc.txt');
    expect(safeFileName('run.exe. . ')).toBe('run.exe');
    expect(safeFileName('notes.txt\u202E.')).toBe('notes.txt');
    const nasty = [
      '', ' ', '.', '. .', 'a.', ' . a . ', 'x\u2028', '\u2029.\u2029',
      '../..\\ .hidden. ', 'evil\u202Egpj.exe', 'a\u00a0\u00a0b. \u3000',
      'a'.repeat(119) + '.' + '.pdf', 'b'.repeat(118) + ' .' + 'c'.repeat(10),
      'd'.repeat(119) + '\u{1F600}' + 'e'.repeat(20), ' '.repeat(5) + 'f'.repeat(200) + '. ',
      'what?<>|*"name:.', 'tab\there\r\nnew.line',
    ];
    for (const raw of nasty) {
      const once = safeFileName(raw);
      expect(safeFileName(once), JSON.stringify(raw)).toBe(once);
      expect(once.length).toBeLessThanOrEqual(120);
      expect(once).not.toMatch(/^[.\s]|[.\s]$|[\u2028\u2029\u202a-\u202e]/);
      expect(validFile({ name: once, type: 'text/plain', bytes: 1 })).toBe(true);
    }
  });

  it('saved with a plain extension of its own name, else .bin', () => {
    expect(safeExt('Map.PDF')).toBe('pdf');
    expect(safeExt('archive.tar.gz')).toBe('gz');
    expect(safeExt('notes')).toBe('bin');
    expect(safeExt('weird.ex e')).toBe('bin');
  });

  it('types: plain ones kept, anything else becomes plain bytes', () => {
    expect(safeType('application/pdf')).toBe('application/pdf');
    expect(safeType('')).toBe('application/octet-stream');
    expect(safeType('text/html; charset=utf-8')).toBe('application/octet-stream');
  });

  it('a file in a chat item is checked like a picture', () => {
    const ok = { name: 'a.pdf', type: 'application/pdf', bytes: 10 };
    expect(validFile(ok)).toBe(true);
    expect(validFile({ ...ok, name: '../a.pdf' })).toBe(false);
    expect(validFile({ ...ok, bytes: 3_200_001 })).toBe(false);
    expect(validFile({ ...ok, bytes: 0 })).toBe(false);
    expect(validFile({ ...ok, type: 'text/html; x' })).toBe(false);
    expect(validFile({ ...ok, file: '../x' })).toBe(false);
    expect(validItem({ id: '1', at: 1, from: 'a', name: 'A', file: ok })).toBe(true);
    expect(sizeText(512)).toBe('512 B');
    expect(sizeText(12_345)).toBe('12 kB');
    expect(sizeText(1_400_000)).toBe('1.4 MB');
  });
});
