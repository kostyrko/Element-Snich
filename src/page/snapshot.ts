// An allowlist. Leave out properties that can hold a URL, such as background-image.
export const STYLE_NAMES = [
  "font-family",
  "font-size",
  "font-weight",
  "line-height",
  "color",
  "background-color",
  "padding",
  "margin",
  "border-width",
  "border-style",
  "border-color",
] as const;

export type StyleName = (typeof STYLE_NAMES)[number];
export const VALUE_NAMES = ["width", "height", ...STYLE_NAMES] as const;
export type ValueName = (typeof VALUE_NAMES)[number];

/** Plain values read once, so a picked result never changes behind the tester's back. */
export interface Snapshot {
  element: string;
  viewport: { width: number; height: number; pixelRatio: number };
  /** Pages often change an element's style while the pointer is over it. */
  hovered: boolean;
  /** Size as drawn, because the page scales or rotates the element. Its styles don't include that. */
  transformed: boolean;
  values: Record<ValueName, string>;
}

export function takeSnapshot(element: Element): Snapshot {
  const rect = element.getBoundingClientRect();
  // Undo CSS zoom, as computed styles do.
  const width = rect.width / element.currentCSSZoom;
  const height = rect.height / element.currentCSSZoom;
  const computed = getComputedStyle(element);
  const styles = Object.fromEntries(
    STYLE_NAMES.map((name) => [name, computed.getPropertyValue(name)]),
  ) as Record<StyleName, string>;

  return {
    element: element.localName,
    viewport: { width: innerWidth, height: innerHeight, pixelRatio: round(devicePixelRatio) },
    hovered: element.matches(":hover"),
    // Layout sizes are whole numbers, so a difference below 1 is only rounding.
    transformed:
      element instanceof HTMLElement &&
      element.offsetWidth > 0 &&
      Math.max(Math.abs(width - element.offsetWidth), Math.abs(height - element.offsetHeight)) >= 1,
    values: { width: `${round(width)}px`, height: `${round(height)}px`, ...styles },
  };
}

/** Waits until transitions and animations on the element are over, so no in-between value is read. */
export async function settle(element: Element) {
  const finite = element
    .getAnimations()
    .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity);
  const timeout = new Promise((done) => setTimeout(done, SETTLE_LIMIT_MS));
  await Promise.race([Promise.allSettled(finite.map(({ finished }) => finished)), timeout]);
}

const SETTLE_LIMIT_MS = 2000;
const round = (value: number) => Math.round(value * 100) / 100;
