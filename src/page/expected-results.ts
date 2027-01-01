// What the tester can expect of an element, as a sentence and as a check for a test.
import { describeSection } from "./aria.ts";
import { EDITOR, hasShadow, TYPED_IN, textOf } from "./dom.ts";
import {
  controlOf,
  describeElement,
  findName,
  nameOf,
  outsideOfPicture,
  placeholderFor,
  placeOf,
  readField,
  shorten,
  TICKED,
  targetOf,
  typeOf,
} from "./names.ts";
import { capitalize, oneLine, type Step, type Target } from "./scenario.ts";
import { withoutTyped } from "./typed.ts";

export interface Choice {
  label: string;
  step: Step;
}

const FIELD = `select, textarea, input:not([type=button], [type=submit], [type=reset], [type=image], [type=file], ${TICKED}), ${EDITOR}`;
const ITEMS: [selector: string, word: string][] = [
  ["li, [role=listitem]", "item"],
  ["tr, [role=row]", "row"],
];
const SECTION =
  "form, fieldset, table, ul, ol, nav, main, article, section, aside, header, footer, dialog, [role=dialog]";
/** Playwright only calls these disabled, and not for example a group of fields. */
const DISABLED = ":is(button, input, select, textarea):disabled";
const MIN_PART = 3;

const expect = (text: string, target: Target, value: string, expected?: string | number): Step => ({
  kind: "expected",
  text: capitalize(text),
  actions: [{ type: "see", target, value, ...(expected === undefined ? {} : { expected }) }],
});

/** The element that a tester means with a click on a part of it. */
function meantBy(target: Element): Element {
  const picture = outsideOfPicture(target);
  return (
    target.closest(EDITOR) ?? (picture.matches("svg") ? (controlOf(target) ?? picture) : target)
  );
}

/** The simplest expected result. The tester can write a better one. */
export function expectationFor(target: Element): Step {
  const element = meantBy(target);
  const name = describeElement(element);
  const place = targetOf(element);
  if (element.matches(DISABLED)) {
    return expect(`${name} is shown and can't be used`, place, "toBeDisabled");
  }
  return element.matches(TICKED) && (element as HTMLInputElement).checked
    ? expect(`${name} is chosen`, place, "toBeChecked")
    : expect(`${name} is shown`, place, "toBeVisible");
}

/** Everything that can be expected of it, the simplest first. */
export function expectedChoices(target: Element): { name: string; choices: Choice[] } {
  const element = meantBy(target);
  const shown = expectationFor(target);
  const isTicked = shown.actions?.[0]?.value === "toBeChecked";
  const isOff = element.matches(DISABLED);
  const choices = [
    { label: isTicked ? "It is chosen" : isOff ? "It can't be used" : "It is shown", step: shown },
    ...choiceOfTick(element, isTicked),
    ...(element.matches(FIELD) ? choiceOfValue(element) : []),
    ...(element.matches(`${FIELD}, ${TICKED}`) ? [] : choiceOfText(element)),
    ...choiceOfCount(element),
    ...choiceOfSection(element),
  ];
  return { name: describeElement(element), choices };
}

function choiceOfTick(element: Element, isTicked: boolean): Choice[] {
  if (!element.matches(TICKED) || isTicked) return [];
  const step = expect(
    `${describeElement(element)} isn't chosen`,
    targetOf(element),
    "not.toBeChecked",
  );
  return [{ label: "It isn't chosen", step }];
}

/** What a field holds can be private, so only its name is kept, as for typing. */
function choiceOfValue(element: Element): Choice[] {
  const name = describeElement(element);
  const place = targetOf(element);
  if (element instanceof HTMLSelectElement) {
    const [option, ...others] = element.selectedOptions;
    const chosen = oneLine(option?.text ?? "");
    if (chosen === "" || others.length > 0) return [];
    const step = expect(`${name} has "${shorten(chosen)}" chosen`, place, "toHaveChosen", chosen);
    return [{ label: `"${shorten(chosen)}" is chosen`, step }];
  }
  // Editors aren't fields for Playwright.
  if (element.matches(EDITOR)) return [];
  if (readField(element) === "") {
    return [{ label: "It is empty", step: expect(`${name} is empty`, place, "toHaveValue", "") }];
  }
  const placeholder = placeholderFor(nameOf(element));
  const step = expect(`${name} has <${placeholder}>`, place, "toHaveValue", placeholder);
  return [{ label: "It has this value (the test asks you for it)", step }];
}

