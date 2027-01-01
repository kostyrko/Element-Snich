// Notices what a page shows after a step, so that it can become an expected result.
import type { FlowChange } from "./flow.ts";
import type { Step } from "./scenario.ts";

const QUIET_MS = 400;
/** Whatever comes later has probably nothing to do with the step. */
const AFTER_STEP_MS = 5000;
const MAX_PER_STEP = 3;
const MAX_TEXT = 60;
const TELLING = "h1, h2, h3, h4, h5, h6, [role=alert], [role=status], [aria-live], output, dialog";

/** `describe` makes an expected result out of an element. */
export function createChangeWatcher(
  add: (change: FlowChange) => void,
  describe: (element: Element) => Step,
) {
  const changed = new Set<Element>();
  let steppedAt = 0;
  let firstAt = 0;
  let timer = 0;
  let known = new Set<string>();
  let lastField: string | undefined;

  const observer = new MutationObserver((records) => {
    if (Date.now() - steppedAt > AFTER_STEP_MS) return;
    for (const { type, target, addedNodes } of records) {
      const nodes = type === "childList" ? [...addedNodes] : [target];
      for (const node of nodes) {
        const element = node instanceof Element ? node : node.parentElement;
        if (element && element.localName !== "element-snitch") changed.add(element);
      }
    }
    if (changed.size === 0) return;
    firstAt ||= Date.now();
    clearTimeout(timer);
    timer = window.setTimeout(flush, QUIET_MS);
  });

  function flush() {
    clearTimeout(timer);
    const at = firstAt;
    const elements = [...changed];
    changed.clear();
    firstAt = 0;
    const telling = elements.flatMap((element) => [
      ...(element.matches(TELLING) ? [element] : []),
      ...element.querySelectorAll(TELLING),
    ]);
    for (const element of new Set([...telling, ...elements])) {
      if (known.size >= MAX_PER_STEP) return;
      if (!isReadable(element)) continue;
      const { text, actions } = describe(element);
      if (known.has(text)) continue;
      known.add(text);
      const id = `change-${at}-${known.size}`;
      add({ kind: "change", id, at, text, ...(actions ? { actions } : {}) });
    }
  }

  return {
    start() {
      observer.observe(document, {
        subtree: true,
        childList: true,
        characterData: true,
        attributeFilter: ["hidden", "open"],
      });
    },
    stop() {
      observer.disconnect();
      clearTimeout(timer);
      changed.clear();
    },
    /** What changed until now belongs to the step before. */
    onStep({ field }: Step) {
      steppedAt = Date.now();
      // Typing is one step, so its letters are too.
      if (field !== undefined && field === lastField) return;
      lastField = field;
      if (changed.size > 0) flush();
      known = new Set();
    },
  };
}

function isReadable(element: Element): boolean {
  if (!element.isConnected || !element.checkVisibility({ visibilityProperty: true })) return false;
  if (element.closest("[contenteditable], svg, script, style, noscript")) return false;
  const text = element.textContent?.trim() ?? "";
  return text !== "" && text.length <= MAX_TEXT;
}
