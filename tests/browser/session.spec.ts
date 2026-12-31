// Test session and retest.
import { expect, type Inspector, test } from "./fixtures.ts";

const add = async (inspector: Inspector, selector: string, note: string) => {
  await inspector.pick(selector);
  await inspector.panel.getByLabel("Expected result").fill(note);
  await inspector.button("Add to session").click();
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

  await pickView.locator("li").nth(1).getByRole("button", { name: "Edit" }).click();
  await pickView.locator("li textarea").fill("As wide as the button");
  await press(inspector, "Save");
  await expect(pickView.locator("li").nth(1)).toContainText("As wide as the button");
  await pickView.getByLabel("Session name").fill("Checkout bug bash");
  await press(inspector, "Copy session (2)");
  await expect(pickView.locator(".status")).toContainText("Copied 2 findings");
  const report = await readClipboard(inspector);
  expect(report).toContain("# Checkout bug bash");
  expect(report).toContain("## 1. Label is 14 px");
  expect(report).toContain("## 2. As wide as the button");
  for (const secret of ["FICTIONAL", "127.0.0.1", "token"]) expect(report).not.toContain(secret);
});

test("findings can be removed, brought back and cleared", async ({ inspector }) => {
  const { pickView } = inspector;
  await inspector.open();
  await add(inspector, "#buy", "One");
  await press(inspector, "Session (1)");
  await press(inspector, "Remove");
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
  await pickView.getByLabel("Include page addresses").check();
  await add(inspector, "#buy", "One");
  await press(inspector, "Session (1)");
  await press(inspector, "Copy session (1)");
  await expect(pickView.locator(".status")).toContainText("Copied 1 finding");
  const report = await readClipboard(inspector);
  expect(report).toMatch(/- Page: http:\/\/127\.0\.0\.1:\d+\/\n/);
  expect(report).not.toContain("token");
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
  await inspector.button("Add to session").click();
  await expect(inspector.panel.locator(".status")).toContainText("Couldn't save it");
  await expect(inspector.panel.getByLabel("Expected result")).toHaveValue("Keep me");
});

const reportFor = async (inspector: Inspector, format = "Markdown") => {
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

for (const format of ["Markdown", "JSON", "Prompt for AI"]) {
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
