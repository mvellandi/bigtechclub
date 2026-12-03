// The board's one allowed source edit (product/architecture-principles.md in the plans repository): replace an
// element's text when it matches exactly one string literal in the app source, in a file that the scope owns.
// "this" owns the files of the variant's directory. "all" owns the shared files outside every variant directory.
// A shared text in a copy file (src/pages/copy.ts) is also open to "this": Save adds the key to the variant's copy.ts.
import { existsSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join, relative, sep } from 'node:path';
import { QueueError } from './protocol.ts';

const extensions = ['.ts', '.json'];

function sourceFiles(directory: string, found: string[] = []) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'workspace') sourceFiles(path, found);
    } else if (extensions.some(extension => entry.name.endsWith(extension))) {
      found.push(path);
    }
  }
  return found;
}

/** The ways a string literal can spell the text: single quotes, double quotes, or a template without expressions. */
function spellings(text: string) {
  const escape = (quote: string) => quote + text.replace(/\\/g, '\\\\').replace(new RegExp(quote, 'g'), '\\' + quote).replace(/\n/g, '\\n') + quote;
  return [
    { quote: "'", literal: escape("'") },
    { quote: '"', literal: JSON.stringify(text) },
    ...(text.includes('${') ? [] : [{ quote: '`', literal: escape('`') }]),
  ];
}

function spell(text: string, quote: string) {
  return spellings(text).find(entry => entry.quote === quote)!.literal;
}

const count = (source: string, part: string) => source.split(part).length - 1;

type Edit = { variant: string; variants: 'this' | 'all'; before: string; after: string };

/** Writes the edit. Returns the changed file, relative to the root. */
export function saveText(root: string, edit: Edit) {
  const plan = planText(root, edit);
  write(plan.file, plan.content);
  return plan.path;
}

/** Finds where the edit applies and the file's new content, without writing. Throws when it cannot apply. */
export function planText(root: string, edit: Edit): { file: string; path: string; content: string } {
  const src = join(root, 'src');
  const matches = sourceFiles(src).flatMap(file => {
    const source = readFileSync(file, 'utf8');
    return spellings(edit.before).flatMap(({ quote, literal }) =>
      Array.from({ length: count(source, literal) }, () => ({ file, source, quote, literal })));
  });
  const where = (file: string) => relative(root, file);
  if (matches.length === 0) throw new QueueError(`"${edit.before}" is not a string literal in src/. Use Request change.`, 409);
  if (matches.length > 1) {
    const files = [...new Set(matches.map(match => where(match.file)))].join(', ');
    throw new QueueError(`"${edit.before}" occurs ${matches.length} times (${files}). Use Request change.`, 409);
  }
  const [match] = matches;
  const parts = relative(src, match.file).split(sep);
  const variantDirectory = parts[1] === 'variants' ? parts[2] : null;
  if (edit.variants === 'this' && variantDirectory === null && basename(match.file) === 'copy.ts') {
    return planCopyOverride(root, match, edit);
  }
  if (edit.variants === 'this' && variantDirectory !== edit.variant) {
    throw new QueueError(`The text is in ${where(match.file)}, which other variants share. Use Request change, or choose All variants.`, 409);
  }
  if (edit.variants === 'all' && variantDirectory !== null) {
    throw new QueueError(`The text is in ${where(match.file)}, which belongs to one variant. Choose This variant.`, 409);
  }
  return { file: match.file, path: where(match.file), content: match.source.replace(match.literal, () => spell(edit.after, match.quote)) };
}

function write(file: string, content: string) {
  const temporary = `${file}.${process.pid}.tmp`;
  writeFileSync(temporary, content);
  renameSync(temporary, file);
}

const overridesStart = 'export const copy: CopyOverrides = {\n';

/** Adds the default text's key, with the new text, to the variant's copy.ts. */
function planCopyOverride(root: string, match: { file: string; source: string; literal: string }, edit: { variant: string; after: string }) {
  const key = /(\w+):\s*$/.exec(match.source.slice(0, match.source.indexOf(match.literal)))?.[1];
  if (!key) throw new QueueError(`The text in ${relative(root, match.file)} has no key. Use Request change.`, 409);
  const src = join(root, 'src');
  const file = readdirSync(src).map(app => join(src, app, 'variants', edit.variant, 'copy.ts')).find(path => existsSync(path));
  if (!file) throw new QueueError(`The variant ${edit.variant} has no copy.ts. Use Request change.`, 409);
  const source = readFileSync(file, 'utf8');
  if (new RegExp(`\\b${key}:`).test(source) || !source.includes(overridesStart)) {
    throw new QueueError(`${relative(root, file)} cannot take the key ${key}. Use Request change.`, 409);
  }
  return { file, path: relative(root, file), content: source.replace(overridesStart, () => `${overridesStart}  ${key}: ${spell(edit.after, "'")},\n`) };
}
