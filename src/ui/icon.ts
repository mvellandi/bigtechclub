import type { Html } from '@effect/ui/html';
import type { IconNode } from 'lucide';

export function icon<Msg>(h: Html.H<Msg>, nodes: IconNode, { size = 24, fill = 'none', label }: {
  size?: number;
  fill?: string;
  label?: string;
} = {}) {
  return h.svg.class('lucide').attrs({
    viewBox: '0 0 24 24',
    width: String(size),
    height: String(size),
    fill,
    stroke: 'currentColor',
    'stroke-width': '2',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': label ? undefined : 'true',
    'aria-label': label,
    role: label ? 'img' : undefined,
  }).children(nodes.map(([tag, attributes]) => {
    const attrs = Object.fromEntries(Object.entries(attributes).map(([name, value]) => [
      name, value === undefined ? undefined : String(value),
    ]));
    switch (tag) {
      case 'circle': return h.circle.attrs(attrs);
      case 'ellipse': return h.ellipse.attrs(attrs);
      case 'line': return h.line.attrs(attrs);
      case 'path': return h.path.attrs(attrs);
      case 'polygon': return h.polygon.attrs(attrs);
      case 'polyline': return h.polyline.attrs(attrs);
      case 'rect': return h.rect.attrs(attrs);
      default: throw new Error(`Unsupported Lucide element: ${tag}`);
    }
  }));
}
