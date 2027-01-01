import { expect, test } from "@playwright/test";
import {
  compare,
  type Report,
  readable,
  titleOf,
  toGherkin,
  toJson,
  toMarkdown,
  toPrompt,
} from "../../src/page/report.ts";
import { readRetestItems } from "../../src/page/retest.ts";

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
  expect(readable("rgb(1, 2, 3)")).toBe("#010203");
  expect(readable("rgba(0, 0, 0, 0)")).toBe("transparent");
  // Borders can have a colour for each side.
  expect(readable("rgba(0, 0, 0, 0) rgb(1, 2, 235)")).toBe("rgba(0, 0, 0, 0) #0102eb");
  expect(readable("oklch(0.5 0.1 20 / 0.25)")).toBe("oklch(0.5 0.1 20 / 0.25) (alpha 0.25)");
});

test("texts from the page can't break the Markdown", () => {
  const markdown = toMarkdown([
    {
      ...report,
      expected: { "font-family": { typed: "Arial", value: "Arial" } },
    },
  ]);
  expect(markdown).toContain("- Element: `x |y`, 160 × 40 CSS px");
  expect(markdown).toContain('- font-family: A\\|B" (different)');
});

test("the report reads like a tester's ticket", () => {
  const markdown = toMarkdown([
    {
      ...report,
      snapshot: { ...report.snapshot, element: "button", browser: "Chrome 140 on Windows" },
      address: "https://shop.example/cart",
      expected: {
        "font-size": { typed: "16", value: "16px" },
        height: { typed: "40px", value: "40px" },
      },
      note: "Same as the other buttons",
      checks: [{ title: "Similar elements", lines: ["font-size: 5 of 6 have 16px."] }],
    },
  ]);
  expect(markdown.slice(0, markdown.indexOf("\n### All measured values"))).toBe(
    `## button: font-size is 14px, should be 16px

### Where

- Page: https://shop.example/cart
- Element: \`button\`, 160 × 40 CSS px
- Place in the page: \`html > button:nth-of-type(2)\`

### Steps to reproduce

1. Open the page in a window of 1280 × 800 CSS px.
2. Find the \`button\` at the place given above.
3. Check its font-size and height.

### As is

- font-size: 14px (2 px smaller than expected)
- height: 40px (matches)
- Similar elements:
  - font-size: 5 of 6 have 16px.

### To be (expected)

- font-size: 16px
- height: 40px

Same as the other buttons

### Environment

- Browser: Chrome 140 on Windows
- Window: 1280 × 800 CSS px, device pixel ratio 2
- Pointer over the element: no
`,
  );
});

test("without an expectation, the report shows the main values and says what is missing", () => {
  const markdown = toMarkdown([report]);
  expect(markdown).toContain("### As is\n\n- width: 160px\n- height: 40px\n- font-size: 14px");
  expect(markdown).toContain("### To be (expected)\n\nNot filled in.");
});

test("the title counts the differences, and quotes words when nothing else differs", () => {
  const size = { typed: "16", value: "16px" };
  expect(titleOf({ ...report, expected: { "font-size": size, height: size }, note: "A" })).toBe(
    "x`|y: font-size is 14px, should be 16px, and 1 more",
  );
  expect(titleOf({ ...report, note: "Bigger\nand bolder" })).toBe("x`|y: expected “Bigger”");
});

test("reports copied before the ticket format can still be retested", () => {
  const item = {
    element: "button",
    locator: [["button", 1, 1]],
    viewport: { width: 1280, height: 800 },
    hovered: true,
    note: "",
    expected: { height: { typed: "40", value: "40px" } },
    before: { height: "36px" },
  };
  const old = `## Element report\n\n### Comparison\n\nRetest data: \`${JSON.stringify([item])}\``;
  expect(readRetestItems(old).items).toHaveLength(1);
});

test("Gherkin has a scenario that passes once the finding is fixed", () => {
  const gherkin = toGherkin([
    {
      ...report,
      snapshot: { ...report.snapshot, element: "button" },
      address: "https://shop.example/cart",
      expected: {
        "font-size": { typed: "16", value: "16px" },
        "font-family": { typed: '"Open Sans"', value: '"Open Sans"' },
      },
      note: 'Like the "Buy" button\n"""\nScenario: not a step',
      checks: [{ title: "Similar elements", lines: ["font-size: 5 of 6 have 16px."] }],
    },
  ]);
  expect(gherkin.slice(0, gherkin.indexOf("\n  # Retest data"))).toBe(
    String.raw`Feature: Element Snitch report

  Scenario: button: font-size is 14px, should be 16px, and 1 more
    # As is: font-size 14px. 2 px smaller than expected
    # As is: font-family A\|B". Different
    # Similar elements: font-size: 5 of 6 have 16px.
    Given the page "https://shop.example/cart" is open
    And the window is "1280 × 800 CSS px"
    When I look at the element "button" at "html > button:nth-of-type(2)"
    Then its font-size should be "16px"
    And its font-family should be "\"Open Sans\""
    And it should match this description:
      """
      Like the "Buy" button
      '''
      Scenario: not a step
      """
`,
  );
  expect(toGherkin([report])).toContain("    # To be: not filled in");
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
