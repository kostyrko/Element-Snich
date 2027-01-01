import { expect, test } from "@playwright/test";
import type { Report } from "../../src/page/report.ts";
import { FORMATS } from "../../src/page/report-formats.ts";
import { readRetestItems } from "../../src/page/retest.ts";
import { VALUE_NAMES, type ValueName } from "../../src/page/snapshot.ts";

const report: Report = {
  snapshot: {
    element: "button",
    viewport: { width: 1280, height: 800, pixelRatio: 2 },
    hovered: true,
    transformed: false,
    values: Object.fromEntries(VALUE_NAMES.map((name) => [name, "16px"])) as Record<
      ValueName,
      string
    >,
  },
  locator: [["button", 1, 1]],
  expected: { "font-size": { typed: "14", value: "14px" }, color: { typed: "brand" } },
  note: "With `code`, a | and\na second line",
  checks: [],
  hoverValues: ["color"],
};

for (const [name, format] of Object.entries(FORMATS)) {
  // A test is for a program to run, and has no data for Retest.
  if (name === "Playwright test") continue;
  test(`${name} can be read back, also with several findings`, () => {
    const { items, skipped } = readRetestItems(
      format([report, { ...report, expected: {}, note: "" }, { ...report, testId: "buy" }]),
    );
    expect(items).toHaveLength(2);
    expect(skipped).toBe(1);
    expect(items[0]).toEqual({
      number: 1,
      element: "button",
      locator: [["button", 1, 1]],
      viewport: { width: 1280, height: 800 },
      hovered: true,
      note: report.note,
      expected: report.expected,
      hoverValues: ["color"],
      before: { "font-size": "16px", color: "16px" },
    });
    expect(items[1]).toMatchObject({ number: 3, testId: "buy" });
  });

  test(`${name} without an expected result has nothing to retest`, () => {
    expect(readRetestItems(format([{ ...report, expected: {}, note: "" }])).items).toEqual([]);
  });
}

for (const [name, text] of [
  ["nothing", ""],
  ["other text", "The button is too small"],
  ["broken JSON", 'Retest data: `[{"element":`'],
  ["other JSON", '{"retest":[null,1,"a",{"element":1},{"element":"a","locator":[]}]}'],
  ["a broken place", '{"retest":[{"element":"a","locator":[["a","1",1]],"note":"x"}]}'],
] as const) {
  test(`reading ${name} gives nothing`, () => {
    expect(readRetestItems(text).items).toEqual([]);
  });
}

test("properties that we don't know are left out", () => {
  const [item] = readRetestItems(
    JSON.stringify([
      {
        element: "a",
        locator: [["a", 1, 1]],
        note: "x",
        expected: { "background-image": { typed: "x" }, __proto__: { typed: "x" }, color: 5 },
      },
    ]),
  ).items;
  expect(item?.expected).toEqual({});
});

test("a report is still read after a tool has rendered or wrapped it", () => {
  const markdown = FORMATS["Bug ticket"]([{ ...report, note: "a\u2028b `c`" }]);
  expect(readRetestItems(markdown.replaceAll("`", "")).items).toHaveLength(1);
  const json = FORMATS.JSON([report]);
  expect(readRetestItems(`See:\n\`\`\`json\n${json}\n\`\`\`\n`).items).toHaveLength(1);
});
