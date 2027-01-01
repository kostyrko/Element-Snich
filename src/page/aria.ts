// Writes a part of the page the way Playwright's toMatchAriaSnapshot reads it: roles, names and
// texts. Playwright accepts a list with parts left out, so what isn't certain is left out here.
import { EDITOR, hasShadow } from "./dom.ts";
import { shorten } from "./names.ts";
import { oneLine } from "./scenario.ts";
import { withoutTyped } from "./typed.ts";

interface Part {
  role: string;
  name?: string | undefined;
  /** Such as "checked" or "level=2". */
  states: string[];
  inside: (Part | string)[];
}
/** Something that a browser can read out in a way that isn't known here. */
const UNKNOWN = Symbol("unknown");
type Found = Part | string | typeof UNKNOWN;

const MAX_LINES = 40;
const MAX_TEXT = 200;
const MAX_NAMED = 5;

const IGNORED = "script, style, noscript, template, element-snitch, [aria-hidden=true]";
/** They have no role, so only what is in them counts. */
const PLAIN =
  "html, body, div, span, b, i, u, small, label, big, center, font, pre, bdi, br, wbr, picture, a:not([href]), section, form, header, footer";
const SECTIONS =
  "article, aside, main, nav, section, [role=article], [role=complementary], [role=main], [role=navigation], [role=region]";
const TICKS = ["checkbox", "radio", "switch"];
const NAMED_BY_TEXT = ["button", "link", "heading", "cell", "columnheader", "tab", ...TICKS];
/** A browser doesn't give these a name, not even with a label. */
const WITHOUT_NAME = ["paragraph", "strong", "emphasis", "code"];
const ROLES: [selector: string, role: string][] = [
  ["a[href]", "link"],
  ["button, input:is([type=button], [type=submit], [type=reset])", "button"],
  ["h1, h2, h3, h4, h5, h6", "heading"],
  ["ul, ol", "list"],
  ["ul > li, ol > li", "listitem"],
  ["p", "paragraph"],
  ["strong", "strong"],
  ["em", "emphasis"],
  ["code", "code"],
  ["img[alt]:not([alt=''])", "img"],
  ["input[type=checkbox]", "checkbox"],
  ["input[type=radio]", "radio"],
  [
    "input:not([list]):is(:not([type]), [type=text], [type=email], [type=tel], [type=url])",
    "textbox",
  ],
  ["textarea, input[type=password]", "textbox"],
  ["input[type=search]:not([list])", "searchbox"],
  ["input[type=number]", "spinbutton"],
  ["select:not([multiple], [size])", "combobox"],
  ["nav", "navigation"],
  ["main", "main"],
  ["article", "article"],
  ["table", "table"],
  ["table > :is(thead, tbody, tfoot)", "rowgroup"],
  ["table > * > tr", "row"],
  ["tr > td", "cell"],
  ["thead > tr > th:not([scope]), tr > th[scope=col]", "columnheader"],
  ["dialog", "dialog"],
];
/** Roles that a page can give with the role attribute. */
const KNOWN = new Set([
  ...ROLES.map(([, role]) => role),
  ...["switch", "tab", "tablist", "tabpanel", "alert", "status", "region", "form", "group"],
]);
const FIELDS = ["textbox", "searchbox", "spinbutton", "combobox"];

/** What the element holds, for a test and for people, or undefined if there is too little. */
export function describeSection(element: Element): { snapshot: string; named: string } | undefined {
  if (element.closest("[aria-hidden=true]")) return undefined;
  const { parts } = tidy(read(element));
  const lines = write(parts, "", { left: MAX_LINES });
  if (lines.length < 2) return undefined;
  // A label stands next to its field and says the same.
  const named = new Set(parts.flatMap((part) => (typeof part === "string" ? [] : [part.name])));
  const names = parts
    .filter((part) => typeof part !== "string" || !named.has(part))
    .flatMap(namesIn);
  const shown = names.slice(0, MAX_NAMED).join(", ");
  const more = names.length - MAX_NAMED;
  return { snapshot: lines.join("\n"), named: more > 0 ? `${shown} and ${more} more` : shown };
}

// ---- Reading

function read(element: Element): Found[] {
  if (element.matches(IGNORED)) return [];
  const { display, visibility } = getComputedStyle(element);
  if (display === "none") return [];
  if (visibility !== "visible") return element.childElementCount > 0 ? [UNKNOWN] : [];
  const role = roleOf(element);
  const isEditor = element.matches(EDITOR) && !FIELDS.includes(role ?? "");
  if (role === undefined || isEditor) return [UNKNOWN];
  const found = FIELDS.includes(role) ? [] : readInside(element);
  if (role !== "") return [toPart(element, role, found)];
  const edge = display === "inline" && element.localName !== "br" ? "" : " ";
  return [edge, ...found, edge];
}

/** Empty for an element without a role, and undefined when it isn't certain. */
function roleOf(element: Element): string | undefined {
  const given = element.getAttribute("role");
  if (given !== null) return KNOWN.has(given) ? given : undefined;
  const isNamed = element.matches("[aria-label], [aria-labelledby]");
  if (element.matches("section, form") && isNamed) {
    return element.localName === "form" ? "form" : "region";
  }
  if (element.matches("header, footer") && !element.parentElement?.closest(SECTIONS)) {
    return element.localName === "header" ? "banner" : "contentinfo";
  }
  // A table with another role gives its rows and cells other roles too.
  const isInTable = element.matches("thead, tbody, tfoot, tr, td, th");
  if (isInTable && element.closest("table")?.matches("[role]:not([role=table])")) return undefined;
  const [, role] = ROLES.find(([selector]) => element.matches(selector)) ?? [];
  if (role) return role;
  const isPlain = element.matches(PLAIN) || element.localName.includes("-");
  return isPlain && !isNamed ? "" : undefined;
}

