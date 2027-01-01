// What people and tests call an element: its label, its text, its role and its place.
import { EDITOR, hasShadow, parentOf, TYPED_IN, uniqueTestId } from "./dom.ts";
import { locate, toSelector } from "./locator.ts";
import { oneLine, type Target } from "./scenario.ts";
import { withoutFieldValues, withoutTyped } from "./typed.ts";

const roles = (...names: string[]) => names.map((name) => `[role=${name}]`).join(", ");
const CLICKABLE = [
  "a[href], button, summary, label, select, input, textarea, [contenteditable]",
  roles("button", "link", "tab", "option", "checkbox", "radio", "switch", "combobox"),
  roles("menuitem", "menuitemcheckbox", "menuitemradio", "treeitem", "gridcell"),
  '[tabindex]:not([tabindex="-1"])',
].join(", ");
export const TICKED = "input[type=checkbox], input[type=radio]";
export const BUTTON =
  "button, summary, input[type=button], input[type=submit], input[type=reset], input[type=image]";
const MAX_NAME = 60;

export function readField(field: Element): string {
  if ("value" in field) return String(field.value);
  // biome-ignore lint/performance/useDomNodeTextContent: only this one has the line breaks.
  return field instanceof HTMLElement ? field.innerText : (field.textContent ?? "");
}

/** `<` and `>` are only for our own placeholders. */
export function shorten(text: string): string {
  const clean = withoutTyped(oneLine(text)).replaceAll("<", "‹").replaceAll(">", "›");
  return clean.length > MAX_NAME ? `${clean.slice(0, MAX_NAME)}…` : clean;
}

const isPointer = (element: Element) => getComputedStyle(element).cursor === "pointer";
export const outsideOfPicture = (element: Element) => element.closest("svg") ?? element;

/** The control that a click on something inside it is meant for, or undefined if there is none. */
export function controlOf(target: Element): Element | undefined {
  const element = outsideOfPicture(target);
  for (let node: Element | undefined = element; node; node = parentOf(node)) {
    if (node.matches(CLICKABLE)) return node;
  }
  if (!isPointer(element)) return undefined;
  let control = element;
  for (let node = parentOf(element); node && isPointer(node); node = parentOf(node)) {
    if (node.matches("html, body")) break;
    control = node;
  }
  return control;
}

type NameSource = "label" | "text" | "placeholder" | "title" | "attribute";

/** What people call it: its label or its text. Never what is typed in it. */
export const nameOf = (element: Element) => shorten(findName(element).name);

export function findName(element: Element): { source: NameSource; name: string } {
  const isField = element.matches("input, textarea, select") || element.closest(TYPED_IN) !== null;
  const isButton = element.matches(BUTTON);
  const picture = element.matches("svg") ? element : element.querySelector("svg");
  const names: [NameSource, string | null | undefined][] = [
    ["label", labelledBy(element).map(textWithoutFields).join(" ")],
    ["label", element.getAttribute("aria-label")],
    ["label", labelsOf(element).map(textWithoutFields).join(" ")],
    ["label", isButton && element instanceof HTMLInputElement ? element.value : ""],
    ["text", isField ? "" : seenText(element)],
    [
      "title",
      element.getAttribute("alt") ?? element.querySelector("img[alt]")?.getAttribute("alt"),
    ],
    ["title", picture?.getAttribute("aria-label") ?? picture?.querySelector("title")?.textContent],
    ["placeholder", element.getAttribute("placeholder")],
    ["title", element.getAttribute("title")],
    ["attribute", element.getAttribute("name")],
  ];
  const [source, name] = names.find(([, text]) => text?.trim()) ?? [];
  return { source: source ?? "text", name: oneLine(name ?? "") };
}

function labelledBy(element: Element): Element[] {
  const root = element.getRootNode() as Document | ShadowRoot;
  const ids = (element.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean);
  return ids.flatMap((id) => root.getElementById(id) ?? []);
}

const labelsOf = (element: Element): Element[] =>
  "labels" in element ? [...((element.labels as NodeListOf<Element> | null) ?? [])] : [];

function seenText(element: Element): string {
  if (element.querySelector(TYPED_IN)) return textWithoutFields(element);
  // biome-ignore lint/performance/useDomNodeTextContent: only the text that the tester can see.
  return element instanceof HTMLElement ? element.innerText : "";
}

