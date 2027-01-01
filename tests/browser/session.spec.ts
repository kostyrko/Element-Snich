// Test session and retest.
import { readFile } from "node:fs/promises";
import { expect, type Inspector, test } from "./fixtures.ts";

const add = async (inspector: Inspector, selector: string, note: string) => {
  await inspector.pick(selector);
  await inspector.panel.getByLabel("Expected result").fill(note);
  await inspector.choose("Add to session");
  await expect(inspector.pickView.locator(".status")).toContainText("Saved as finding");
};
const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name }).click();
const readClipboard = (inspector: Inspector) =>
  inspector.page.evaluate(() => navigator.clipboard.readText());

test("a session survives a reload, and can be edited and copied", async ({
  inspector,
  context,
}) => {
  const { page, pickView } = inspector;
  await inspector.open();
  await add(inspector, "#buy", "Label is 14 px");
  await add(inspector, "#card", "Wider");
  await page.reload();
  await inspector.open();
  await press(inspector, "Session (2)");
  await expect(pickView.locator("li")).toHaveCount(2);
  const worker = context.serviceWorkers()[0];
  expect(await worker?.evaluate(() => chrome.action.getBadgeText({}))).toBe("2");

  await pickView.locator("li").nth(1).getByRole("button", { name: "Edit finding 2" }).click();
  await pickView.locator("li textarea").fill("As wide as the button");
  await press(inspector, "Save");
  await expect(pickView.locator("li").nth(1)).toContainText("As wide as the button");
  await pickView.getByLabel("Session name").fill("Checkout bug bash");
  await press(inspector, "Copy session (2)");
  await expect(pickView.locator(".status")).toContainText("Copied 2 findings");
  const report = await readClipboard(inspector);
  expect(report).toContain("# Checkout bug bash");
  expect(report).toContain("## 1. button: expected “Label is 14 px”");
  expect(report).toContain("## 2. input: expected “As wide as the button”");
  for (const secret of ["FICTIONAL", "127.0.0.1", "token"]) expect(report).not.toContain(secret);
});

test("findings can be removed, brought back and cleared", async ({ inspector }) => {
  const { pickView } = inspector;
  await inspector.open();
  await add(inspector, "#buy", "One");
  await press(inspector, "Session (1)");
  await press(inspector, "Remove finding 1");
  await expect(pickView.locator("li")).toHaveCount(0);
  await press(inspector, "Undo remove");
  await expect(pickView.locator("li")).toHaveCount(1);
  await press(inspector, "Clear session");
  await expect(pickView.locator("li")).toHaveCount(1);
  await press(inspector, "Really clear 1 finding?");
  await expect(pickView.locator("li")).toHaveCount(0);
});

test("the address is saved only when chosen, and without parameters", async ({ inspector }) => {
  const { pickView } = inspector;
  await inspector.open();
  await press(inspector, "Session (0)");
  await pickView.getByLabel("Save the page address").check();
  await add(inspector, "#buy", "One");
  await press(inspector, "Session (1)");
  await press(inspector, "Copy session (1)");
  await expect(pickView.locator(".status")).toContainText("Copied 1 finding");
  const report = await readClipboard(inspector);
  expect(report).toMatch(/- Page: http:\/\/127\.0\.0\.1:\d+\/\n/);
  expect(report).not.toContain("token");
  await pickView.getByLabel("Save the page address").uncheck();
  await press(inspector, "Copy session (1)");
  await expect.poll(() => readClipboard(inspector)).not.toContain("127.0.0.1");
});

test("copying a report copies only this element, not the session", async ({ inspector }) => {
  await inspector.open();
  await add(inspector, "#buy", "Saved before");
  await inspector.pick("#card");
  expect(await inspector.copyReport()).not.toContain("Saved before");
});

test("nothing typed is lost when saving fails", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.panel.getByLabel("Expected result").fill("Keep me");
  await inspector.runInExtension(
    "chrome.storage.local.set = () => Promise.reject(new Error('full'))",
  );
  await inspector.choose("Add to session");
  await expect(inspector.panel.locator(".status")).toContainText("Couldn't save it");
  await expect(inspector.panel.getByLabel("Expected result")).toHaveValue("Keep me");
});

const reportFor = async (inspector: Inspector, format = "Bug ticket") => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.expectValue("Font size", "16");
  await inspector.expectValue("Line height", "20");
  const report = await inspector.copyReport(format);
  await inspector.button("Pick again").click();
  return report;
};
const startRetest = async (inspector: Inspector, report: string) => {
  await press(inspector, "Retest");
  await inspector.pickView.getByLabel("Paste an earlier report").fill(report);
  await press(inspector, /^Check$/);
};

