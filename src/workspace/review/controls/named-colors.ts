// The named colors of a page, such as `primary` or `quest-coral`. A choice records `var(--primary)`, so the color
// follows the theme, also in dark mode.
import { Schema } from 'effect';
import { colorOf } from './css';

export const NamedColor = Schema.Struct({ name: Schema.String, hex: Schema.String });
export type NamedColor = typeof NamedColor.Type;

/** The colors that apply to the element. The variant's own colors come first, then those of the page root. */
export function namedColors(element: Element): NamedColor[] {
  const read = (node: Element) => new Map([...node.computedStyleMap()]
    // Tailwind repeats the theme as `--color-…`.
    .filter(([name]) => name.startsWith('--') && !/^--(color|tw)-/.test(name)).map(([name, [value]]) => [name, String(value).trim()]));
  const root = read(element.ownerDocument.documentElement);
  const colors = [...read(element)].flatMap(([name, value]) => {
    const color = colorOf(value);
    return color?.alpha === 1 ? [{ name: name.slice(2), hex: color.hex, own: root.get(name) !== value }] : [];
  });
  return [...colors.filter(color => color.own), ...colors.filter(color => !color.own)].map(({ name, hex }) => ({ name, hex }));
}

export const colorValue = (name: string) => `var(--${name})`;

/** The hex value of a computed or chosen color, and the name of a chosen theme color. */
export function resolveColor(value: string, colors: readonly NamedColor[]) {
  const named = colors.find(color => colorValue(color.name) === value);
  return { name: named?.name ?? null, hex: named?.hex ?? colorOf(value)?.hex ?? null };
}