function textWithoutFields(element: Element): string {
  const copy = element.cloneNode(true) as Element;
  for (const field of copy.querySelectorAll(`select, textarea, input, output, ${TYPED_IN}`)) {
    field.remove();
  }
  return copy.textContent ?? "";
}

export function typeOf(element: Element): string {
  const role = element.getAttribute("role") ?? "";
  if (element.matches(BUTTON) || role === "button") return "button";
  if (["link", "tab", "option", "checkbox", "switch"].includes(role)) return role;
  if (role.startsWith("menuitem")) return "menu item";
  if (element.matches("a[href]")) return "link";
  if (element.matches("input[type=checkbox]")) return "checkbox";
  if (element.matches("input[type=radio], [role=radio]")) return "option";
  if (element.matches("select")) return "list";
  if (element.matches(`input, textarea, ${EDITOR}`)) return "field";
  if (role === "combobox") return "list";
  if (element.matches("img, svg")) return "picture";
  if (element.matches("h1, h2, h3, h4, h5, h6")) return "heading";
  return "";
}

/** The role that a test can look for, or "" when there is none. */
function roleOf(element: Element): string {
  const role = element.getAttribute("role")?.trim().split(/\s+/)[0];
  if (role) return ["none", "presentation"].includes(role) ? "" : role;
  return Object.keys(WITH_ROLE).find((name) => element.matches(WITH_ROLE[name] ?? "")) ?? "";
}

const WITH_ROLE: Record<string, string> = {
  button: BUTTON.replace("summary, ", ""),
  link: "a[href]",
  checkbox: "input[type=checkbox]",
  radio: "input[type=radio]",
  heading: "h1, h2, h3, h4, h5, h6",
  img: "img",
};
/** The text inside is the name of these. Others, such as a dialog, only have a name with a label. */
const NAMED_BY_TEXT =
  /^(button|link|heading|tab|option|checkbox|radio|switch|menuitem.*|treeitem|(grid)?cell|row|.*header)$/;

/**
 * How a test finds it again, in the order that Playwright recommends. A wrong name finds nothing or
 * another element, so its place on the page is used whenever the name isn't certain.
 */
export function targetOf(element: Element): Target {
  const testId = element.getAttribute("data-testid");
  if (testId && element.getRootNode() === document) {
    const same = [...document.querySelectorAll(`[data-testid="${CSS.escape(testId)}"]`)];
    return { by: "testId", value: testId, ...indexIn(same, element) };
  }
  const found = isFoundByName(element)
    ? (byRole(element) ?? byLabel(element) ?? byText(element) ?? byAttribute(element))
    : undefined;
  return found ?? { by: "css", value: placeOf(element) };
}

/** For measuring. Without recording, nobody asked to keep what the page repeats from its fields. */
export function targetToMeasure(element: Element): Target {
  const target = targetOf(element);
  const name = target.name ?? target.value;
  const isPrivate = withoutFieldValues(name) !== name;
  return isPrivate ? { by: "css", value: placeOf(element) } : target;
}

const indexIn = (same: Element[], element: Element) =>
  same.length > 1 ? { index: same.indexOf(element) } : {};

/** A component can be on the page many times, and then the names in it are too. */
function isFoundByName(element: Element): boolean {
  if (element.closest("[aria-hidden=true]")) return false;
  const root = element.getRootNode();
  if (!(root instanceof ShadowRoot)) return true;
  const { host } = root;
  const isOnce = document.querySelectorAll(host.localName).length === 1;
  return isOnce && host.getRootNode() === document;
}

/** Where a test looks for the same name: the whole page, and the component that the element is in. */
const rootsOf = (element: Element) => [
  ...new Set([document, element.getRootNode() as Document | ShadowRoot]),
];
const MAX_SAME = 300;

interface Name {
  text: string;
  isExact: boolean;
}

const has = (text: string, part: string) =>
  oneLine(text).toLowerCase().includes(part.toLowerCase());