for (const format of ["Bug ticket", "JSON", "Prompt for AI"]) {
  test(`retest finds the element from a ${format} report and shows fail, then pass`, async ({
    inspector,
  }) => {
    const { page, pickView, host } = inspector;
    const report = await reportFor(inspector, format);
    await startRetest(inspector, report);
    const result = pickView.locator("li");
    await expect(result).toContainText("Fail");
    await expect(result).toContainText("font-size: was 14px, now 14px, expected 16px. Fail");
    await expect(result).toContainText("line-height: was 20px, now 20px, expected 20px. Pass");
    await expect(host.locator(".mark")).toHaveText("1");

    await page.locator("#buy").evaluate((button) => {
      button.style.fontSize = "16px";
    });
    await press(inspector, "Check again");
    await expect(result).toContainText("1. Pass");
    await press(inspector, "Copy retest result");
    await expect(pickView.locator(".status")).toHaveText("Copied the retest result");
    expect(await readClipboard(inspector)).toContain("| font-size | 14px | 16px | 16px | Pass |");
  });
}

test("retest doesn't guess when the page has changed, and lets the tester pick", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  const report = await reportFor(inspector);
  await page.evaluate(() => {
    const other = document.createElement("button");
    other.textContent = "New";
    document.body.prepend(other);
  });
  await startRetest(inspector, report);
  await expect(pickView.locator("li")).toContainText("Not found");
  await press(inspector, "Pick it");
  await expect(pickView.locator(".name")).toContainText("Click the element for finding 1");
  await inspector.pick("#buy");
  await expect(pickView.locator("li")).toContainText("1. Fail");
  await expect(page.locator("#count")).toHaveText("0");
});

test("retest warns about another window size and useless text", async ({ inspector }) => {
  const { page, pickView } = inspector;
  const report = await reportFor(inspector);
  await page.setViewportSize({ width: 1000, height: 800 });
  await startRetest(inspector, report);
  await expect(pickView.locator(".notice")).toContainText("1280 × 800");
  await pickView.getByLabel("Paste an earlier report").fill("Something else");
  await press(inspector, /^Check$/);
  await expect(pickView.locator(".status")).toContainText("nothing to retest");
});

test("a double click neither clears the session nor removes two findings", async ({
  inspector,
}) => {
  const { pickView } = inspector;
  await inspector.open();
  for (const note of ["One", "Two", "Three"]) await add(inspector, "#buy", note);
  await press(inspector, "Session (3)");
  await pickView.getByRole("button", { name: "Clear session" }).dblclick();
  await pickView.getByRole("button", { name: "Remove finding 1" }).dblclick();
  await expect(pickView.locator("li")).toHaveCount(2);
  await press(inspector, "Remove finding 1");
  await expect(pickView.locator("li")).toHaveCount(1);
  await expect(pickView.getByRole("button", { name: "Undo remove" })).toBeFocused();
});

test("text in a finding that is being edited survives other changes", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await inspector.open();
  await add(inspector, "#buy", "One");
  await add(inspector, "#card", "Two");
  await press(inspector, "Session (2)");
  await press(inspector, "Edit finding 1");
  await pickView.locator("li textarea").fill("Changed");
  await pickView.getByLabel("Session name").fill("Bug bash");
  await press(inspector, "Remove finding 2");
  await expect(pickView.locator("li")).toHaveCount(1);
  await expect(pickView.locator("li textarea")).toHaveValue("Changed");
  await page.keyboard.press("Escape");
  await expect(pickView.locator(".status")).toContainText("Your text will be lost");
  await press(inspector, "Save");
  await expect(pickView.locator("li")).toContainText("Changed");
  await expect(pickView.getByRole("button", { name: "Edit finding 1" })).toBeFocused();
});

test("retest keeps the report's numbers and doesn't judge findings from another page", async ({
  inspector,
}) => {
  const { page, pickView, host } = inspector;
  await inspector.open();
  await press(inspector, "Session (0)");
  await pickView.getByLabel("Save the page address").check();
  await inspector.pick("#card");
  await inspector.choose("Add to session");
  await add(inspector, "#buy", "Too pale\nShould be darker");
  await press(inspector, /^Session/);
  await press(inspector, "Copy session (2)");
  await expect(pickView.locator(".status")).toContainText("Copied 2 findings");
  const report = await readClipboard(inspector);
  await startRetest(inspector, report);
  await expect(pickView.locator("li:visible")).toContainText("2. Check by eye Too pale");
  await expect(pickView.locator("li:visible")).toContainText("Should be darker");
  await expect(pickView).toContainText("Skipped, because nothing was expected: 1");
  await expect(host.locator(".mark")).toHaveText("2");

  await page.evaluate(() => history.pushState(null, "", "/other"));
  await press(inspector, /^Check$/);
  await expect(pickView.locator("li:visible")).toContainText("2. Other page");
});

/** Writes a report about an element, with one expected value and maybe a note. */
const write = async (
  inspector: Inspector,
  selector: string,
  [label, expected]: [string, string],
  note = "",
) => {
  await inspector.pick(selector);
  await inspector.page.mouse.move(600, 700);
  await inspector.panel.getByLabel("Expected result").fill(note);
  await inspector.expectValue(label, expected);
  return inspector.copyReport();
};
const openList = async (inspector: Inspector) => {
  await inspector.page.goto(new URL("/list.html", inspector.page.url()).href);
  await inspector.open();
};

