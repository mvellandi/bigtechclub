// Text drafts in a preview. The board shows a draft by replacing the data of the element's own text node.
// The app's renderer writes a text node only when its own value changes, so a draft stays until the app
// renders a new value. The frame calls showTexts again after each document change, so a new value or a new
// node gets the draft again.

const applied = new WeakMap<Text, { original: string; shown: string }>();
const touched = new WeakMap<Document, Set<Text>>();

/** The element's own text node, when it has exactly one with text. Child elements do not count. */
export function ownTextNode(element: Element): Text | null {
  const nodes = [...element.childNodes].filter((node): node is Text =>
    node.nodeType === 3 && (applied.has(node as Text) || Boolean(node.textContent?.trim())));
  return nodes.length === 1 ? nodes[0] : null;
}

/** The node's text without a draft. A value that the app rendered after the draft counts as source. */
export function sourceText(node: Text) {
  const entry = applied.get(node);
  return entry && entry.shown === node.data ? entry.original : node.data;
}

/** Shows exactly these drafts. A node without a draft gets its source text back. */
export function showTexts(doc: Document, drafts: readonly { selector: string; text: string }[]) {
  const wanted = new Map<Text, string>();
  for (const { selector, text } of drafts) {
    let elements: NodeListOf<Element>;
    try {
      elements = doc.querySelectorAll(selector);
    } catch {
      continue;
    }
    for (const element of elements) {
      const node = ownTextNode(element);
      if (node) wanted.set(node, text);
    }
  }
  let nodes = touched.get(doc);
  if (!nodes) touched.set(doc, nodes = new Set());
  for (const node of nodes) {
    if (wanted.has(node)) continue;
    const entry = applied.get(node);
    if (entry && node.data === entry.shown) node.data = entry.original;
    applied.delete(node);
    nodes.delete(node);
  }
  for (const [node, text] of wanted) {
    applied.set(node, { original: sourceText(node), shown: text });
    nodes.add(node);
    if (node.data !== text) node.data = text;
  }
}
