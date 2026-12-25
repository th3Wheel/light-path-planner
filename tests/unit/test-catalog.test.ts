import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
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
const TEST_MODIFIERS = new Set([
  'only',
  'skip',
  'fixme',
  'fail',
  'todo',
  'concurrent',
  'sequential',
  'fails',
]);
const TEST_FACTORIES = new Set(['each', 'for', 'skipIf', 'runIf']);

function isTestCallee(callee: ts.Expression): boolean {
  if (ts.isIdentifier(callee)) return callee.text === 'test' || callee.text === 'it';
  if (ts.isPropertyAccessExpression(callee)) {
    return TEST_MODIFIERS.has(callee.name.text) && isTestCallee(callee.expression);
  }
  if (ts.isCallExpression(callee) || ts.isTaggedTemplateExpression(callee)) {
    const factory = ts.isCallExpression(callee) ? callee.expression : callee.tag;
    return (
      ts.isPropertyAccessExpression(factory) &&
      TEST_FACTORIES.has(factory.name.text) &&
      isTestCallee(factory.expression)
    );
  }
  return false;
}

function testTitles(src: string): string[] {
  const source = ts.createSourceFile('test.ts', src, ts.ScriptTarget.Latest, true);
  const titles: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && isTestCallee(node.expression)) {
      const title = node.arguments[0];
      const callback = node.arguments.some(
        (arg) => ts.isArrowFunction(arg) || ts.isFunctionExpression(arg),
      );
      const lastArg = node.arguments.at(-1);
      if (
        title &&
        (ts.isStringLiteralLike(title) ||
          callback ||
          (node.arguments.length > 1 && lastArg && !ts.isStringLiteralLike(lastArg)))
      ) {
        titles.push(ts.isStringLiteralLike(title) ? title.text : '<non-literal title>');
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(source);
  return titles;
}

function requireE2eTestId(title: string, file: string): void {
  expect(
    /\[(LPP-(?:E2E|REG)-\d{3})\]/.test(title),
    `E2E test in ${file} is missing a stable test ID: ${title}`,
  ).toBe(true);
}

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

  it('extracts actual test titles and rejects missing IDs in modified declarations', () => {
    const titles = testTitles(`
      // test('[LPP-E2E-001] commented out', () => {});
      /* it('[LPP-REG-001] also commented out', () => {}); */
      const example = "test('[LPP-E2E-002] not a declaration', () => {})";
      test.describe('suite', () => {
        test.skip(isMobile);
        test.fixme(isMobile, 'not supported');
        test.skip('journey without an ID', () => {});
        test.only('[LPP-E2E-003] real test', () => {});
        it.skip(\`[LPP-REG-002] real regression\`, () => {});
        test.each([1])('[LPP-E2E-004] parameterized', () => {});
        it.skipIf(condition)('[LPP-REG-003] conditional', () => {});
        test.each\`value\${1}\`('[LPP-E2E-005] table', () => {});
        test.skipIf(condition)('conditional without an ID', () => {});
        test(name, runBody);
      });
    `);
    expect(titles).toEqual([
      'journey without an ID',
      '[LPP-E2E-003] real test',
      '[LPP-REG-002] real regression',
      '[LPP-E2E-004] parameterized',
      '[LPP-REG-003] conditional',
      '[LPP-E2E-005] table',
      'conditional without an ID',
      '<non-literal title>',
    ]);
    expect(() => requireE2eTestId(titles[0], 'fixture.spec.ts')).toThrow(
      'missing a stable test ID',
    );
    expect(() => requireE2eTestId(titles[1], 'fixture.spec.ts')).not.toThrow();
    expect(() => requireE2eTestId(titles[6], 'fixture.spec.ts')).toThrow(
      'missing a stable test ID',
    );
    expect(() => requireE2eTestId(titles[7], 'fixture.spec.ts')).toThrow(
      'missing a stable test ID',
    );
  });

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

      for (const title of testTitles(src)) {
        for (const m of title.matchAll(TEST_ID_RE)) {
          const id = m[1];
          const list = foundInCode.get(id) ?? [];
          list.push(rel);
          foundInCode.set(id, list);
        }

        // Every Playwright E2E test must carry a stable test ID.
        if (rel.startsWith('tests/e2e/') && rel.endsWith('.spec.ts')) {
          requireE2eTestId(title, rel);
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
