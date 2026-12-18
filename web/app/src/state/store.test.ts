import { describe, expect, it } from 'vitest';
import { parseJsonFile } from './store';

describe('parseJsonFile', () => {
  it('reads empty or whitespace-only text as not there yet', () => {
    expect(parseJsonFile('')).toBeNull();
    expect(parseJsonFile('  \n\t ')).toBeNull();
  });

  it('parses a normal object', () => {
    expect(parseJsonFile<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
  });

  it('throws on damaged text', () => {
    expect(() => parseJsonFile('{"a":')).toThrow();
  });
});
