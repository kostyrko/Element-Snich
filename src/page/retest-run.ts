import { uniqueTestId } from "./dom.ts";
import { follow } from "./locator.ts";
import { compare, formatSize, line, passes, row } from "./report.ts";
import type { NumberedItem, RetestItem } from "./retest.ts";
import { settle, takeSnapshot, type ValueName } from "./snapshot.ts";

export type Outcome =
  "Fail" | "Not found" | "Other page" | "Can't compare" | "Check by eye" | "Pass";
// The order in which the results are shown.
export const OUTCOMES: Outcome[] = [
  "Fail",
  "Not found",
  "Other page",
  "Can't compare",
  "Check by eye",
  "Pass",
];

export interface RetestResult {
  item: NumberedItem;
  element?: Element;
  outcome: Outcome;
  values: { name: ValueName; before: string; now: string; expected: string; result: Outcome }[];
  remarks: string[];
}

/** Looks for the element of an earlier report. It has to be of the same type, at the same place. */
export function findAgain(item: RetestItem): Element | undefined {
  if (isFromOtherPage(item)) return undefined;
  const { element, testId, locator } = item;
  const byTestId =
    testId === undefined
      ? undefined
      : document.querySelector(`[data-testid="${CSS.escape(testId)}"]`);
  // The place still helps inside a shadow root, but never to accept another test ID.
  const found = byTestId && uniqueTestId(byTestId) ? byTestId : follow(locator);
  const hasTestId = testId === undefined || found?.getAttribute("data-testid") === testId;
  return found?.localName === element && hasTestId ? found : undefined;
}

/** Only the path, because the same page can be on a test server and on a live one. */
const isFromOtherPage = ({ address }: RetestItem) =>
  address !== undefined && URL.parse(address)?.pathname !== location.pathname;

/** Measures the element now, and compares it with what the tester expected then. */
export async function retest(
  item: NumberedItem,
  element: Element | undefined,
): Promise<RetestResult> {
  // The title shows only the first line.
  const details = item.note.split("\n").slice(1).map(line).filter(Boolean);
  const base = { item, values: [], remarks: details };
  if (item.problem !== undefined) {
    const remarks = [...details, "Do the same steps and look at Problems. It shouldn't be there."];
    return { ...base, outcome: "Check by eye", remarks };
  }
  if (!element?.isConnected) {
    return isFromOtherPage(item)
      ? { ...base, outcome: "Other page", remarks: [...details, `Reported on ${item.address}`] }
      : { ...base, outcome: "Not found" };
  }
  await settle(element);
  if (!element.checkVisibility({ visibilityProperty: true })) {
    const remarks = [...details, "It is on the page, but hidden. Show it and check again."];
    return { ...base, outcome: "Not found", remarks };
  }

  const snapshot = takeSnapshot(element);
  const names = Object.keys(item.expected) as ValueName[];
  const values = names.map((name) => {
    const { typed = "", value } = item.expected[name] ?? {};
    const now = snapshot.values[name];
    const isOnlyOnHover = item.hovered && !snapshot.hovered && item.hoverValues?.includes(name);
    return {
      name,
      before: item.before[name] ?? "",
      now,
      expected: value ?? typed,
      result: isOnlyOnHover ? "Check by eye" : outcomeOf(compare(now, value)),
    };
  });
  const remarks = [...details];
  if (values.some(({ result }) => result === "Check by eye")) {
    remarks.push("The report has values from when the pointer was over the element. It isn't now.");
  }
  if (element.localName !== item.element) {
    remarks.push(`This is a ${element.localName} element. The report is about ${item.element}.`);
  }
  const worst = OUTCOMES.find((outcome) => values.some(({ result }) => result === outcome));
  // Nobody has compared what the tester wrote in words.
  const outcome = worst === "Pass" && item.note !== "" ? "Check by eye" : worst;
  if (outcome === "Pass" && item.testId === undefined) {
    remarks.push("Found by its place on the page. Make sure that it is the same element.");
  }
  return { ...base, element, values, remarks, outcome: outcome ?? "Check by eye" };
}

function outcomeOf(result: string): Outcome {
  if (passes(result)) return "Pass";
  return result === "Can't compare" ? "Can't compare" : "Fail";
}

export const retestTitle = ({ item }: RetestResult) =>
  line(item.problem ?? "") ||
  line(item.note.split("\n")[0] ?? "") ||
  `${item.element}: ${Object.keys(item.expected).join(", ")}`;

export function summarize(results: RetestResult[], skipped: number): string {
  const counts = OUTCOMES.flatMap((outcome) => {
    const count = results.filter((result) => result.outcome === outcome).length;
    return count > 0 ? [`${outcome}: ${count}`] : [];
  });
  if (skipped > 0) counts.push(`Skipped, because nothing was expected: ${skipped}`);
  return counts.join(", ");
}

/** Says what can make the results wrong as a whole. */
export function retestWarning(items: RetestItem[]): string {
  const withoutAddress = items.length > 1 && items.some(({ address }) => address === undefined);
  return [
    windowWarning(items),
    withoutAddress
      ? "This report doesn't say which page each finding is from. Findings from other pages can be compared with the wrong element."
      : "",
  ]
    .filter(Boolean)
    .join(" ");
}

/** Layouts depend on the size of the window. */
function windowWarning(items: RetestItem[]): string {
  const now = { width: innerWidth, height: innerHeight };
  const other = items.find(({ viewport }) => viewport.width !== now.width);
  return other
    ? `The report was made in a window of ${formatSize(other.viewport)}. This one is ${formatSize(now)}.`
    : "";
}

export function retestToMarkdown(results: RetestResult[], skipped: number): string {
  return [
    "# Retest",
    "",
    summarize(results, skipped),
    `Viewport: ${formatSize({ width: innerWidth, height: innerHeight })}`,
    ...results.flatMap((result) => [
      "",
      `## ${result.item.number}. ${result.outcome}: ${retestTitle(result)}`,
      ...result.remarks.flatMap((remark) => ["", line(remark)]),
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
