import { describe, expect, it } from 'vitest';
import { dist, esc, fmt, toText, uid } from '../../src/util.ts';

describe('util', () => {
  it('escapes every HTML-special character', () => {
    expect(esc(`<a href="x" title='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('escapes null and undefined to an empty string', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
  });

  it('coerces non-strings to text without throwing', () => {
    expect(esc(0)).toBe('0');
    expect(toText({})).toBe('[object Object]');
  });

  it('measures the distance between two points', () => {
    expect(dist([1, 1], [4, 5])).toBe(5);
  });

  it('formats numbers with a fixed number of decimals', () => {
    expect(fmt(2)).toBe((2).toLocaleString());
    expect(fmt(1.25, 1)).toBe(
      (1.25).toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    );
  });

  it('shows a dash for missing or non-finite numbers', () => {
    for (const x of [null, undefined, NaN, Infinity]) expect(fmt(x)).toBe('–');
  });

  it('makes distinct, non-empty ids', () => {
    const ids = Array.from({ length: 100 }, () => uid());
    expect(ids.every((id) => /^[a-z0-9]+$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(100);
  });
});
