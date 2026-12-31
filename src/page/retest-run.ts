import { uniqueTestId } from "./dom.ts";
import { follow } from "./locator.ts";
import { compare, formatSize, line, passes, row } from "./report.ts";
import type { RetestItem } from "./retest.ts";
import { settle, takeSnapshot, type ValueName } from "./snapshot.ts";

export type Outcome = "Fail" | "Not found" | "Can't compare" | "Check by eye" | "Pass";
// The order in which the results are shown.
export const OUTCOMES: Outcome[] = ["Fail", "Not found", "Can't compare", "Check by eye", "Pass"];

export interface RetestResult {
  number: number;
  item: RetestItem;
  element?: Element;
  outcome: Outcome;
  values: { name: ValueName; before: string; now: string; expected: string; result: Outcome }[];
  remarks: string[];
}

/** Looks for the element of an earlier report. It has to be of the same type, at the same place. */
export function findAgain({ element, testId, locator }: RetestItem): Element | undefined {
  const byTestId =
    testId === undefined
      ? undefined
      : document.querySelector(`[data-testid="${CSS.escape(testId)}"]`);
  const found = byTestId && uniqueTestId(byTestId) ? byTestId : follow(locator);
  return found?.localName === element ? found : undefined;
}

/** Measures the element now, and compares it with what the tester expected then. */
export async function retest(
  number: number,
  item: RetestItem,
  element: Element | undefined,
): Promise<RetestResult> {
  const base = { number, item, values: [], remarks: [] };
  if (!element?.isConnected) return { ...base, outcome: "Not found" };
  await settle(element);

  const snapshot = takeSnapshot(element);
  const names = Object.keys(item.expected) as ValueName[];
  const values = names.map((name) => {
    const { typed = "", value } = item.expected[name] ?? {};
    const now = snapshot.values[name];
    return {
      name,
      before: item.before[name] ?? "",
      now,
      expected: value ?? typed,
      result: outcomeOf(compare(now, value)),
    };
  });
  const remarks: string[] = [];
  if (item.hovered !== snapshot.hovered) {
    remarks.push(
      item.hovered
        ? "The pointer was over the element then, but not now."
        : "The pointer is over the element now, but wasn't then.",
    );
  }
  const worst = OUTCOMES.find((outcome) => values.some(({ result }) => result === outcome));
  return { ...base, element, values, remarks, outcome: worst ?? "Check by eye" };
}

function outcomeOf(result: string): Outcome {
  if (passes(result)) return "Pass";
  return result === "Can't compare" ? "Can't compare" : "Fail";
}

export const retestTitle = ({ item }: RetestResult) =>
  line(item.note.split("\n")[0] ?? "") ||
  `${item.element}: ${Object.keys(item.expected).join(", ")}`;

export function summarize(results: RetestResult[]): string {
  return OUTCOMES.flatMap((outcome) => {
    const count = results.filter((result) => result.outcome === outcome).length;
    return count > 0 ? [`${outcome}: ${count}`] : [];
  }).join(", ");
}

/** Says so when the window has another size than in the report, because layouts depend on it. */
export function windowWarning(items: RetestItem[]): string {
  const now = { width: innerWidth, height: innerHeight };
  const other = items.find(({ viewport }) => viewport.width !== now.width);
  return other
    ? `The report was made in a window of ${formatSize(other.viewport)}. This one is ${formatSize(now)}.`
    : "";
}

export function retestToMarkdown(results: RetestResult[]): string {
  return [
    "# Retest",
    "",
    summarize(results),
    `Viewport: ${formatSize({ width: innerWidth, height: innerHeight })}`,
    ...results.flatMap((result) => [
      "",
      `## ${result.number}. ${result.outcome}: ${retestTitle(result)}`,
      ...result.remarks.flatMap((remark) => ["", remark]),
      ...(result.values.length > 0
        ? [
            "",
            "| Property | Before | Now | Expected | Result |",
            "| --- | --- | --- | --- | --- |",
            ...result.values.map(({ name, before, now, expected, result: outcome }) =>
              row([name, before, now, expected, outcome]),
            ),
          ]
        : []),
    ]),
  ].join("\n");
}
