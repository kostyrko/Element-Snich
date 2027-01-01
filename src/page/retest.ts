// What a report carries so that it can be checked again, and reading it back.
// A pasted report comes from outside, so nothing in it is trusted.
import type { Step } from "./locator.ts";
import type { Expectation } from "./report.ts";
import { VALUE_NAMES, type ValueName } from "./snapshot.ts";

export interface RetestItem {
  element: string;
  testId?: string;
  locator: Step[];
  viewport: { width: number; height: number };
  hovered: boolean;
  note: string;
  expected: Partial<Record<ValueName, Expectation>>;
  /** What was measured then, for the values that have an expectation. */
  before: Partial<Record<ValueName, string>>;
  /** Only when the tester included addresses. */
  address?: string;
  /** Values that were seen to change when the pointer left. */
  hoverValues?: ValueName[];
  /** For a finding about the whole page. */
  problem?: string;
}

/** With the finding's number in the report. */
export type NumberedItem = RetestItem & { number: number };

// Text copied from a rendered page has lost the backticks.
const LINE = /Retest data: `?(\[[^\n]*\])/g;
/** More than a package can have in its session.json. */
export const MAX_LENGTH = 10_000_000;
const MAX_ITEMS = 500;

const isWorthRetesting = ({ note, expected, problem }: RetestItem) =>
  problem !== undefined || note !== "" || Object.keys(expected).length > 0;

/** One line for the end of a Markdown report. Tables can't be read back once a tool reformats them. */
export function writeRetestLine(items: RetestItem[]): string[] {
  if (!items.some(isWorthRetesting)) return [];
  return ["", `Retest data: \`${JSON.stringify(items).replaceAll("`", "\\u0060")}\``];
}

/** Reads a report in any of our formats. Skips findings that don't say what was expected. */
export function readRetestItems(report: string): { items: NumberedItem[]; skipped: number } {
  if (report.length > MAX_LENGTH) return { items: [], skipped: 0 };
  const lines = [...report.matchAll(LINE)].flatMap(([, json = ""]) => parseList(json));
  // A JSON report can have a code fence or other text around it.
  const json = report.slice(report.search(/[[{]/), report.search(/[\]}][^\]}]*$/) + 1);
  const all = (lines.length > 0 ? lines : parseList(json)).slice(0, MAX_ITEMS);
  const items = all
    .flatMap((data, index) => readItem(data).map((item) => ({ ...item, number: index + 1 })))
    .filter(isWorthRetesting);
  return { items, skipped: all.length - items.length };
}

function parseList(json: string): unknown[] {
  try {
    const data: unknown = JSON.parse(json);
    if (Array.isArray(data)) return data;
    const list = isObject(data) ? data.retest : undefined;
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function readItem(data: unknown): RetestItem[] {
  if (!isObject(data) || typeof data.element !== "string" || !Array.isArray(data.locator))
    return [];
  const locator = data.locator.filter(isStep);
  if (locator.length !== data.locator.length || locator.length === 0) return [];
  const { viewport, expected, before } = data;
  const size = isObject(viewport) ? viewport : {};

  const wanted: RetestItem["expected"] = {};
  const measured: RetestItem["before"] = {};
  for (const name of VALUE_NAMES) {
    const expectation = isObject(expected) ? expected[name] : undefined;
    if (!isObject(expectation) || typeof expectation.typed !== "string") continue;
    const { typed, value } = expectation;
    wanted[name] = typeof value === "string" ? { typed, value } : { typed };
    const earlier = isObject(before) ? before[name] : undefined;
    if (typeof earlier === "string") measured[name] = earlier;
  }
  return [
    {
      element: data.element,
      ...(typeof data.testId === "string" ? { testId: data.testId } : {}),
      locator,
      viewport: { width: Number(size.width) || 0, height: Number(size.height) || 0 },
      hovered: data.hovered === true,
      note: typeof data.note === "string" ? data.note : "",
      expected: wanted,
      before: measured,
      ...(typeof data.address === "string" ? { address: data.address } : {}),
      ...(typeof data.problem === "string" ? { problem: data.problem } : {}),
      hoverValues: VALUE_NAMES.filter(
        (name) => Array.isArray(data.hoverValues) && data.hoverValues.includes(name),
      ),
    },
  ];
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isStep = (value: unknown): value is Step =>
  Array.isArray(value) &&
  value.length === 3 &&
  typeof value[0] === "string" &&
  Number.isInteger(value[1]) &&
  Number.isInteger(value[2]);