function readInside(element: Element, without?: Element): Found[] {
  if (hasShadow(element)) return [UNKNOWN];
  const found = [...element.childNodes].flatMap((node): Found[] => {
    if (node instanceof Element) return node === without ? [] : read(node);
    return node instanceof Text ? [node.data] : [];
  });
  return [...fromStyle(element, "::before"), ...found, ...fromStyle(element, "::after")];
}

/** Text that the style sheet adds is read out too. */
function fromStyle(element: Element, place: "::before" | "::after"): Found[] {
  const { content } = getComputedStyle(element, place);
  return ["none", "normal", '""'].includes(content) ? [] : [UNKNOWN];
}

function toPart(element: Element, role: string, found: Found[]): Part {
  const { parts, isSure } = tidy(found);
  const [only] = parts;
  const text = isSure && parts.length === 1 && typeof only === "string" ? only : undefined;
  const isTicked = element.matches(":checked, [aria-checked=true]");
  const level = role === "heading" ? /^h(\d)$/.exec(element.localName)?.[1] : undefined;
  return {
    role,
    name: toSafe(nameOf(element, role, text)),
    states: [
      ...(TICKS.includes(role) && isTicked ? ["checked"] : []),
      ...(element.matches(":disabled") ? ["disabled"] : []),
      ...(level ? [`level=${level}`] : []),
    ],
    inside: TICKS.includes(role) ? [] : parts,
  };
}

function nameOf(element: Element, role: string, text: string | undefined): string | undefined {
  // Made of other elements, so leave it out.
  if (element.hasAttribute("aria-labelledby") || WITHOUT_NAME.includes(role)) return undefined;
  const label = element.getAttribute("aria-label");
  if (label?.trim()) return label;
  if (role === "img") return element.getAttribute("alt") ?? undefined;
  if (element instanceof HTMLInputElement && role === "button") return element.value || undefined;
  if ("labels" in element && role !== "button") {
    const labels = [...((element.labels as NodeListOf<HTMLLabelElement> | null) ?? [])];
    const [first] = labels;
    if (!first) {
      return element.hasAttribute("title")
        ? undefined
        : (element.getAttribute("placeholder") ?? undefined);
    }
    const { parts, isSure } = tidy(readInside(first, element));
    const [only] = parts;
    const isText = labels.length === 1 && isSure && parts.length === 1;
    return isText && typeof only === "string" ? only : undefined;
  }
  return NAMED_BY_TEXT.includes(role) ? text : undefined;
}

/** Joins texts that stand together, and leaves out those next to something unknown. */
function tidy(found: Found[]): { parts: (Part | string)[]; isSure: boolean } {
  const parts: (Part | string)[] = [];
  let text = "";
  let isSure = true;
  let isKnown = true;
  const end = () => {
    const whole = oneLine(text);
    if (whole && isKnown) {
      const safe = toSafe(whole);
      if (safe) parts.push(safe);
      else isSure = false;
    }
    text = "";
    isKnown = true;
  };
  for (const item of found) {
    if (item === UNKNOWN) isSure = isKnown = false;
    else if (typeof item === "string") text += item;
    else {
      end();
      parts.push(item);
    }
  }
  end();
  return { parts, isSure };
}

/** Without what the tester typed, without long texts, and without what would be read as a pattern. */
function toSafe(text: string | undefined): string | undefined {
  const line = oneLine(text ?? "");
  const isPattern = line.startsWith("/") && line.endsWith("/");
  const isFine =
    line !== "" && line.length <= MAX_TEXT && !isPattern && withoutTyped(line) === line;
  return isFine ? line : undefined;
}

// ---- Writing

function write(parts: (Part | string)[], indent: string, budget: { left: number }): string[] {
  return parts.flatMap((part) => {
    if (budget.left <= 0) return [];
    budget.left -= 1;
    if (typeof part === "string") return [`${indent}- text: ${writeText(part)}`];
    const { role, name, states, inside } = part;
    const title = [
      role,
      ...(name ? [JSON.stringify(name)] : []),
      ...states.map((state) => `[${state}]`),
    ];
    const key = writeKey(title.join(" "));
    const [only] = inside;
    if (inside.length === 1 && typeof only === "string") {
      return [`${indent}- ${key}${only === name ? "" : `: ${writeText(only)}`}`];
    }
    const lines = write(inside, `${indent}  `, budget);
    return [`${indent}- ${key}${lines.length > 0 ? ":" : ""}`, ...lines];
  });
}

const writeKey = (key: string) => (/[:#'\\]/.test(key) ? `'${key.replaceAll("'", "''")}'` : key);

/** Without quotes only when YAML can't take it for anything but a text. */
const writeText = (text: string) =>
  /^\p{L}[\p{L}\p{N} ]*$/u.test(text) && !/^(true|false|yes|no|on|off|null|y|n)$/i.test(text)
    ? text
    : JSON.stringify(text);

const WORDS: Record<string, string> = {
  textbox: "field",
  searchbox: "field",
  spinbutton: "field",
  combobox: "list",
  img: "picture",
  radio: "option",
  paragraph: "text",
  cell: "text",
  columnheader: "heading",
};

/** Such as `the "Email" field`, for the step that people read. */
function namesIn(part: Part | string): string[] {
  if (typeof part === "string") return [`"${shorten(part)}"`];
  const { role, name, inside } = part;
  if (name) return [`the "${shorten(name)}" ${WORDS[role] ?? role}`];
  return inside.flatMap(namesIn);
}
