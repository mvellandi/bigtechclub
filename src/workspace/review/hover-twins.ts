// Hover preview for the review board. The board cannot force the browser's :hover state, so it gives each
// authored :hover rule in a preview document a twin rule that uses an attribute instead. The twin goes
// directly after its original rule, in the same style sheet, so the cascade order stays the same.
// An attribute selector has the same specificity as :hover. Setting the attribute on an element then
// shows the element's hover styles without a pointer.
import { forceHover } from './change-set';

const hoverPattern = /:hover\b/g;
const hasHover = (selector: string) => /:hover\b/.test(selector);
const forced = `[${forceHover}]`;
const twinned = new WeakSet<CSSStyleSheet>();

interface RuleParent {
  readonly cssRules: CSSRuleList;
  insertRule(rule: string, index?: number): number;
}

// The preview runs in another window, so its rule classes are not this window's classes. Check by shape.
const isStyleRule = (rule: CSSRule): rule is CSSStyleRule => 'selectorText' in rule && 'style' in rule;
const isParent = (rule: CSSRule): rule is CSSRule & RuleParent => 'cssRules' in rule && 'insertRule' in rule;

function rulesOf(sheet: CSSStyleSheet) {
  try {
    return sheet.cssRules;
  } catch {
    return null; // A cross-origin style sheet does not expose its rules.
  }
}

/** The style sheets that the app authored. The board's own sheets are left out. */
function authored(doc: Document) {
  return [...doc.styleSheets].filter(sheet => !((sheet.ownerNode as { id?: string } | null)?.id ?? '').startsWith('review-'));
}

function twinRules(parent: RuleParent) {
  for (let index = parent.cssRules.length - 1; index >= 0; index--) {
    const rule = parent.cssRules[index]!;
    if (isStyleRule(rule) && hasHover(rule.selectorText)) {
      try {
        parent.insertRule(`${rule.selectorText.replace(hoverPattern, forced)} { ${rule.style.cssText} }`, index + 1);
      } catch {
        // A selector that the browser cannot parse again keeps its original rule only.
      }
    }
    if (isParent(rule)) twinRules(rule);
  }
}

/**
 * Adds twin rules to each authored style sheet that has none yet. Vite replaces a style sheet during a hot
 * update, so call this again after each change to the document head.
 */
export function ensureHoverTwins(doc: Document) {
  for (const sheet of authored(doc)) {
    if (twinned.has(sheet)) continue;
    const rules = rulesOf(sheet);
    if (!rules) continue;
    twinned.add(sheet);
    twinRules(sheet);
  }
}

function twinSelectors(list: CSSRuleList, found: string[]) {
  for (const rule of list) {
    if (isStyleRule(rule) && rule.selectorText.includes(forced)) found.push(rule.selectorText);
    if (isParent(rule)) twinSelectors(rule.cssRules, found);
  }
  return found;
}

function matches(element: Element, selector: string) {
  try {
    return element.matches(selector);
  } catch {
    return false;
  }
}

/** True when an authored :hover rule applies to the element itself while the pointer is over it. */
export function hasHoverStyles(element: Element) {
  const doc = element.ownerDocument;
  ensureHoverTwins(doc);
  const selectors = authored(doc).flatMap(sheet => {
    const rules = rulesOf(sheet);
    return rules ? twinSelectors(rules, []) : [];
  });
  const had = element.hasAttribute(forceHover);
  element.setAttribute(forceHover, '');
  const hovered = selectors.filter(selector => matches(element, selector));
  element.removeAttribute(forceHover);
  const result = hovered.some(selector => !matches(element, selector));
  if (had) element.setAttribute(forceHover, '');
  return result;
}
