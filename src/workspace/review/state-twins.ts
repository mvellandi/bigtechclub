// State preview for the review board. The board cannot force the browser's :hover, :focus or :active state,
// so it gives each authored rule with one of those pseudo-classes a twin rule that uses attributes instead.
// The twin goes directly after its original rule, in the same style sheet, so the cascade order stays the
// same. An attribute selector has the same specificity as a pseudo-class. Setting the attributes of a state
// on an element then shows the element in that state without a pointer or keyboard.
import { forceAttribute, stateAttributes, type ForcedState } from './change-set';

// Longer names come first, so that `:focus` does not match the start of `:focus-visible`.
const pseudoPattern = /:(hover|active|focus-visible|focus-within|focus)\b(?!-)/g;
const hasPseudo = (selector: string) => new RegExp(pseudoPattern.source).test(selector);
const attributeFor = (pseudo: string) =>
  `[${pseudo === 'hover' ? forceAttribute.hover : pseudo === 'active' ? forceAttribute.active : forceAttribute.focus}]`;
const allAttributes = Object.values(forceAttribute);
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
    if (isStyleRule(rule) && hasPseudo(rule.selectorText)) {
      try {
        const selector = rule.selectorText.replace(pseudoPattern, (_match, pseudo: string) => attributeFor(pseudo));
        parent.insertRule(`${selector} { ${rule.style.cssText} }`, index + 1);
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
export function ensureStateTwins(doc: Document) {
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
    if (isStyleRule(rule) && allAttributes.some(attribute => rule.selectorText.includes(`[${attribute}]`))) found.push(rule.selectorText);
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

/** Sets exactly these state attributes on the elements. */
export function setState(elements: Iterable<Element>, state: ForcedState | null) {
  const wanted = state ? stateAttributes[state] : [];
  for (const element of elements) {
    for (const attribute of allAttributes) element.toggleAttribute(attribute, wanted.includes(attribute));
  }
}

const focusable = 'a[href], area[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), '
  + 'select:not(:disabled), textarea:not(:disabled), summary, [tabindex], [contenteditable=""], [contenteditable="true"]';
// Each state is compared with the state it adds to. A press also hovers, so Pressed must add more than Hover.
const comparedWith: Record<ForcedState, ForcedState | null> = { hover: null, focus: null, pressed: 'hover' };

/**
 * The states that authored rules style on the element itself. Focus counts only for an element that can
 * take focus, because a universal `:focus-visible` rule matches every element.
 */
export function availableStates(element: Element): ForcedState[] {
  const doc = element.ownerDocument;
  ensureStateTwins(doc);
  const selectors = authored(doc).flatMap(sheet => {
    const rules = rulesOf(sheet);
    return rules ? twinSelectors(rules, []) : [];
  });
  const kept = allAttributes.filter(attribute => element.hasAttribute(attribute));
  const matching = (state: ForcedState | null) => {
    setState([element], state);
    return new Set(selectors.filter(selector => matches(element, selector)));
  };
  const states = (['hover', 'focus', 'pressed'] as const).filter(state => {
    if (state === 'focus' && !element.matches(focusable)) return false;
    const before = matching(comparedWith[state]);
    return [...matching(state)].some(selector => !before.has(selector));
  });
  for (const attribute of allAttributes) element.toggleAttribute(attribute, kept.includes(attribute));
  return states;
}
