// Component states in a preview, found through accessible roles and names. Kit Tabs gives each tab
// list, tab, and panel its WAI-ARIA role, and links each panel to its tab with aria-labelledby.
import type { StateStep } from '../manifest';

/** The accessible name of an element from aria-label, aria-labelledby, or its text. */
function nameOf(element: Element) {
  const doc = element.ownerDocument;
  const label = element.getAttribute('aria-label');
  if (label) return label.trim();
  const ids = element.getAttribute('aria-labelledby');
  if (ids) return ids.split(/\s+/).map(id => doc.getElementById(id)?.textContent ?? '').join(' ').replace(/\s+/g, ' ').trim();
  return (element.textContent ?? '').replace(/\s+/g, ' ').trim();
}

/** The component state that shows the element: the selected tab of its nearest tab panel, or null. */
export function stateOf(element: Element): StateStep | null {
  const panel = element.closest('[role="tabpanel"]');
  const tabId = panel?.getAttribute('aria-labelledby');
  const tab = tabId ? element.ownerDocument.getElementById(tabId) : null;
  const list = tab?.closest('[role="tablist"]');
  return tab && list ? { _tag: 'SelectTab', list: nameOf(list), tab: nameOf(tab) } : null;
}

function findTab(doc: Document, step: StateStep) {
  const list = [...doc.querySelectorAll('[role="tablist"]')].find(node => nameOf(node) === step.list);
  return list ? [...list.querySelectorAll('[role="tab"]')].find(node => nameOf(node) === step.tab) ?? null : null;
}

/** Activates the step's control once. Returns false when the control is missing. */
export function startStep(doc: Document, step: StateStep) {
  const tab = findTab(doc, step);
  if (!tab) return false;
  if (tab.getAttribute('aria-selected') !== 'true') (tab as HTMLElement).click();
  return true;
}

/** True when the step's expected result shows: the tab is selected and its panel is visible. */
export function stepDone(doc: Document, step: StateStep) {
  const tab = findTab(doc, step);
  if (tab?.getAttribute('aria-selected') !== 'true') return false;
  const panel = doc.querySelector(`[role="tabpanel"][aria-labelledby="${CSS.escape(tab.id)}"]`);
  return Boolean(panel && !(panel as HTMLElement).hidden && panel.getClientRects().length > 0);
}
