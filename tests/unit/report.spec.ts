import { expect, test } from "@playwright/test";
import {
  compare,
  type Report,
  toJson,
  toMarkdown,
  toPrompt,
  withAlpha,
} from "../../src/page/report.ts";

const report: Report = {
  snapshot: {
    element: "x`|y",
    viewport: { width: 1280, height: 800, pixelRatio: 2 },
    hovered: false,
    transformed: false,
    values: {
      width: "160px",
      height: "40px",
      "font-family": 'A\\|B"',
      "font-size": "14px",
      "font-weight": "400",
      "line-height": "normal",
      color: "rgb(0, 0, 0)",
      "background-color": "rgba(0, 0, 0, 0)",
      padding: "0px",
      margin: "0px",
      "border-width": "0px",
      "border-style": "none",
      "border-color": "rgb(0, 0, 0)",
    },
  },
  locator: [
    ["html", 1, 1],
    ["button", 2, 3],
  ],
  expected: {},
  note: "",
  checks: [],
};

for (const [measured, expected, result] of [
  ["16px", "14px", "2 px larger than expected"],
  ["14px", "16px", "2 px smaller than expected"],
  ["10.3px", "10px", "0.3 px larger than expected"],
  ["-4px", "4px", "8 px smaller than expected"],
  ["16px", "16px", "Matches"],
  ["normal", "20px", "Different"],
  ["rgb(0, 0, 0)", "rgba(0, 0, 0, 0.5)", "Different"],
  ["oklch(1 0 0)", "rgb(255, 255, 255)", "Can't compare"],
  ['"Open Sans", Arial', '"open sans"', "First font matches"],
  ["Arial, Verdana", "arial, verdana", "Matches"],
  ["16px", undefined, "Can't compare"],
] as const) {
  test(`${measured} against ${expected}: ${result}`, () => {
    expect(compare(measured, expected)).toBe(result);
  });
}

test("alpha is spelled out for colours that aren't opaque", () => {
  expect(withAlpha("rgb(1, 2, 3)")).toBe("rgb(1, 2, 3)");
  expect(withAlpha("rgba(0, 0, 0, 0)")).toBe("rgba(0, 0, 0, 0) (transparent, alpha 0)");
  // Borders can have a colour for each side.
  expect(withAlpha("rgba(0, 0, 0, 0) rgb(1, 2, 235)")).toBe("rgba(0, 0, 0, 0) rgb(1, 2, 235)");
  expect(withAlpha("oklch(0.5 0.1 20 / 0.25)")).toBe("oklch(0.5 0.1 20 / 0.25) (alpha 0.25)");
});

test("texts from the page can't break the Markdown", () => {
  const markdown = toMarkdown([
    {
      ...report,
      expected: { "font-family": { typed: "Arial", value: "Arial" } },
    },
  ]);
  expect(markdown).toContain("- Element: `x |y`");
  expect(markdown).toContain('| font-family | A\\\\\\|B" | Arial | Different |');
});

test("the prompt asks for the expected result when there is none", () => {
  expect(toPrompt([report])).toContain("Ask for the expected result");
  expect(toPrompt([{ ...report, note: "Bigger" }])).toContain("Suggest the smallest fix");
});

test("JSON has the test ID only when it was agreed to", () => {
  expect(JSON.parse(toJson([report])).findings[0].element).toEqual({
    type: "x`|y",
    place: "html > button:nth-of-type(2)",
  });
  expect(JSON.parse(toJson([{ ...report, testId: "a" }])).findings[0].element).toEqual({
    type: "x`|y",
    testId: "a",
    place: "html > button:nth-of-type(2)",
  });
});
