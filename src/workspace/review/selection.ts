// Stable element identity for review changes. An element is identified by its nearest review anchor
// (an element with data-review-id) and a child path from that anchor. Without an anchor, `main` or `body` is used.

export interface ElementIdentity {
  reviewId: string | null;
  reviewKey: string | null;
  /** Anchor selector without the instance key: a data-review-id selector, `main`, or `body`. */
  anchor: string;
  /** Child path from the anchor, for example `div.card-header > h3 > a`. Empty when the anchor is selected. */
  path: string;
  label: string;
}

export type Instances = 'one' | 'all';

const attribute = (name: string, value: string) => `[${name}="${CSS.escape(value)}"]`;
const plainClass = /^[a-z][\w-]*$/i;

function anchorOf(element: Element) {
  return element.closest('[data-review-id]') ?? element.closest('main') ?? element.ownerDocument.body;
}

function step(node: Element) {
  const classes = [...node.classList].filter(name => plainClass.test(name) && !name.startsWith('data-review')).slice(0, 2);
  let selector = node.localName + classes.map(name => '.' + CSS.escape(name)).join('');
  const siblings = node.parentElement ? [...node.parentElement.children].filter(child => child.localName === node.localName) : [];
  if (siblings.length > 1) selector += `:nth-of-type(${siblings.indexOf(node) + 1})`;
  return selector;
}

export function describe(node: Element) {
  const reviewId = node.getAttribute('data-review-id');
  if (reviewId) {
    const key = node.getAttribute('data-review-key');
    return key ? `${reviewId} (${key})` : reviewId;
  }
  const name = [...node.classList].find(entry => plainClass.test(entry));
  return node.localName + (name ? '.' + name : '');
}

export function identify(element: Element): ElementIdentity {
  const anchor = anchorOf(element);
  const steps: string[] = [];
  for (let node: Element | null = element; node && node !== anchor; node = node.parentElement) steps.unshift(step(node));
  const reviewId = anchor.getAttribute('data-review-id');
  return {
    reviewId,
    reviewKey: anchor.getAttribute('data-review-key'),
    anchor: reviewId ? attribute('data-review-id', reviewId) : anchor.localName,
    path: steps.join(' > '),
    label: element === anchor ? describe(anchor) : `${describe(anchor)} › ${describe(element)}`,
  };
}

export function selectorFor(identity: ElementIdentity, instances: Instances) {
  const key = instances === 'one' && identity.reviewKey ? attribute('data-review-key', identity.reviewKey) : '';
  const base = identity.anchor + key;
  return identity.path ? `${base} > ${identity.path}` : base;
}

/** The element and its ancestors up to `main` (inclusive), outermost first. */
export function ancestry(element: Element) {
  const chain: Element[] = [];
  for (let node: Element | null = element; node && node.localName !== 'body' && node.localName !== 'html'; node = node.parentElement) {
    chain.unshift(node);
    if (node.localName === 'main') break;
  }
  return chain;
}
