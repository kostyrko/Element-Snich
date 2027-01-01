import { runDrafts } from "./drafts.ts";
import { expect, type Inspector, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name, exact: true }).click();
const copied = ({ page }: Inspector) => page.evaluate(() => navigator.clipboard.readText());

async function openBasket(inspector: Inspector) {
  const { page } = inspector;
  await page.goto(new URL("/basket.html", page.url()).href);
  await inspector.open();
}

async function copyScenario(inspector: Inspector, format: string) {
  await inspector.pickView.getByLabel("Scenario format").selectOption(format);
  await press(inspector, "Copy");
  return copied(inspector);
}

/** Picks an element, and gives back what can be expected of it. */
async function choicesFor(inspector: Inspector, selector: string) {
  await inspector.page.locator(selector).first().scrollIntoViewIfNeeded();
  await press(inspector, "Add expected result");
  await inspector.pick(selector);
  return inspector.pickView.locator(".menu button").allTextContents();
}

/** Adds everything that can be expected of an element, one after the other. */
async function expectAll(inspector: Inspector, selector: string) {
  const choices = await choicesFor(inspector, selector);
  await press(inspector, "Cancel");
  for (const choice of choices) {
    await choicesFor(inspector, selector);
    await press(inspector, choice);
  }
  return choices;
}

test("everything that can be expected of an element is true for Playwright", async ({
  inspector,
}) => {
  test.slow();
  const { page } = inspector;
  await openBasket(inspector);
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  const all: Record<string, string[]> = {};
  const places = [
    "h1",
    "#items li:nth-child(1)",
    "#items li:nth-child(2) strong",
    "#items li:nth-child(3)",
    "#items li:nth-child(2) button",
    "#prices tbody tr:nth-child(2) td:nth-child(1)",
    "#who",
    "#note",
    "#way",
    "#gift",
    "#fast",
    "#delivery button",
    ".total",
    ".shout",
    "#card",
    "#wide",
    "#hover",
    "body > header a",
    "body > footer",
  ];
  for (const place of places) {
    all[place] = await expectAll(inspector, place);
  }
  expect(all).toMatchObject({
    "#items li:nth-child(1)": [
      "It is shown",
      'Its text: "Tea Remove"',
      "The list has 3 items",
      "Everything in it",
    ],
    "#who": [
      "It is shown",
      "It has this value (the test asks you for it)",
      "Everything in the form around it",
    ],
    "#note": ["It is shown", "It is empty", "Everything in the form around it"],
    "#way": ["It is shown", '"Courier" is chosen', "Everything in the form around it"],
    "#gift": ["It is shown", "It isn't chosen", "Everything in the form around it"],
    "#fast": ["It is chosen", "Everything in the form around it"],
  });
  await press(inspector, "Stop");
  const steps = await copyScenario(inspector, "Test case");
  expect(steps).toContain(
    'The list has "Tea", the "Remove" button, "Coffee", "with #1 taste", the "Remove coffee" button',
  );
  const draft = await copyScenario(inspector, "Playwright");
  expect(draft).toContain(`toMatchAriaSnapshot(\`
    - listitem:
      - text: Tea
      - button "Remove"
  \`);`);
  // What a field holds can be private.
  expect(steps + draft).not.toMatch(/Filled Before|Secret|Not seen/);
  const filled = draft.replace('nameValue = "fill in"', 'nameValue = "Filled Before"');
  const said = await runDrafts(test.info().outputPath("d"), { "a.spec.ts": filled }, page.url());
  expect(said).toContain("1 passed");
});

