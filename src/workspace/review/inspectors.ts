// Inspector designs for the review board. Select one with the board URL parameter `inspector`.
// `fields` is the default. A design with layers also reads the URL parameter `layer`.
import { Schema } from 'effect';

// Each layer of the layered design answers one question. A layer adds to the layers below it.
const layeredLayers = [
  { name: 'Empty panel', question: 'What is the smallest panel we can start from?' },
  { name: 'Target', question: 'What will change, where, and at which widths?' },
  { name: 'Layout', question: 'Can the reviewer arrange the children without CSS names?' },
  { name: 'Size', question: 'Does the element keep a fixed size, hug its contents, or fill its container?' },
  { name: 'Appearance', question: 'Which visual properties does the element have, and which can the reviewer add?' },
  { name: 'Text', question: 'Which type settings apply to an element with its own text?' },
  { name: 'Note and details', question: 'Where do intent and technical evidence go?' },
] as const

export const InspectorId = Schema.Literals(['fields', 'layered']);
export type InspectorId = typeof InspectorId.Type;

export const inspectorDesigns: { id: InspectorId; name: string; layers: readonly { name: string; question: string }[] }[] = [
  { id: 'fields', name: 'Field list', layers: [] },
  { id: 'layered', name: 'Layered panel', layers: layeredLayers },
];

export const designFor = (id: InspectorId) => inspectorDesigns.find(design => design.id === id)!;

export function readInspector(query: URLSearchParams) {
  const inspector = InspectorId.literals.find(id => id === query.get('inspector')) ?? 'fields';
  const last = Math.max(designFor(inspector).layers.length - 1, 0);
  const layer = Number.parseInt(query.get('layer') ?? '', 10);
  return { inspector, layer: Number.isInteger(layer) ? Math.min(Math.max(layer, 0), last) : last };
}
