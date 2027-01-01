// What the tester typed while recording, so that it can be taken out of everything that is kept.
// It is only in memory: here, and in the background for the next pages of the same recording.
import { TYPED_IN } from "./dom.ts";
import { oneLine } from "./scenario.ts";

export interface Typed {
  value: string;
  /** The name of the field, which goes in place of the value. */
  placeholder: string;
  /** Tells fields apart. */
  field: string;
}

const MIN_LENGTH = 3;
const MAX_LENGTH = 2000;
const MAX_VALUES = 1000;

/** Every value that the fields had, because a page can send or show each letter. */
let values: Typed[] = [];
let pattern: RegExp | undefined;
let placeholders = new Map<string, string>();

export function remember(typed: Typed[]) {
  values = [...values, ...typed].slice(-MAX_VALUES);
  pattern = undefined;
}

const escapeText = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const SPACE = "(?:\\s|\\+|%20|%0[ad]|&nbsp;)+";
const simplify = (text: string) => text.toLowerCase().replace(new RegExp(SPACE, "g"), " ");

/** The same text as it can be in an address, and the same number in other spellings. */
function spellings(value: string): string[] {
  const all = [value, encodeURIComponent(value), encodeURI(value)];
  if (/^[+(]?\d[\d\s.,()/-]*$/.test(value)) {
    all.push(value.replace(/\D/g, ""), String(Number(value.replace(",", "."))));
  }
  return [...new Set(all)].filter((text) => text.length >= MIN_LENGTH && text !== "NaN");
}

function prepare(): RegExp {
  placeholders = new Map();
  const sources = new Map<string, string>();
  values.forEach(({ value, placeholder, field }, index) => {
    const text = value.trim().slice(0, MAX_LENGTH);
    const next = values.slice(index + 1).find((other) => other.field === field);
    // "Mar" on the way to "Margaret" is only hidden as a whole word, or "Market" would change too.
    const isOnTheWay = next?.value.trim().startsWith(text) && next.value.trim() !== text;
    for (const spelling of spellings(text)) {
      const source = spelling.split(/\s+/).map(escapeText).join(SPACE);
      const edge = "[\\p{L}\\p{N}]";
      if (!isOnTheWay) sources.set(source, source);
      else if (!sources.has(source)) sources.set(source, `(?<!${edge})${source}(?!${edge})`);
      placeholders.set(simplify(spelling), placeholder);
    }
  });
  const longestFirst = [...sources].sort(([a], [b]) => b.length - a.length);
  // Nothing matches when nothing was typed.
  const source = longestFirst.map(([, item]) => item).join("|") || "(?!)";
  return new RegExp(source, "giu");
}

/** In place of what was typed, the name of its field. */
export function withoutTyped(text: string): string {
  pattern ??= prepare();
  return text.replace(pattern, (found) => `‹${placeholders.get(simplify(found)) ?? "text"}›`);
}

/**
 * During a video the page is used while the panel is closed, so nobody saw what was typed. What the
 * fields hold now is hidden in its place.
 */
export function withoutFieldValues(text: string): string {
  const fields = document.querySelectorAll(
    `textarea, input:not([type=checkbox], [type=radio], [type=button], [type=submit], [type=reset]), ${TYPED_IN}`,
  );
  const all = [...fields].flatMap((field) =>
    spellings(oneLine("value" in field ? String(field.value) : (field.textContent ?? ""))),
  );
  const longestFirst = [...new Set(all)].sort((a, b) => b.length - a.length);
  return longestFirst.reduce((rest, value) => rest.replaceAll(value, "‹text›"), text);
}

/** For values that are too short to look for inside other text, such as an age. */
export function placeholderOf(value: string): string | undefined {
  // Only what a field ended with. "1" on the way to "1234" would hide every 1.
  const typed = values.find(
    (item, index) =>
      item.value.trim() === value &&
      !values.slice(index + 1).some(({ field }) => field === item.field),
  );
  return value === "" || !typed ? undefined : `‹${typed.placeholder}›`;
}