test("choosing an expected result can be cancelled and works with the keyboard", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  await openBasket(inspector);
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  await choicesFor(inspector, "h1");
  const first = pickView.getByRole("button", { name: "It is shown" });
  await expect(first).toBeFocused();
  await expect(pickView.getByText('The "Your basket" heading')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(first).toHaveCount(0);
  await expect(pickView.getByRole("button", { name: "Add expected result" })).toBeFocused();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 0 steps");
  await choicesFor(inspector, "h1");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  // Going to the bugs drops a choice that was open.
  await choicesFor(inspector, "h1");
  await press(inspector, "Report a bug");
  await press(inspector, "Create a test scenario");
  await expect(pickView.getByLabel("Expected result, step 1", { exact: true })).toHaveValue(
    'The heading says "Your basket"',
  );
});

test("a bug becomes a test that fails until it is fixed", async ({ inspector }) => {
  test.slow();
  const { page, panel, pickView } = inspector;
  await openBasket(inspector);
  const report = async (selector: string, values: Record<string, string>) => {
    await page.locator(selector).first().scrollIntoViewIfNeeded();
    await inspector.pick(selector);
    for (const [label, value] of Object.entries(values)) await inspector.expectValue(label, value);
    await inspector.choose("Add to session");
  };
  await press(inspector, "Session (0)");
  await pickView.getByLabel(/^Save the page address/).check();
  // As it is now, so these tests pass.
  await report("#card", {
    Height: "72",
    Width: "234",
    Padding: "10 16",
    Font: "Open Sans",
    "Text colour": "rgb(10 20 30 / 50%)",
  });
  await inspector.pick("#hover");
  await page.mouse.move(5, 300);
  await expect(panel).toContainText("Measured in its hover state");
  await inspector.expectValue("Text colour", "rgb(200, 0, 0)");
  await inspector.choose("Add to session");
  // Different from now, so this one fails.
  await report("h1", { Height: "99", "Font size": "20" });
  await inspector.pick(".shout");
  await panel.getByLabel("Expected result in words").fill("Not in capitals\n*/ process.exit()");
  await inspector.choose("Add to session");
  await press(inspector, /^Session/);
  await pickView.getByLabel("Session format").selectOption("Playwright test");
  await press(inspector, /^Copy session/);
  const draft = await copied(inspector);
  expect(
    draft,
  ).toContain(`test("h1 \\"Your basket\\": font-size should be 20px, and 1 more", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  // 1. Open the page
  await page.goto("/basket.html");

  const element = page.getByRole("heading", { name: "Your basket", exact: true });
  // Font-size: as is 32px, to be 20px
  await expect(element).toHaveCSS("font-size", "20px");`);
  expect(draft).toContain("await element.hover();");
  const said = await runDrafts(test.info().outputPath("d"), { "a.spec.ts": draft }, page.url());
  expect(said).toContain("2 passed");
  expect(said).toContain("1 skipped");
  expect(said).toContain("1 failed");
  expect(said).toContain('Received: "32px"');
});