function byRole(element: Element): Target | undefined {
  const role = roleOf(element);
  const name = role && accessibleName(element, role);
  if (!name) return undefined;
  const { text, isExact } = name;
  const native = WITH_ROLE[role];
  const selector = `[role~="${CSS.escape(role)}"]${native ? `, ${native}` : ""}`;
  const all = rootsOf(element).flatMap((root) => [...root.querySelectorAll(selector)]);
  if (all.length > MAX_SAME) return undefined;
  const similar = all.filter(
    (other) =>
      roleOf(other) === role &&
      other.checkVisibility({ visibilityProperty: true }) &&
      !other.closest("[aria-hidden=true]") &&
      has(allNames(other), text),
  );
  const target: Target = { by: "role", value: role, name: text, isExact };
  if (!isExact) return similar.length === 1 ? target : undefined;
  const names = similar.map((other) => accessibleName(other, role));
  if (names.some((other) => !other?.isExact)) return undefined;
  const same = similar.filter((_, index) => names[index]?.text === text);
  return same.includes(element) ? { ...target, ...indexIn(same, element) } : undefined;
}

/** Everything that can be in its name. */
const allNames = (element: Element) =>
  [
    ...[...labelledBy(element), ...labelsOf(element), element].map(
      ({ textContent }) => textContent,
    ),
    ...["aria-label", "alt", "title", "value"].map((name) => element.getAttribute(name)),
    ...[...element.querySelectorAll("[aria-label], [alt], [title]")].map(
      (inner) =>
        inner.getAttribute("aria-label") ??
        inner.getAttribute("alt") ??
        inner.getAttribute("title"),
    ),
  ].join(" ");

/** The name that a browser gives it, or a part of it when the rest isn't certain. */
function accessibleName(element: Element, role: string): Name | undefined {
  const { source, name } = findName(element);
  if (!name || source === "attribute" || source === "placeholder") return undefined;
  const isNamedByText = NAMED_BY_TEXT.test(role);
  if (source === "title") {
    const pictures = element.querySelectorAll("img, svg").length;
    return isNamedByText || role === "img" ? withoutTypedPart(name, pictures < 2) : undefined;
  }
  if (source === "text") return isNamedByText ? certainText([element]) : undefined;
  const labels = labelledBy(element);
  if (labels.length > 0) return certainText(labels);
  if (element.getAttribute("aria-label")?.trim()) return withoutTypedPart(name, true);
  const own = labelsOf(element);
  return own.length > 0 ? certainText(own) : withoutTypedPart(name, true);
}

/** A test can look for a part of a name, so this leaves out what the tester typed. */
function withoutTypedPart(whole: string, isExact: boolean): Name | undefined {
  const clean = withoutTyped(oneLine(whole));
  const [part = ""] = clean.split(/‹[^›]*›/).sort((a, b) => b.length - a.length);
  const text = oneLine(part);
  return text ? { text, isExact: isExact && clean === oneLine(whole) } : undefined;
}

/** The longest text in it. It is the whole name when nothing else can be a part of the name. */
function certainText(elements: Element[]): Name | undefined {
  const texts: string[] = [];
  let isExact = true;
  const read = (node: Element, isOutside = false) => {
    if (node.matches("[aria-hidden=true], script, style")) return;
    const { display, visibility } = getComputedStyle(node);
    if (display === "none" || visibility !== "visible") return;
    const isNamedApart =
      !isOutside && node.matches("[aria-label], [aria-labelledby], img[alt]:not([alt='']), svg");
    const isPlainPicture = node.matches("svg") && !node.matches("[aria-label]");
    if (isPlainPicture && !node.textContent?.trim()) return;
    if (isNamedApart || node.matches(`input, select, textarea, ${TYPED_IN}`) || hasShadow(node)) {
      isExact = false;
      return;
    }
    if (["::before", "::after"].some((place) => hasContent(node, place))) isExact = false;
    for (const child of node.childNodes) {
      if (child instanceof Element) read(child);
      else if (child instanceof Text && oneLine(child.data)) texts.push(oneLine(child.data));
    }
  };
  for (const element of elements) read(element, true);
  const [longest] = texts.toSorted((a, b) => b.length - a.length);
  return longest === undefined
    ? undefined
    : withoutTypedPart(longest, isExact && texts.length === 1);
}

const hasContent = (element: Element, place: string) =>
  !["none", "normal", '""'].includes(getComputedStyle(element, place).content);

