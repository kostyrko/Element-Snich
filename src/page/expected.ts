import type { Expectation } from "./report.ts";
import type { Snapshot, ValueName } from "./snapshot.ts";

const LENGTHS = new Set<ValueName>([
  "width",
  "height",
  "font-size",
  "padding",
  "margin",
  "border-width",
]);

/**
 * Reads what the tester typed the way the browser would, so "#fff" can be compared with
 * "rgb(255, 255, 255)" and "16" with "16px". The probe is a hidden element of our own.
 */
export function readExpected(
  name: ValueName,
  input: string,
  { values }: Snapshot,
  probe: HTMLElement,
): Expectation {
  const typed = input.trim();
  const text = addPixels(name, typed);
  const unreadable = { typed };

  if (name === "width" || name === "height") {
    return /^\d*\.?\d+px$/.test(text)
      ? { typed, value: `${Number.parseFloat(text)}px` }
      : unreadable;
  }
  // These depend on the page's own rules or layout, which the probe doesn't have.
  if (/var\(|\b(inherit|initial|unset|revert|revert-layer|auto|bolder|lighter)\b/i.test(text))
    return unreadable;
  if (name === "font-size" && !/^[\d.]+(px|pt|rem)$/i.test(text)) return unreadable;

  probe.style.cssText = "border-style: solid";
  probe.style.fontSize = values["font-size"];
  probe.style.color = values.color;
  probe.style.removeProperty(name);
  probe.style.setProperty(name, text);
  if (probe.style.getPropertyValue(name) === "") return unreadable;
  const value = getComputedStyle(probe).getPropertyValue(name);
  return value.includes("%") ? unreadable : { typed, value };
}

function addPixels(name: ValueName, text: string): string {
  if (LENGTHS.has(name)) return text.replace(/(?<=^|\s)-?\d*\.?\d+(?=\s|$)/g, "$&px");
  // In CSS a bare line height multiplies the font size. Nobody means 20 times, so read 20 as 20px.
  if (name === "line-height" && Number(text) >= 4) return `${text}px`;
  return text;
}
