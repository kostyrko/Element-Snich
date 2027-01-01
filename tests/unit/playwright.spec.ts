import { expect, test } from "@playwright/test";
import { bugsToPlaywright } from "../../src/page/playwright-bugs.ts";
import type { Report } from "../../src/page/report.ts";
import { NO_SCENARIO, type Scenario } from "../../src/page/scenario.ts";
import { VALUE_NAMES, type ValueName } from "../../src/page/snapshot.ts";
import { scenarioToPlan } from "../../src/page/test-plan.ts";

const values = Object.fromEntries(VALUE_NAMES.map((name) => [name, "32px"])) as Record<
  ValueName,
  string
>;
const report: Report = {
  snapshot: {
    element: "button",
    viewport: { width: 1280, height: 720, pixelRatio: 2 },
    hovered: true,
    transformed: false,
    hasCssSize: true,
    values: { ...values, color: "oklch(0.5 0.1 20)" },
  },
  locator: [
    ["html", 1, 1],
    ["button", 2, 3],
  ],
  target: { by: "role", value: "button", name: "Pay", isExact: true },
  expected: { height: { typed: "40", value: "40px" } },
  note: "",
  checks: [],
};

test("a finding becomes a test with the page, the steps and the expected values", () => {
  const recording = {
    startPath: "/shop",
    steps: [
      {
        kind: "action" as const,
        text: 'Type <email> in the "Email" field',
        actions: [
          {
            type: "fill" as const,
            target: { by: "label" as const, value: "Email" },
            value: "email",
          },
        ],
      },
      { kind: "action" as const, text: "Wait for the message" },
    ],
  };
  expect(bugsToPlaywright([{ ...report, recording, steps: [] }])).toBe(
    `import { expect, test } from "@playwright/test";

// A draft from Element Snitch. Each test should fail until its bug is fixed. Run it before the
// fix: if it passes, a step is missing. Keep it after the fix, so that the bug can't come back.
// Set baseURL in playwright.config.ts to the site that you test.

// What you type isn't recorded, so fill it in.
const emailValue = "fill in";

test("button \\"Pay\\": height should be 40px", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });

  // 1. Open the page
  await page.goto("/shop");

  // 2. Type <email> in the "Email" field
  await page.getByLabel("Email").fill(emailValue);

  // 3. Wait for the message
  // Write this step by hand.

  const element = page.getByRole("button", { name: "Pay", exact: true });
  // Height: as is 32px, to be 40px
  await expect(element).toHaveCSS("height", "40px");
});
`,
  );
});

test("what a test can't check is a comment, and a test without a check doesn't pass", () => {
  const color = { typed: "#fff", value: "rgb(255, 255, 255)" };
  const margin = { typed: "auto" };
  const text = bugsToPlaywright([
    { ...report, expected: { color, margin }, note: "Not grey\u2028process.exit() // `a`" },
    { ...report, expected: {} },
  ]);
  expect(text.match(/test\.fixme\(/g)).toHaveLength(2);
  expect(text).toContain("to be auto. Write this check by hand.");
  expect(text).not.toContain("toHaveCSS");
  expect(text).toContain("there is nothing to check yet");
  expect(text).not.toMatch(/^process/m);
});

test("findings with the same title and from an earlier version still make a file that runs", () => {
  const { target: _, snapshot, ...rest } = report;
  const { hasCssSize: __, ...old } = snapshot;
  const text = bugsToPlaywright([
    { ...rest, snapshot: old },
    { ...rest, snapshot: old },
  ]);
  expect(text).toContain('test("button: height should be 40px (2)"');
  expect(text).toContain('page.locator("html > button:nth-of-type(2)")');
  expect(text).toContain("getBoundingClientRect().height)).toBeCloseTo(40, 1);");
  expect(text).toContain("The report has no page address.");
});

test("a scenario becomes a plan in the form of Playwright's planner", () => {
  const scenario: Scenario = {
    ...NO_SCENARIO,
    name: "Pay by card",
    startPath: "/shop",
    steps: [
      { kind: "expected", text: "The form is empty" },
      { kind: "action", text: 'Type <email> in the "Email" field' },
      { kind: "action", text: " " },
      { kind: "action", text: 'Click the "Pay" button' },
      { kind: "expected", text: 'The "Thank you" heading is shown' },
    ],
  };
  expect(scenarioToPlan(scenario)).toContain(`## Test Scenarios

### 1. Pay by card

**Seed:** \`tests/seed.spec.ts\`

#### 1.1. Pay by card

**File:** \`tests/pay-by-card.spec.ts\`

**Test data:** what the tester typed isn't recorded. Choose a value for each of these, and use the same one everywhere:
  - \`<email>\`

**Steps:**
  1. Open the page /shop
    - expect: The form is empty
  2. Type \`<email>\` in the "Email" field
  3. Click the "Pay" button
    - expect: The "Thank you" heading is shown
`);
});
