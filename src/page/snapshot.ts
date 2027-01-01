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
  /** Such as "Chrome 140 on Windows". Findings saved by an earlier version don't have it. */
  browser?: string;
  viewport: { width: number; height: number; pixelRatio: number };
  /** Pages often change an element's style while the pointer is over it. */
  hovered: boolean;
  /** Size as drawn, because the page scales or rotates the element. Its styles don't include that. */
  transformed: boolean;
  /** Its size in CSS is the same, so a test can read it there. Often it leaves out the padding. */
  hasCssSize?: boolean;
  /** From CSS zoom, when it has one. The values are without it. */
  zoom?: number;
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
    ...browserName(),
    viewport: { width: innerWidth, height: innerHeight, pixelRatio: round(devicePixelRatio) },
    hovered: element.matches(":hover"),
    // Layout sizes are whole numbers, so a difference below 1 is only rounding.
    transformed:
      element instanceof HTMLElement &&
      element.offsetWidth > 0 &&
      Math.max(Math.abs(width - element.offsetWidth), Math.abs(height - element.offsetHeight)) >= 1,
    hasCssSize:
      [computed.width, computed.height].join() ===
      [width, height].map((size) => `${round(size)}px`).join(),
    ...(element.currentCSSZoom === 1 ? {} : { zoom: element.currentCSSZoom }),
    values: { width: `${round(width)}px`, height: `${round(height)}px`, ...styles },
  };
}

/** Only the name, the main version and the system, not the whole user agent text. */
function browserName() {
  const [, version] = /Chrome\/(\d+)/.exec(navigator.userAgent) ?? [];
  const [system] = /Windows|Mac OS|CrOS|Android|Linux/.exec(navigator.userAgent) ?? [];
  if (!version) return {};
  const names: Record<string, string> = { "Mac OS": "macOS", CrOS: "ChromeOS" };
  return { browser: `Chrome ${version}${system ? ` on ${names[system] ?? system}` : ""}` };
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
