/** The parent as the tester sees it, so it also leads out of a shadow root. */
export function parentOf(element: Element): Element | undefined {
  if (element.parentElement) return element.parentElement;
  const root = element.getRootNode();
  return root instanceof ShadowRoot ? root.host : undefined;
}

export const isFrame = (element: Element) => element.matches("iframe, frame, object, embed");

/** The topmost element at a point, also inside open shadow roots, leaving out `ignored`. */
export function elementAt(x: number, y: number, ignored?: Element): Element | undefined {
  let found: Element | undefined;
  let root: Document | ShadowRoot | null = document;
  while (root) {
    const inner: Element | undefined = root
      .elementsFromPoint(x, y)
      .find((element) => element !== ignored && element.getRootNode() === root);
    if (!inner) break;
    found = inner;
    root = inner.shadowRoot;
  }
  return found;
}

/** Where the overlay has to live to be usable: everything outside an open modal dialog is inert. */
export function mountPointFor(element: Element): Element {
  for (let node: Element | undefined = element; node; node = parentOf(node)) {
    // Elements that don't render their children can be fullscreen too.
    if (node.matches(":modal, :popover-open") && !node.matches("video") && !isFrame(node)) {
      return node;
    }
  }
  return document.documentElement;
}

/** Offers a file for download. */
export function saveFile(content: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(content);
  link.download = name;
  link.click();
  URL.revokeObjectURL(link.href);
}

/** Says which part of a picked element can't be seen from here. */
export function coverageNotice(element: Element): string {
  if (isFrame(element)) {
    return "This is a frame. You are measuring the frame itself. What's inside can't be inspected.";
  }
  const hasClosedRoot =
    element instanceof HTMLElement &&
    !element.shadowRoot &&
    chrome.dom.openOrClosedShadowRoot(element) !== null;
  return hasClosedRoot
    ? "This component hides its contents. You are measuring its outer element."
    : "";
}

/** The element's test ID, if nothing else in the same document or shadow root has it. */
export function uniqueTestId(element: Element): string | undefined {
  const id = element.getAttribute("data-testid");
  if (!id) return undefined;
  const root = element.getRootNode() as Document | ShadowRoot;
  return root.querySelectorAll(`[data-testid="${CSS.escape(id)}"]`).length === 1 ? id : undefined;
}

const MAX_TEXT = 200;

/** Text or field value that the tester may add to the report. Never a password. */
export function textOf(element: Element): string | undefined {
  const isPassword = element instanceof HTMLInputElement && element.type === "password";
  const hasPassword = element.querySelector("input[type=password]") !== null;
  if (isPassword || hasPassword) return undefined;
  const isField =
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    element instanceof HTMLSelectElement;
  // biome-ignore lint/performance/useDomNodeTextContent: only the text that the tester can see.
  const text = isField ? element.value : element instanceof HTMLElement ? element.innerText : "";
  const short = text.replace(/\s+/g, " ").trim();
  if (!short) return undefined;
  return short.length > MAX_TEXT ? `${short.slice(0, MAX_TEXT)}…` : short;
}

export const EDITOR = "[contenteditable]:not([contenteditable=false])";
/** Fields that a page makes itself. What is in them is text, but the tester typed it. */
export const TYPED_IN = `${EDITOR}, [role=textbox], [role=searchbox], [role=spinbutton]`;

/** What is drawn there can come from somewhere else. */
export const hasShadow = (element: Element) =>
  element instanceof HTMLElement && Boolean(chrome.dom?.openOrClosedShadowRoot(element));
