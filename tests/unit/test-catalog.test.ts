import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

interface CatalogEntry {
  id: string;
  kind: 'e2e' | 'regression';
  file: string;
  title: string;
}

interface Catalog {
  tests: CatalogEntry[];
}

const ROOT = path.resolve(import.meta.dirname, '../..');
const CATALOG_PATH = path.join(ROOT, 'tests/test-ids.json');
const ID_RE = /^LPP-(E2E|REG)-\d{3}$/;
const TEST_ID_RE = /\[(LPP-(?:E2E|REG)-\d{3})\]/g;
const E2E_TEST_DECL_RE = /\btest\(\s*(['"`])([\s\S]*?)\1/g;

function walkFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else if (entry.name.endsWith('.ts')) out.push(full);
  }
  return out;
}

describe('test ID catalog', () => {
  const catalog = JSON.parse(fs.readFileSync(CATALOG_PATH, 'utf8')) as Catalog;

  it('has valid, unique IDs pointing to existing test files', () => {
    const seen = new Set<string>();
    for (const entry of catalog.tests) {
      expect(entry.id, `Invalid ID format: ${entry.id}`).toMatch(ID_RE);
      expect(seen.has(entry.id), `Duplicate ID in catalog: ${entry.id}`).toBe(false);
      seen.add(entry.id);
      const abs = path.join(ROOT, entry.file);
      expect(fs.existsSync(abs), `Catalog file does not exist: ${entry.file}`).toBe(true);
    }
  });

  it('matches every ID used in test files with no duplicates, missing, or unregistered IDs', () => {
    const testFiles = [
      ...walkFiles(path.join(ROOT, 'tests/unit')),
      ...walkFiles(path.join(ROOT, 'tests/e2e')),
    ].filter((f) => path.basename(f) !== 'test-catalog.test.ts');

    const foundInCode = new Map<string, string[]>();

    for (const file of testFiles) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const src = fs.readFileSync(file, 'utf8');

      for (const m of src.matchAll(TEST_ID_RE)) {
        const id = m[1];
        const list = foundInCode.get(id) ?? [];
        list.push(rel);
        foundInCode.set(id, list);
      }

      // Every Playwright E2E test must carry a stable test ID.
      if (rel.startsWith('tests/e2e/') && rel.endsWith('.spec.ts')) {
        for (const m of src.matchAll(E2E_TEST_DECL_RE)) {
          const title = m[2];
          expect(
            /\[(LPP-(?:E2E|REG)-\d{3})\]/.test(title),
            `E2E test in ${rel} is missing a stable test ID: ${title}`,
          ).toBe(true);
        }
      }
    }

    // No duplicate IDs across test files
    for (const [id, files] of foundInCode) {
      expect(files.length, `Test ID ${id} is duplicated in: ${files.join(', ')}`).toBe(1);
    }

    const catalogById = new Map(catalog.tests.map((t) => [t.id, t]));

    // No unregistered IDs in code
    for (const [id, files] of foundInCode) {
      const entry = catalogById.get(id);
      expect(
        entry,
        `Test ID ${id} in ${files[0]} is missing from tests/test-ids.json`,
      ).toBeDefined();
      if (entry) {
        expect(files[0], `Test ID ${id} is in ${files[0]} but catalog lists ${entry.file}`).toBe(
          entry.file,
        );
      }
    }

    // No missing/orphaned IDs in catalog
    for (const entry of catalog.tests) {
      expect(
        foundInCode.has(entry.id),
        `Catalog ID ${entry.id} (${entry.file}) was not found in any test file`,
      ).toBe(true);
    }
  });
});
