import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { compute } from '../../src/compute.ts';
import { normProject } from '../../src/normalize.ts';
import { emptyProject, sampleProject } from '../../src/sample.ts';

describe('sample projects', () => {
  it('LPP-T-SMP-001 the sample project survives normalization unchanged and computes', () => {
    const p = sampleProject();
    const n = normProject(JSON.parse(JSON.stringify(p)));
    expect(n?.views.map((v) => v.runs.length)).toEqual(p.views.map((v) => v.runs.length));
    expect(compute(p).ctrls.length).toBeGreaterThan(0);
  });

  it('LPP-T-SMP-002 the empty project is valid and has no LEDs', () => {
    const p = emptyProject();
    expect(normProject(JSON.parse(JSON.stringify(p)))).not.toBeNull();
    expect(compute(p).ctrls.every((c) => c.leds === 0)).toBe(true);
  });
});

describe('test catalog', () => {
  it('LPP-T-CAT-001 every test title carries a unique stable LPP-T id', () => {
    const dir = dirname(fileURLToPath(import.meta.url));
    const ids: string[] = [];
    let titled = 0;
    for (const f of readdirSync(dir).filter((x) => x.endsWith('.test.ts'))) {
      for (const m of readFileSync(join(dir, f), 'utf8').matchAll(/\bit\(\s*'([^']*)'/g)) {
        titled++;
        const id = /^(LPP-T-[A-Z]+-\d{3}) /.exec(m[1] ?? '')?.[1];
        expect(id, `${f}: "${m[1]}" has no LPP-T id`).toBeDefined();
        if (id) ids.push(id);
      }
    }
    expect(titled).toBeGreaterThan(50);
    const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
    expect(dup).toEqual([]);
  });
});
