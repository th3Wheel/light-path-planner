import { describe, expect, it } from 'vitest';
import { dist, esc, fmt, toText, uid } from '../../src/util.ts';

describe('util', () => {
  it('LPP-T-UTIL-001 esc replaces the five HTML metacharacters', () => {
    expect(esc(`<a href="x" onclick='y'>&</a>`)).toBe(
      '&lt;a href=&quot;x&quot; onclick=&#39;y&#39;&gt;&amp;&lt;/a&gt;',
    );
  });

  it('LPP-T-UTIL-002 esc leaves no angle bracket or quote in hostile text', () => {
    const out = esc('"><img src=x onerror=alert(1)><script>alert(2)</script>');
    expect(out).not.toMatch(/[<>"']/);
  });

  it('LPP-T-UTIL-003 esc turns null, undefined and numbers into text', () => {
    expect(esc(null)).toBe('');
    expect(esc(undefined)).toBe('');
    expect(esc(0)).toBe('0');
    expect(esc(12.5)).toBe('12.5');
  });

  it('LPP-T-UTIL-004 fmt shows a dash for missing or non-finite numbers', () => {
    for (const x of [null, undefined, NaN, Infinity, -Infinity]) expect(fmt(x)).toBe('–');
  });

  it('LPP-T-UTIL-005 fmt rounds to the requested decimals', () => {
    expect(fmt(3)).toBe('3');
    expect(fmt(12.345, 2)).toMatch(/^12[.,]35$|^12[.,]34$/);
    expect(fmt(2, 1)).toMatch(/^2[.,]0$/);
  });

  it('LPP-T-UTIL-006 dist is the Euclidean distance', () => {
    expect(dist([0, 0], [3, 4])).toBe(5);
    expect(dist([1, 1], [1, 1])).toBe(0);
  });

  it('LPP-T-UTIL-007 toText coerces any value to text without throwing', () => {
    expect(toText({})).toBe('[object Object]');
  });

  it('LPP-T-UTIL-008 uid makes distinct, non-empty ids', () => {
    const ids = Array.from({ length: 100 }, () => uid());
    expect(ids.every((id) => /^[a-z0-9]+$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(100);
  });
});