test("retest never says Pass for words, hidden elements or hover values", async ({ inspector }) => {
  const { page, pickView } = inspector;
  const result = pickView.locator("li:visible");
  await openList(inspector);
  const withNote = await write(inspector, "#odd", ["Font size", "16"], "The icon must be red");
  await inspector.button("Pick again").click();
  await startRetest(inspector, withNote);
  await expect(result).toContainText("1. Check by eye The icon must be red");
  await expect(result).toContainText("expected 16px. Pass");
  await press(inspector, /^Retest$/);

  await inspector.point("#odd");
  await expect(inspector.tooltip).toContainText("background #0000ff");
  await inspector.pick("#odd");
  await page.mouse.move(600, 700);
  await expect(inspector.panel.locator(".notice")).toContainText("hover state");
  await inspector.expectValue("Background", "rgb(200, 200, 200)");
  const onHover = await inspector.copyReport();
  await inspector.button("Pick again").click();
  await startRetest(inspector, onHover);
  await expect(result).toContainText("1. Check by eye button");
  await expect(result).toContainText("The report has values from when the pointer was over");

  await page.locator("#odd").evaluate((element) => {
    element.style.visibility = "hidden";
  });
  await press(inspector, "Check again");
  await expect(result).toContainText("1. Not found");
  await expect(result).toContainText("hidden");
});

test("retest doesn't accept another test ID in the same place", async ({ inspector }) => {
  const { page, pickView, panel } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("More").click();
  await panel.getByLabel(/Include test ID/).check();
  await inspector.expectValue("Font size", "14");
  const report = await inspector.copyReport();
  await inspector.button("Pick again").click();
  await startRetest(inspector, report);
  await expect(pickView.locator("li:visible")).toContainText("1. Pass");
  await page.locator("#buy").evaluate((button) => {
    button.dataset.testid = "cancel";
  });
  await press(inspector, "Check again");
  await expect(pickView.locator("li:visible")).toContainText("1. Not found");
});

test("picking for a retest finds the element around the click", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await inspector.open();
  const report = await write(inspector, "#buy", ["Width", "160"]);
  await inspector.button("Pick again").click();
  await page.evaluate(() => document.body.prepend(document.createElement("button")));
  await startRetest(inspector, report);
  await press(inspector, /^Pick it/);
  await inspector.pick("#icon");
  await expect(pickView.locator("li:visible")).toContainText("1. Pass");
});

test("retest waits for a transition, and a later report wins", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await openList(inspector);
  const slow = await write(inspector, "#odd", ["Font size", "20"]);
  await inspector.button("Pick again").click();
  const quick = await write(inspector, "#pale", ["Font size", "14"]);
  await inspector.button("Pick again").click();
  const change = (from: string, to: string) =>
    page.locator("#odd").evaluate(
      (element, sizes) => {
        element.animate({ fontSize: sizes }, { duration: 700, fill: "forwards", easing: "linear" });
      },
      [from, to],
    );
  await change("16px", "20px");
  await startRetest(inspector, slow);
  await expect(pickView.locator("li:visible")).toContainText("now 20px");
  await change("20px", "30px");
  await press(inspector, /^Check$/);
  await pickView.getByLabel("Paste an earlier report").fill(quick);
  await press(inspector, /^Check$/);
  await expect(pickView.locator("li:visible")).toContainText("now 14px");
  await page.waitForTimeout(900);
  await expect(pickView.locator("li:visible")).toContainText("now 14px");
});

test("the saved address is shown, also after the page has changed it", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await inspector.open();
  await press(inspector, "Session (0)");
  await pickView.getByLabel("Save the page address").check();
  await page.evaluate(() => history.pushState(null, "", "/reset/FICTIONAL"));
  await add(inspector, "#buy", "One");
  await expect(pickView.locator(".status")).toContainText("/reset/FICTIONAL");
  await press(inspector, /^Session/);
  await expect(pickView.getByLabel("Save the page address")).toBeVisible();
  await expect(pickView.locator(".check:visible")).toContainText("/reset/FICTIONAL");
});

test("a session can be saved as a .feature file", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await inspector.open();
  await add(inspector, "#buy", "Label is 14 px");
  await add(inspector, "#card", "Wider");
  await press(inspector, "Session (2)");
  const save = pickView.getByRole("button", { name: "Save .feature" });
  await expect(save).toBeHidden();
  await pickView.getByLabel("Session name").fill("Checkout: bug bash");
  await pickView.getByLabel("Session format").selectOption("Gherkin");
  const download = page.waitForEvent("download");
  await save.click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("checkout-bug-bash.feature");
  const text = await readFile(await file.path(), "utf8");
  expect(text).toMatch(/^Feature: Checkout: bug bash\n/);
  expect(text.match(/^ {2}Scenario: /gm)).toHaveLength(2);
  await press(inspector, "Copy session (2)");
  await expect(pickView.locator(".status")).toContainText("Copied 2 findings as Gherkin");
  expect(await readClipboard(inspector)).toBe(text);

  await pickView.getByLabel("Session format").selectOption("Playwright test");
  const nextDownload = page.waitForEvent("download");
  await press(inspector, "Save .spec.ts");
  expect((await nextDownload).suggestedFilename()).toBe("checkout-bug-bash.spec.ts");
});
