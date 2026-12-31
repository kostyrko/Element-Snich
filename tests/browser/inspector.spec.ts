import { expect, test } from "./fixtures.ts";

test("I01: the copied report has the button's size and font size", async ({ inspector }) => {
  await inspector.open();
  await inspector.point("#buy");
  await expect(inspector.tooltip).toContainText("160 × 40 CSS px");
  await inspector.pick("#buy");

  const report = await inspector.copyReport();

  expect(report).toContain("- Element: `button`");
  expect(report).toContain("- Size: 160 × 40 CSS px");
  expect(report).toContain("- Viewport: 1280 × 800 CSS px");
  expect(report).toContain("- font-size: 14px");
  expect(report).toContain("- line-height: 20px");
  expect(report).not.toContain("FICTIONAL");
});

test("I02: picking doesn't click the button, and Esc gives the page back", async ({
  inspector,
}) => {
  const count = inspector.page.locator("#count");
  await inspector.open();
  await inspector.pick("#buy");
  await expect(inspector.panel).toBeVisible();
  await expect(inspector.outline).toBeVisible();
  await expect(count).toHaveText("0");

  await inspector.page.keyboard.press("Escape");
  await expect(inspector.host).toHaveCount(0);

  await inspector.pick("#buy");
  await expect(count).toHaveText("1");
});

test("the icon opens and closes the inspector three times without leaving copies", async ({
  inspector,
}) => {
  for (let round = 0; round < 3; round++) {
    await inspector.open();
    await inspector.clickIcon();
    await expect(inspector.host).toHaveCount(0);
  }
  await inspector.pick("#buy");
  await expect(inspector.page.locator("#count")).toHaveText("1");
});

test("a disabled button can be picked, and Pick again works from the keyboard", async ({
  inspector,
}) => {
  await inspector.page.locator("#buy").evaluate((button) => button.setAttribute("disabled", ""));
  await inspector.open();
  await inspector.pick("#buy");

  // The press never became a click. A key press right after it must still work.
  await inspector.button("Pick again").focus();
  await inspector.page.keyboard.press("Enter");
  await expect(inspector.panel).toBeHidden();
  await inspector.pick("#card");
  await expect(inspector.report).toHaveValue(/Element: `input`/);
  await expect(inspector.page.locator("#card")).not.toBeFocused();
});

test("I03: a replaced element is reported as lost, and its copy isn't read", async ({
  inspector,
}) => {
  const { page, panel } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await page.locator("#buy").evaluate((button) => {
    const copy = button.cloneNode(true) as HTMLElement;
    copy.style.fontSize = "20px";
    button.replaceWith(copy);
  });

  await expect(panel.locator(".notice")).toContainText("no longer on the page");
  await expect(inspector.outline).toBeHidden();
  await expect(inspector.button("Refresh values")).toHaveAttribute("aria-disabled", "true");
  await inspector.button("Refresh values").click({ force: true });
  expect(await inspector.copyReport()).toContain("- font-size: 14px");

  await inspector.button("Pick again").click();
  await inspector.pick("#buy");
  await expect(panel.locator(".notice")).toBeHidden();
  expect(await inspector.copyReport()).toContain("- font-size: 20px");
});

for (const selector of ["#card", "#buy", "body"]) {
  test(`I04: no format gives away page content when picking ${selector}`, async ({ inspector }) => {
    await inspector.open();
    if (selector === "body") {
      await inspector.pick("#buy");
      await inspector.button("Parent").click();
    } else await inspector.pick(selector);

    for (const format of ["Markdown", "JSON", "Prompt for AI"]) {
      const report = await inspector.copyReport(format);
      expect(report).toContain("1280");
      for (const secret of ["FICTIONAL", "token", "127.0.0.1", "http", "Buy", "Card", "<"]) {
        expect(report, format).not.toContain(secret);
      }
    }
  });
}

test("I05: a font of 16 px instead of 14 px is reported as 2 px larger", async ({ inspector }) => {
  await inspector.page.locator("#buy").evaluate((button) => {
    button.style.fontSize = "16px";
  });
  await inspector.open();
  await inspector.pick("#buy");
  const result = await inspector.expectValue("Font size", "14");
  await expect(result).toHaveText("Read as 14px. 2 px larger than expected");
  await inspector.panel.getByLabel("Expected result").fill("The label is 14 px, as in the design");

  const markdown = await inspector.copyReport();
  expect(markdown).toContain("| font-size | 16px | 14px | 2 px larger than expected |");
  expect(markdown).toContain("The label is 14 px, as in the design");
  const json = JSON.parse(await inspector.copyReport("JSON"));
  expect(json.findings[0].expectedResult).toBe("The label is 14 px, as in the design");
  expect(json.findings[0].values).toContainEqual({
    property: "font-size",
    measured: "16px",
    expected: "14px",
    result: "2 px larger than expected",
  });
  expect(await inspector.copyReport("Prompt for AI")).toContain("2 px larger than expected");
});

