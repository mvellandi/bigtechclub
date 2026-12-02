// The board's one allowed source edit (product/architecture-principles.md in the plans repository): replace an
// element's text when it matches exactly one string literal in the app source, in a file that the scope owns.
// "this" owns the files of the variant's directory. "all" owns the shared files outside every variant directory.
import { readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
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

export function saveText(root: string, edit: { variant: string; variants: 'this' | 'all'; before: string; after: string }) {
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
  if (edit.variants === 'this' && variantDirectory !== edit.variant) {
    throw new QueueError(`The text is in ${where(match.file)}, which other variants share. Use Request change, or choose All variants.`, 409);
  }
  if (edit.variants === 'all' && variantDirectory !== null) {
    throw new QueueError(`The text is in ${where(match.file)}, which belongs to one variant. Choose This variant.`, 409);
  }
  const next = match.source.replace(match.literal, () => spell(edit.after, match.quote));
  const temporary = `${match.file}.${process.pid}.tmp`;
  writeFileSync(temporary, next);
  renameSync(temporary, match.file);
  return where(match.file);
}