function choiceOfText(element: Element): Choice[] {
  // What somebody typed is private, and Playwright also reads what a component draws.
  const isPrivate = element.closest(TYPED_IN) || element.querySelector(TYPED_IN);
  if (isPrivate || [element, ...element.querySelectorAll("*")].some(hasShadow)) return [];
  const text = textOf(element);
  if (!text || text.endsWith("…")) return [];
  const clean = withoutTyped(text);
  // A test can look for a part of the text, so leave out what the tester typed.
  const [part = ""] = clean.split(/‹[^›]*›/).sort((a, b) => b.length - a.length);
  if (oneLine(part).length < MIN_PART && clean !== text) return [];
  const isWhole = clean === text;
  const type = typeOf(element) || "text";
  const says = isWhole ? "says" : "has the text";
  const expected = isWhole ? text : oneLine(part);
  const step = expect(
    `The ${type} ${says} "${shorten(expected)}"`,
    targetWithoutText(element),
    isWhole ? "toHaveText" : "toContainText",
    expected,
  );
  // What people see can be different, for example with capitals from the style.
  const isAsSeen = oneLine(element.textContent ?? "") !== text;
  const actions = step.actions?.map((action) => (isAsSeen ? { ...action, isAsSeen } : action));
  return [
    { label: `Its text: "${shorten(expected)}"`, step: { ...step, ...(actions && { actions }) } },
  ];
}

/** Found by its text, an element always has that text, and the check would say nothing. */
function targetWithoutText(element: Element): Target {
  const target = targetOf(element);
  const isLabelled = target.by === "testId" || findName(element).source === "label";
  return isLabelled ? target : { by: "css", value: placeOf(element) };
}

function choiceOfCount(element: Element): Choice[] {
  for (const [selector, word] of ITEMS) {
    const item = element.closest(selector);
    const list = item?.parentElement;
    if (!item || !list) continue;
    const all = [...list.children].filter(({ localName }) => localName === item.localName);
    const words = `${all.length} ${word}${all.length === 1 ? "" : "s"}`;
    const place: Target = { by: "css", value: `${placeOf(list)} > ${item.localName}` };
    const whole = word === "row" ? "table" : "list";
    const step = expect(`The ${whole} has ${words}`, place, "toHaveCount", all.length);
    return [{ label: `The ${whole} has ${words}`, step }];
  }
  return [];
}

/** What was picked, when it holds other elements, or else the part of the page around it. */
function choiceOfSection(element: Element): Choice[] {
  const isSection = element.childElementCount > 0 && !controlOf(element);
  const section = isSection ? element : element.parentElement?.closest(SECTION);
  const found = section && describeSection(section);
  if (!found) return [];
  const label = section.getAttribute("aria-label") ?? "";
  const word = SECTION_WORDS[section.localName] ?? "section";
  const name = label ? `the "${shorten(label)}" ${word}` : `the ${word}`;
  const place: Target = { by: "css", value: placeOf(section) };
  const step = expect(`${name} has ${found.named}`, place, "toMatchAriaSnapshot", found.snapshot);
  const title = isSection ? "Everything in it" : `Everything in ${name} around it`;
  return [{ label: title, step }];
}

const SECTION_WORDS: Record<string, string> = {
  form: "form",
  table: "table",
  ul: "list",
  ol: "list",
  nav: "menu",
  main: "main part",
  dialog: "dialog",
  header: "header",
  footer: "footer",
  article: "article",
};
