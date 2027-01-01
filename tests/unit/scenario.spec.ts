import { expect, test } from "@playwright/test";
import { toGherkin, toMarkdown } from "../../src/page/report.ts";
import {
  addStep,
  mergeWithPrevious,
  NO_SCENARIO,
  type Scenario,
  type Step,
  scenarioToGherkin,
  scenarioToText,
} from "../../src/page/scenario.ts";
import { VALUE_NAMES, type ValueName } from "../../src/page/snapshot.ts";

const action = (text: string, field?: string): Step => ({
  kind: "action",
  text,
  ...(field ? { field } : {}),
});
const scenario: Scenario = {
  ...NO_SCENARIO,
  name: "Pay by card",
  startPath: "/shop",
  steps: [
    action('Type <email> in the "Email" field'),
    action('Click the "Pay" button'),
    { kind: "expected", text: 'The "Thank you" heading is shown' },
    action('Click the "Print" button'),
  ],
};

test("a numbered test case has each expected result under its step", () => {
  expect(scenarioToText(scenario)).toBe(`Test case: Pay by card

1. Open the page /shop
2. Type <email> in the "Email" field
3. Click the "Pay" button
   Expected: The "Thank you" heading is shown
4. Click the "Print" button
`);
});

test("Gherkin has a table for what was typed", () => {
  expect(scenarioToGherkin(scenario)).toBe(`Feature: Pay by card

  Scenario Outline: Pay by card
    Given I open the page /shop
    When I type <email> in the "Email" field
    And I click the "Pay" button
    Then the "Thank you" heading is shown
    When I click the "Print" button

    Examples:
      | email |
      | fill in |
`);
});

test("typing again in the same field replaces the step, but not after something else", () => {
  const typed = addStep([action("Clear", "a")], action("Type", "a"));
  expect(typed).toEqual([action("Type", "a")]);
  expect(addStep([...typed, action("Click")], action("Type", "a"))).toHaveLength(3);
});

test("only steps of the same kind can be joined", () => {
  const { steps } = scenario;
  expect(mergeWithPrevious(steps, 1)[0]?.text).toBe(
    'Type <email> in the "Email" field and click the "Pay" button',
  );
  expect(mergeWithPrevious(steps, 2)).toBe(steps);
});

test("recorded steps go in the ticket and in its Gherkin", () => {
  const values = Object.fromEntries(VALUE_NAMES.map((name) => [name, "16px"]));
  const report = {
    snapshot: {
      element: "button",
      viewport: { width: 1280, height: 800, pixelRatio: 2 },
      hovered: false,
      transformed: false,
      values: values as Record<ValueName, string>,
    },
    locator: [["button", 1, 1] as [string, number, number]],
    expected: {},
    note: "",
    checks: [],
    steps: ["Type <email> in the field", "Click Pay"],
  };
  expect(toMarkdown([report])).toContain("2. Type `<email>` in the field.\n3. Click Pay.\n4. Find");
  expect(toGherkin([report])).toContain(
    "    When I type <email> in the field\n    And I click Pay\n    And I look at the element",
  );
});