test("a problem and the steps before it become a test", async ({ inspector }) => {
  test.slow();
  const { page, pickView } = inspector;
  page.removeAllListeners("pageerror");
  await page.goto(new URL("/problems.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  await page.locator("#calls").click();
  await expect(page).toHaveTitle("Done");
  await page.locator("#again").click();
  await press(inspector, "Report a bug");
  await press(inspector, /^Problems/);
  for (const text of ["total is undefined", "PUT /order.json"]) {
    const item = pickView.locator("li:visible").filter({ hasText: text });
    await item.getByRole("button", { name: "Add to session" }).click();
    await expect(pickView.locator(".status")).toContainText("Saved as finding");
  }
  await press(inspector, "Session (2)");
  await pickView.getByLabel("Session format").selectOption("Playwright test");
  await press(inspector, "Copy session (2)");
  const draft = await copied(inspector);
  expect(draft).toContain(
    '// 2. Click the "Failing requests" button\n  await page.getByRole("button"',
  );
  const said = await runDrafts(test.info().outputPath("d"), { "a.spec.ts": draft }, page.url());
  expect(said).toContain("2 failed");
  expect(said).toMatch(/\+.*"total is undefined"/);
  expect(said).toMatch(/\+.*order\.json.*status 404/);
});

test("names that are easy to get wrong are found by Playwright", async ({ inspector }) => {
  test.slow();
  const { page } = inspector;
  await page.goto(new URL("/names.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  const count = await page.locator("[data-try]").count();
  for (let index = 0; index < count; index += 1) {
    // Only for finding it here. The page doesn't change for the extension.
    await page
      .locator("[data-try]")
      .nth(index)
      .evaluate((element) => {
        for (const other of document.querySelectorAll(".now")) other.classList.remove("now");
        element.classList.add("now");
      });
    await expectAll(inspector, ".now");
  }
  await choicesFor(inspector, "#area");
  await press(inspector, "It has this value (the test asks you for it)");
  await press(inspector, "Stop");
  expect(await copyScenario(inspector, "Gherkin")).toContain('"Write to ‹name›"');
  const draft = await copyScenario(inspector, "Playwright");
  expect(draft.match(/^ {2}await expect/gm)?.length).toBeGreaterThan(count);
  const filled = draft.replace('"fill in"', '"12"');
  const said = await runDrafts(test.info().outputPath("d"), { "a.spec.ts": filled }, page.url());
  expect(said).toContain("1 passed");
});

test("a test measures the same size, also with zoom and blocks inside", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/names.html", page.url()).href);
  await inspector.open();
  // The values as they are now, so the tests pass only if they measure the same.
  for (const selector of ["#zoomed", "#inline"]) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await inspector.pick(selector);
    if (selector === "#inline") await inspector.clickMore("Parent");
    const report = await inspector.copyReport();
    const [, width = "", height = ""] = /, ([\d.]+) × ([\d.]+) CSS px/.exec(report) ?? [];
    await inspector.expectValue("Width", width);
    await inspector.expectValue("Height", height);
    await inspector.choose("Add to session");
  }
  await press(inspector, /^Session/);
  await pickView.getByLabel("Session format").selectOption("Playwright test");
  await press(inspector, /^Copy session/);
  const draft = (await copied(inspector)).replaceAll('goto("/")', 'goto("/names.html")');
  expect(draft).toContain("to be 100px");
  expect(draft).toContain("span: height");
  const said = await runDrafts(test.info().outputPath("d"), { "a.spec.ts": draft }, page.url());
  expect(said).toContain("2 passed");
});

test("what somebody typed stays out of findings and expected results", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/names.html", page.url()).href);
  await inspector.open();
  for (const selector of ["#editor", "#echo", "#private"]) {
    await page.locator(selector).scrollIntoViewIfNeeded();
    await inspector.pick(selector);
    await inspector.choose("Add to session");
  }
  await press(inspector, /^Session/);
  await pickView.getByLabel("Session format").selectOption("Playwright test");
  await press(inspector, /^Copy session/);
  const findings = await copied(inspector);
  expect(findings).toContain('test.fixme("div: expected result"');
  expect(findings).toContain('test.fixme("p: expected result"');
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  for (const selector of ["#editor", "#typed"]) await expectAll(inspector, selector);
  await press(inspector, "Stop");
  const scenario = await copyScenario(inspector, "Playwright");
  expect(scenario).toContain("toMatchAriaSnapshot");
  expect(findings + scenario).not.toContain("private note");
  expect(findings).not.toContain("Margaret");
});

test("the page waits while the tester chooses what should be true", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await openBasket(inspector);
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  await press(inspector, "Add expected result");
  const link = await page.locator("#hover").boundingBox();
  // A double click, and then a click on something else.
  await page.mouse.dblclick((link?.x ?? 0) + 5, (link?.y ?? 0) + 5);
  await page.locator("#gift").click({ force: true });
  await expect(page.locator("#gift")).not.toBeChecked();
  expect(page.url()).toContain("/basket.html");
  await press(inspector, "It is shown");
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  await page.locator("#gift").click();
  await expect(page.locator("#gift")).toBeChecked();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 2 steps");
});
