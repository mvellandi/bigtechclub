import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { saveText } from '../../src/workspace/review/queue/text-source.ts';

const roots: string[] = [];
afterEach(() => roots.splice(0).forEach(root => rmSync(root, { recursive: true, force: true })));

function checkout(files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), 'text-source-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

test('Save replaces a unique literal in a shared file for all variants', () => {
  const root = checkout({ 'src/pages/program.ts': "h.h2('Session archive')", 'src/workspace/note.ts': "'Session archive'" });
  expect(saveText(root, { variant: 'field-quest', variants: 'all', before: 'Session archive', after: "Session's $& Archive" }))
    .toBe('src/pages/program.ts');
  expect(readFileSync(join(root, 'src/pages/program.ts'), 'utf8')).toBe("h.h2('Session\\'s $& Archive')");
});

test('Save refuses a shared file for one variant, a duplicate, and a missing literal', () => {
  const root = checkout({
    'src/pages/program.ts': "h.h2('Session archive'); h.p(\"Live\")",
    'src/data/fixtures/program.json': '{ "title": "Live" }',
    'src/club-web/variants/field-quest/home.ts': "h.h1('Field notes')",
  });
  const save = (before: string, variants: 'this' | 'all') => () => saveText(root, { variant: 'field-quest', variants, before, after: 'New' });
  expect(save('Session archive', 'this')).toThrow(/other variants share/);
  expect(save('Live', 'all')).toThrow(/occurs 2 times/);
  expect(save('Missing', 'all')).toThrow(/not a string literal/);
  expect(save('Field notes', 'all')).toThrow(/belongs to one variant/);
  expect(saveText(root, { variant: 'field-quest', variants: 'this', before: 'Field notes', after: 'Notes' })).toBe('src/club-web/variants/field-quest/home.ts');
});