test("what the tester types is read the way the browser reads it", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  for (const [label, typed, result] of [
    ["Text", "#fff", "Read as rgb(255, 255, 255). Matches"],
    ["Background", "red", "Read as rgb(255, 0, 0). Different"],
    ["Line height", "24", "Read as 24px. 4 px smaller than expected"],
    ["Font weight", "bold", "Read as 700. Different"],
    ["Padding", "8 16", "Read as 8px 16px. Matches"],
    ["Border width", "2", "Read as 2px. Matches"],
    ["Width", "160", "Read as 160px. Matches"],
    ["Border colour", "var(--brand)", "Can't compare. It will be reported as typed."],
    ["Margin", "0 auto", "Can't compare. It will be reported as typed."],
    ["Font", "arial", "Matches"],
    ["Height", "tall", "Can't compare. It will be reported as typed."],
  ] as const) {
    await expect(await inspector.expectValue(label, typed), label).toHaveText(result);
  }
  await inspector.button("Expect height").click();
  expect(await inspector.copyReport()).not.toContain("tall");
});

test("parent and child keep what was typed for each element", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#icon");
  await expect(inspector.button("Back to child")).toHaveAttribute("aria-disabled", "true");
  await inspector.expectValue("Width", "20");
  await inspector.button("Parent").click();
  await expect(inspector.panel.locator(".name")).toContainText("button");
  expect(await inspector.copyReport()).not.toContain("Comparison");
  await inspector.button("Back to child").click();
  expect(await inspector.copyReport()).toContain("| width | 16px | 20px |");
});

test("a unique test ID is added only when the tester agrees", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  expect(await inspector.copyReport()).not.toContain("testid");
  await inspector.panel.getByText("Add to report").click();
  await inspector.panel.getByLabel('Include test ID "buy"').check();
  expect(await inspector.copyReport()).toContain('`button[data-testid="buy"]`');
  await inspector.page.locator("#menu").evaluate((menu) => {
    menu.dataset.testid = "buy";
  });
  await inspector.button("Refresh values").click();
  await expect(inspector.panel.getByLabel("Include test ID")).toBeHidden();
});

test("Esc doesn't throw typed text away without a warning", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.panel.getByLabel("Expected result").fill("Bigger");
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.panel.locator(".status")).toContainText("Press Esc again");
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.host).toHaveCount(0);
});

test("values stay as picked until the tester refreshes them", async ({ inspector }) => {
  const { page, panel } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await page.locator("#buy").evaluate((button) => {
    button.style.fontSize = "18px";
  });
  await expect(panel.locator(".notice")).toContainText("has changed");
  await expect(inspector.value("Font size").locator(".value")).toHaveText("14px");
  expect(await inspector.copyReport()).toContain("- font-size: 14px");

  await inspector.button("Refresh values").click();
  await expect(panel.locator(".notice")).toBeHidden();
  expect(await inspector.copyReport()).toContain("- font-size: 18px");
});

test("a style that only applies under the pointer is pointed out", async ({ inspector }) => {
  const { page, panel } = inspector;
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.insertRule("#buy:hover { background-color: rgb(255 0 0) }");
    document.adoptedStyleSheets = [sheet];
  });
  await inspector.open();
  await inspector.pick("#buy");
  expect(await inspector.copyReport()).toContain("- Pointer over the element: yes");
  await expect(panel.locator(".notice")).toContainText("without the pointer");
  await inspector.button("Refresh values").click();
  const normal = await inspector.copyReport();
  expect(normal).toContain("- background-color: rgb(22, 101, 52)");
  expect(normal).toContain("- Pointer over the element: no");
});

test("a single value is copied as it can be used in CSS", async ({ inspector }) => {
  await inspector.page.locator("#buy").evaluate((button) => {
    button.style.color = "rgb(0 0 0 / 0.5)";
  });
  await inspector.open();
  await inspector.pick("#buy");
  await expect(inspector.value("Text").locator(".value")).toHaveText(
    "rgba(0, 0, 0, 0.5) (alpha 0.5)",
  );
  await inspector.button("Copy text").click();
  await expect(inspector.panel.locator(".status")).toHaveText("Copied text");
  expect(await inspector.page.evaluate(() => navigator.clipboard.readText())).toBe(
    "rgba(0, 0, 0, 0.5)",
  );
});
