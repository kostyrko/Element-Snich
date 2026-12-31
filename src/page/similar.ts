import type { Check } from "./report.ts";
import { STYLE_NAMES, settle, takeSnapshot, type ValueName } from "./snapshot.ts";

const LIMIT = 500;
// Width isn't compared, because it usually follows from the text.
const COMPARED: ValueName[] = ["height", ...STYLE_NAMES];

export interface Difference {
  name: ValueName;
  common: string;
  actual: string;
}

export interface Similar {
  check: Check;
  /** Where the picked element has another value than most of the others. */
  differences: Difference[];
  /** All elements that differ from most of the others in some value. */
  outliers: Element[];
}

/**
 * Compares an element with others of its kind on the page. It measures all of them now, and doesn't
 * use the picked values, because those were read with the pointer over the element.
 */
export async function compareWithSimilar(target: Element): Promise<Similar> {
  const others = findSimilar(target);
  await Promise.all([target, ...others].map(settle));
  const label = `${others.length === LIMIT ? "of the " : ""}other visible ${target.localName} elements like it`;
  if (others.length < 2) {
    const lines = [`Too few to compare: ${others.length} ${label} on this page.`];
    return { check: { title: "Similar elements", lines }, differences: [], outliers: [] };
  }

  const measured = [target, ...others].map((element) => ({
    element,
    values: takeSnapshot(element).values,
  }));
  // Without a border there is still a border colour, but nobody can see it.
  const allHaveBorders = measured.every(({ values }) => /[1-9]/.test(values["border-width"]));
  const lines = [`Compared with ${others.length} ${label} on this page.`];
  if (target.matches(":hover")) lines.push("The pointer was over the picked element.");
  const differences: Difference[] = [];
  const outliers = new Set<Element>();

  for (const name of COMPARED) {
    if (name === "border-color" && !allHaveBorders) continue;
    const counts = new Map<string, number>();
    for (const { values } of measured) {
      counts.set(values[name], (counts.get(values[name]) ?? 0) + 1);
    }
    if (counts.size === 1) continue;
    const [[common, count] = ["", 0]] = [...counts].sort(([, a], [, b]) => b - a);
    const actual = measured[0]?.values[name] ?? "";
    if (count <= measured.length / 2) {
      lines.push(`${name}: no common value. This one has ${actual}.`);
      continue;
    }
    for (const { element, values } of measured) {
      if (values[name] !== common) outliers.add(element);
    }
    const isDifferent = actual !== common;
    if (isDifferent) differences.push({ name, common, actual });
    const rest = measured.length - count - (isDifferent ? 1 : 0);
    lines.push(
      `${name}: ${count} of ${measured.length} have ${common}, ` +
        `this one ${isDifferent ? `has ${actual}` : "too"}.` +
        (rest > 0 ? ` ${rest} ${rest === 1 ? "other differs" : "others differ"}.` : ""),
    );
  }
  if (outliers.size === 0 && lines.length === 1) lines.push("All measured values are the same.");
  return {
    check: { title: "Similar elements", lines },
    differences,
    outliers: [...outliers],
  };
}

function findSimilar(target: Element): Element[] {
  const root = target.getRootNode() as Document | ShadowRoot;
  // Any two divs have little in common, so elements without a meaning must share a class.
  const needsClass = target.localName === "div" || target.localName === "span";
  return [...root.querySelectorAll(CSS.escape(target.localName))]
    .filter(
      (element) =>
        element !== target &&
        element.getAttribute("type") === target.getAttribute("type") &&
        element.getAttribute("role") === target.getAttribute("role") &&
        (!needsClass || [...target.classList].some((name) => element.classList.contains(name))) &&
        element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) &&
        element.getBoundingClientRect().width > 0,
    )
    .slice(0, LIMIT);
}