const LABELLED =
  "[aria-label], [aria-labelledby], button, input, select, textarea, meter, output, progress";

function byLabel(element: Element): Target | undefined {
  const { source, name } = findName(element);
  if (source === "placeholder") {
    const fields = rootsOf(element).flatMap((root) => [...root.querySelectorAll("[placeholder]")]);
    const same = fields.filter((other) => has(other.getAttribute("placeholder") ?? "", name));
    return same.length === 1 ? { by: "placeholder", value: name, isExact: true } : undefined;
  }
  const texts = labelTexts(element);
  const [label] = texts;
  // Playwright compares each label alone.
  if (source !== "label" || !label || texts.length > 1) return undefined;
  const isAround = element.closest("label") !== null;
  const found = isAround ? certainText(labelsOf(element)) : withoutTypedPart(label, true);
  if (!found) return undefined;
  const all = rootsOf(element).flatMap((root) => [...root.querySelectorAll(LABELLED)]);
  const same = all.filter((other) => labelTexts(other).some((text) => has(text, found.text)));
  const isExact = found.isExact && !isAround;
  return same.length === 1 ? { by: "label", value: found.text, isExact } : undefined;
}

function labelTexts(element: Element): string[] {
  const labels = labelledBy(element);
  const label = element.getAttribute("aria-label")?.trim();
  if (labels.length === 0 && label) return [label];
  return (labels.length > 0 ? labels : labelsOf(element)).map(({ textContent }) =>
    oneLine(textContent ?? ""),
  );
}

/** Only for a text that is in one piece, and once on the page. */
function byText(element: Element): Target | undefined {
  const { source, name: seen } = findName(element);
  if (source !== "text" || !seen || element.childElementCount > 0) return undefined;
  const name = withoutTypedPart(element.textContent ?? "", true);
  if (!name) return undefined;
  const texts = [
    ...document.querySelectorAll<HTMLInputElement>("input:is([type=button], [type=submit])"),
  ].map(({ value }) => value);
  for (const root of rootsOf(element)) {
    const walker = document.createTreeWalker(
      root instanceof Document ? root.body : root,
      NodeFilter.SHOW_TEXT,
    );
    while (walker.nextNode()) texts.push((walker.currentNode as Text).data);
  }
  const isOnce = texts.filter((text) => has(text, name.text)).length === 1;
  return isOnce ? { by: "text", value: name.text, isExact: name.isExact } : undefined;
}

function byAttribute(element: Element): Target | undefined {
  const { source, name } = findName(element);
  const value = `[name="${CSS.escape(name)}"]`;
  const isOnce = source === "attribute" && document.querySelectorAll(value).length === 1;
  return isOnce && document.contains(element) ? { by: "css", value } : undefined;
}

/** A selector from the nearest ID down, so that changes elsewhere on the page don't break it. */
export function placeOf(element: Element): string {
  const root = element.getRootNode();
  const before = root instanceof ShadowRoot ? `${placeOf(root.host)} >>> ` : "";
  const steps = locate(element);
  let below = 0;
  for (let node: Element | null = element; node; node = node.parentElement) {
    const anchor = anchorOf(node);
    if (anchor) {
      return `${before}${anchor}${below === 0 ? "" : ` > ${toSelector(steps.slice(-below))}`}`;
    }
    below += 1;
  }
  return `${before}${toSelector(steps.slice(-below))}`;
}

function anchorOf(element: Element): string | undefined {
  const testId = uniqueTestId(element);
  if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
  // IDs with numbers are often made by a framework, and different each time.
  if (!/^[a-z][a-z_-]*$/i.test(element.id)) return undefined;
  const root = element.getRootNode() as Document | ShadowRoot;
  const selector = `#${element.id}`;
  return root.querySelectorAll(selector).length === 1 ? selector : undefined;
}

/** Such as `the "Pay" button`. */
export function describeElement(element: Element, name = nameOf(element)): string {
  const type = typeOf(element);
  if (name) return type ? `the "${name}" ${type}` : `the text "${name}"`;
  return `${type ? `the ${type}` : "something"} without a name`;
}

/** What goes in place of something typed, such as "card number" for the field "Card number". */
export const placeholderFor = (name: string) =>
  name
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join(" ") || "text";
