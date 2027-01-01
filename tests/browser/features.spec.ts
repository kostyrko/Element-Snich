// Consistency check, accessibility check, state check, screenshots and other extras.
import { stat } from "node:fs/promises";
import { expect, type Inspector, test } from "./fixtures.ts";

const openList = async (inspector: Inspector) => {
  await inspector.page.goto(new URL("/list.html", inspector.page.url()).href);
  await inspector.open();
};
const awayFromElement = (inspector: Inspector) => inspector.page.mouse.move(600, 700);

test("the consistency check names the common value and offers it", async ({ inspector }) => {
  const { panel, host } = inspector;
  await openList(inspector);
  await inspector.pick("#odd");
  await inspector.runCheck("Similar");
  const lines = panel.locator(".lines:visible");
  await expect(lines).toContainText("Compared with 5 other visible button elements");
  await expect(lines).toContainText("font-size: 5 of 6 have 14px, this one has 16px.");
  // The pointer was over the element when it was picked, which must not count as a difference.
  await expect(lines).not.toContainText("background-color");
  // None of these buttons has a border, so its colour can't be seen.
  await expect(lines).not.toContainText("border-color");
  await expect(host.locator(".mark")).toHaveCount(3);

  await inspector.button("Expect font-size 14px").click();
  const report = await inspector.copyReport();
  expect(report).toContain("- Similar elements:");
  expect(report).toContain("- font-size: 16px (2 px larger than expected)");
  await inspector.button("Checks").click();
  await inspector.button("Similar: 1 difference").click();
  await panel.getByLabel("Include in report").filter({ visible: true }).uncheck();
  expect(await inspector.copyReport()).not.toContain("- Similar elements:");
  await panel.getByRole("button", { name: /^Similar/ }).click();
  await expect(host.locator(".mark")).toHaveCount(0);
});

test("the consistency check says when there is too little to compare", async ({ inspector }) => {
  await openList(inspector);
  await inspector.pick("#submit");
  await inspector.runCheck("Similar");
  await expect(inspector.panel.locator(".lines:visible")).toContainText("Too few to compare: 0");
});

test("the accessibility check finds contrast, name and size without quoting the page", async ({
  inspector,
}) => {
  const lines = inspector.panel.locator(".lines:visible");
  await openList(inspector);
  await inspector.pick("#pale");
  await inspector.runCheck("Accessibility");
  await expect(lines).toContainText("(color-contrast)");
  await expect(lines).toContainText("needed is 4.5");
  await expect(inspector.button("Accessibility: 1 problem")).toBeVisible();

  await inspector.button("Pick again").click();
  await inspector.pick("#tiny");
  await inspector.runCheck("Accessibility");
  await expect(lines).toContainText("(button-name)");
  await expect(lines).toContainText("(target-size)");
  expect(await inspector.copyReport()).not.toContain("FICTIONAL");

  await inspector.button("Pick again").click();
  await inspector.pick("#odd");
  await inspector.runCheck("Accessibility");
  await expect(lines).toHaveText("No problems found by the automatic checks.");
  await expect(inspector.button("Accessibility: no problems")).toBeVisible();
});

test("the state check records what the tester brings about, and keeps the click", async ({
  inspector,
}) => {
  const { page, panel } = inspector;
  const lines = panel.locator(".lines:visible");
  await openList(inspector);
  await page.evaluate(() => {
    document.querySelector("#odd")?.addEventListener("click", () => {
      document.title = "clicked";
    });
  });
  await inspector.pick("#odd");
  await inspector.runCheck("States");
  await awayFromElement(inspector);
  await expect(lines).toContainText("✓ Normal");
  await inspector.point("#odd");
  await expect(lines).toContainText("✓ Hover");
  await page.mouse.down();
  await expect(lines).toContainText("✓ Pressed");
  await page.mouse.up();
  await awayFromElement(inspector);
  await inspector.button("Show focus").click();
  await awayFromElement(inspector);
  await expect(lines).toContainText("✓ Focus");
  await inspector.button("Finish").click();

  await expect(lines).toContainText("background-color #c8c8c8 → #0000ff");
  await expect(lines).toContainText("Pressed: background-color #c8c8c8 → #008000");
  await expect(lines).toContainText("outline-width");
  await expect(lines).toContainText("Disabled: not recorded");
  expect(await inspector.copyReport()).toContain("- States:");
  expect(await page.title()).toBe("Similar elements");

  await inspector.pick("#odd");
  expect(await page.title()).toBe("clicked");
});

test("Esc cancels a recording before it closes the inspector", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.runCheck("States");
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.panel.locator(".status")).toHaveText("Recording cancelled");
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.host).toHaveCount(0);
});

test("text and field values are only added when the tester agrees", async ({ inspector }) => {
  const { panel } = inspector;
  await inspector.open();
  await inspector.pick("#card");
  expect(await inspector.copyReport()).not.toContain("FICTIONAL");
  await inspector.button("More").click();
  await panel.getByLabel('Include text "FICTIONAL-4242"').check();
  expect(await inspector.copyReport()).toContain("- Text: `FICTIONAL-4242`");
  await inspector.clickMore("Parent");
  expect(await inspector.copyReport()).not.toContain("FICTIONAL");
});

test("a password is never offered", async ({ inspector }) => {
  await openList(inspector);
  await inspector.pick("#password");
  await inspector.button("More").click();
  await expect(inspector.panel.getByLabel("Include text")).toBeHidden();
});

test("the screenshot shows the element without the inspector", async ({ inspector, context }) => {
  const { page, panel } = inspector;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("More").click();
  await inspector.clickMore("Take screenshot");
  const canvas = panel.locator("canvas");
  await expect(canvas).toBeVisible();
  const picture = await canvas.evaluate((element: HTMLCanvasElement) => {
    const pixels = element.getContext("2d");
    const at = (x: number, y: number) => [...(pixels?.getImageData(x, y, 1, 1).data ?? [])];
    // 16 px around the button. Its outline would be at 15.
    return { size: [element.width, element.height], button: at(150, 45), edge: at(15, 30) };
  });
  expect(picture).toEqual({
    size: [192, 72],
    button: [22, 101, 52, 255],
    edge: [255, 255, 255, 255],
  });
  await inspector.button("Copy image").click();
  await expect(panel.locator(".status")).toHaveText("Copied the image");
  const download = page.waitForEvent("download");
  await inspector.button("Save image").click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("element-button.png");
  expect((await stat(await file.path())).size).toBeGreaterThan(100);
});

test("a colour from the screen is added to the report", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.runInExtension(`
    globalThis.EyeDropper = class { async open() { return { sRGBHex: "#1d4ed8" }; } };
  `);
  await inspector.clickMore("Pick colour from screen");
  expect(await inspector.copyReport()).toContain("- colour picked from the screen: #1d4ed8");
});

test("Alt with the arrow keys moves to the parent and back", async ({ inspector }) => {
  const { page, panel } = inspector;
  await inspector.open();
  await inspector.pick("#icon");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(panel.locator(".name")).toContainText("button");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(panel.locator(".name")).toContainText("span");
  await panel.getByLabel("Expected result").click();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(panel.locator(".name")).toContainText("span");
});

test("hovering shows margin, border and padding, and picking leaves only the outline", async ({
  inspector,
}) => {
  const { host } = inspector;
  await inspector.page.locator("#buy").evaluate((button) => {
    button.style.margin = "10px";
  });
  await inspector.open();
  await inspector.point("#buy");
  const box = (name: string) => host.locator(`.${name}`).boundingBox();
  await expect(inspector.tooltip).toBeVisible();
  const [margin, border, padding] = await Promise.all(["margin", "border", "padding"].map(box));
  expect(border).toMatchObject({ width: 160, height: 40 });
  expect(margin).toMatchObject({ width: 180, height: 60 });
  expect(padding).toMatchObject({ width: 156, height: 36 });
  await inspector.pick("#buy");
  await expect(host.locator(".margin")).toBeHidden();
  await expect(inspector.outline).toBeVisible();
});

test("a picked button is measured without the press that picked it", async ({ inspector }) => {
  await openList(inspector);
  await inspector.page.addStyleTag({ url: "/pressed.css" });
  await inspector.pick("#odd");
  await expect(inspector.value("Background")).toContainText("#0000ff");
  expect(await inspector.copyReport()).toContain("- background-color: #0000ff");
});

test("a check can be closed, read again and left out of the report", async ({ inspector }) => {
  const { panel, host } = inspector;
  await openList(inspector);
  await inspector.pick("#odd");
  await inspector.runCheck("Similar");
  await expect(host.locator(".mark")).toHaveCount(3);
  const include = panel.getByLabel("Include in report").filter({ visible: true });
  await include.uncheck();
  await inspector.button("Similar: 1 difference").click();
  await expect(host.locator(".mark")).toHaveCount(0);
  await inspector.button("Similar: 1 difference").click();
  await expect(host.locator(".mark")).toHaveCount(3);
  await expect(include).not.toBeChecked();
  await inspector.button("Run again").click();
  await expect(include).not.toBeChecked();
});

test("focus isn't part of the states that follow it", async ({ inspector }) => {
  const { panel } = inspector;
  const lines = panel.locator(".lines:visible");
  await openList(inspector);
  await inspector.pick("#odd");
  await inspector.runCheck("States");
  await awayFromElement(inspector);
  await inspector.button("Show focus").click();
  await expect(lines).toContainText("✓ Focus");
  await expect(lines).toContainText("✓ Normal");
  await expect(inspector.page.locator("#odd")).not.toBeFocused();
});

test("Esc warns once before a note is lost, wherever the focus is", async ({ inspector }) => {
  const { page, panel, host } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await panel.getByLabel("Expected result").fill("Keep me");
  await inspector.runCheck("Accessibility");
  await page.keyboard.press("Escape");
  await expect(panel.locator(".status")).toContainText("Your text will be lost");
  await page.keyboard.press("Escape");
  await expect(host).toHaveCount(0);
});

test("a note that was copied isn't kept for the next element", async ({ inspector }) => {
  const note = inspector.panel.getByLabel("Expected result");
  await inspector.open();
  await inspector.pick("#buy");
  await note.fill("First");
  await inspector.button("Pick again").click();
  await inspector.pick("#buy");
  await expect(note).toHaveValue("First");
  await inspector.copyReport();
  await inspector.button("Pick again").click();
  await inspector.pick("#card");
  await expect(note).toHaveValue("");
});

test("the panel can be moved off the element", async ({ inspector }) => {
  const { page, panel } = inspector;
  await page.setViewportSize({ width: 640, height: 400 });
  await inspector.open();
  await inspector.pick("#buy");
  const left = async () => (await panel.boundingBox())?.x;
  const before = await left();
  await inspector.button("More").click();
  await inspector.button(/^Move/).click();
  expect(await left()).not.toBe(before);
});

test("a late result doesn't end a recording or reach the next element", async ({ inspector }) => {
  const { page, panel } = inspector;
  const lines = panel.locator(".lines:visible");
  await openList(inspector);
  const slowDown = () =>
    page.locator("#odd").evaluate((element) => {
      element.animate({ opacity: [0.9, 1] }, 800);
    });
  await inspector.pick("#odd");
  await slowDown();
  await inspector.runCheck("Accessibility");
  await inspector.runCheck("States");
  await awayFromElement(inspector);
  await page.waitForTimeout(1200);
  await expect(lines).toContainText("✓ Normal");
  await page.keyboard.press("Escape");

  await slowDown();
  await inspector.runCheck("Similar");
  await inspector.button("Pick again").click();
  await inspector.pick("#pale");
  await page.waitForTimeout(1000);
  await expect(lines).toHaveCount(0);

  await inspector.runCheck("Similar");
  await expect(lines).toContainText("Compared with");
  await inspector.button("Pick again").click();
  await inspector.pick("#submit");
  expect(await inspector.copyReport()).not.toContain("- Similar elements:");
});

test("hover together with focus isn't recorded as either", async ({ inspector }) => {
  const { page, panel } = inspector;
  const lines = panel.locator(".lines:visible");
  await openList(inspector);
  await inspector.pick("#odd");
  await inspector.runCheck("States");
  await awayFromElement(inspector);
  await expect(lines).toContainText("✓ Normal");
  await inspector.button("Show focus").focus();
  await inspector.point("#odd");
  await page.keyboard.press("Enter");
  await expect(page.locator("#odd")).toBeFocused();
  await page.waitForTimeout(400);
  await page.locator("#odd").evaluate((element) => element.blur());
  await expect(lines).toContainText("✓ Hover");
  await expect(lines).not.toContainText("✓ Focus");
  await inspector.button("Finish").focus();
  await page.keyboard.press("Enter");
  await expect(lines).toContainText("Hover: background-color");
  await expect(lines).not.toContainText("outline-width");
});

test("a page gets no double click, right click or Enter while recording", async ({ inspector }) => {
  const { page } = inspector;
  await openList(inspector);
  await page.evaluate(() => {
    for (const type of ["dblclick", "contextmenu", "auxclick", "keydown", "click", "mousedown"]) {
      document.addEventListener(type, () => {
        document.title = type;
      });
    }
  });
  await inspector.pick("#odd");
  await inspector.runCheck("States");
  await inspector.point("#odd");
  await page.mouse.dblclick(120, 23);
  await page.mouse.click(120, 23, { button: "right" });
  await page.mouse.click(120, 23, { button: "middle" });
  await page.locator("#odd").evaluate((element) => element.focus());
  await page.keyboard.press("Enter");
  expect(await page.title()).toBe("Similar elements");
});

test("a relative line height uses the expected font size", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.expectValue("Font size", "16");
  await inspector.expectValue("Line height", "1.5");
  expect(await inspector.copyReport()).toContain("- line-height: 24px");
});

test("a form with a field named children can be used", async ({ inspector }) => {
  await inspector.page.evaluate(() => {
    const form = document.createElement("form");
    const field = document.createElement("input");
    field.name = "children";
    form.append(field);
    document.body.prepend(form);
  });
  await inspector.open();
  await inspector.pick("form input");
  await expect(inspector.panel.locator(".name")).toContainText("input");
  expect(await inspector.copyReport()).toContain("`html > body > form > input`");
});

test("Esc still closes the inspector after the extension was reloaded", async ({
  inspector,
  context,
}) => {
  await inspector.open();
  await context
    .serviceWorkers()[0]
    ?.evaluate(() => chrome.runtime.reload())
    .catch(() => {});
  await inspector.page.waitForTimeout(500);
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.host).toHaveCount(0);
});

test("a page's own variables don't change the panel's colours", async ({ inspector }) => {
  await inspector.page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("* { --ink: #fff; --paper: #fff }");
    document.adoptedStyleSheets.push(sheet);
  });
  await inspector.open();
  await expect(inspector.pickView).toHaveCSS("color", "rgb(8, 38, 55)");
});

test("in a low window the whole panel scrolls", async ({ inspector }) => {
  await inspector.page.setViewportSize({ width: 640, height: 360 });
  await inspector.open();
  await inspector.page.mouse.click(5, 5);
  await expect(inspector.button("Copy report")).toBeInViewport({ ratio: 1 });
  await inspector.panel.getByLabel("Expected result").focus();
  expect(await inspector.panel.evaluate((panel) => panel.scrollTop)).toBeGreaterThan(0);
});

test("the page's address is in a report only when the tester agrees", async ({ inspector }) => {
  const { panel } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  expect(await inspector.copyReport()).not.toContain("127.0.0.1");
  await inspector.button("More").click();
  await panel.getByLabel("Include page address").check();
  const report = await inspector.copyReport();
  expect(report).toMatch(/- Page: http:\/\/127\.0\.0\.1:\d+\/\n/);
  expect(report).not.toContain("token");
});

test("the panel starts simple for every element, and keeps values that were filled in", async ({
  inspector,
}) => {
  const { panel } = inspector;
  const rows = panel.locator(".row:visible");
  await inspector.open();
  await inspector.pick("#buy");
  await expect(rows).toHaveCount(4);
  await inspector.expectValue("Padding", "4px");
  await expect(rows).toHaveCount(13);
  await inspector.button("Show fewer").click();
  await expect(rows).toHaveCount(5);
  await inspector.button("Checks").click();
  await inspector.button("Pick again").click();
  await inspector.pick("#card");
  await expect(rows).toHaveCount(4);
});

test("the main button remembers the last choice", async ({ inspector }) => {
  const { page, panel, pickView } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  expect(await inspector.copyReport("Gherkin")).toMatch(/^Feature: /);
  await expect(panel.locator(".menu")).toBeHidden();
  await page.reload();
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("Copy as Gherkin").click();
  await expect(panel.locator(".status")).toContainText("Copied as Gherkin");

  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1");
  await inspector.pick("#card");
  await inspector.button("Add to session").click();
  await expect(pickView.locator(".status")).toContainText("Saved as finding 2");
});

test("Esc closes the list of formats first", async ({ inspector }) => {
  const { page, panel, host } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("More ways to copy").click();
  await page.keyboard.press("Escape");
  await expect(panel.locator(".menu")).toBeHidden();
  await expect(inspector.button("More ways to copy")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(host).toHaveCount(0);
});

test("a page address added to one finding stays with that finding only", async ({ inspector }) => {
  const { page, panel, pickView } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("More").click();
  await panel.getByLabel("Include page address").check();
  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1 with the address");
  await inspector.pick("#card");
  expect(await inspector.copyReport()).not.toContain("- Page:");
  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 2.");
  await pickView.getByRole("button", { name: "Session (2)" }).click();
  await pickView.getByRole("button", { name: "Copy session (2)" }).click();
  await expect(pickView.locator(".status")).toContainText("Copied 2 findings");
  const session = await page.evaluate(() => navigator.clipboard.readText());
  expect(session.match(/- Page:/g)).toHaveLength(1);
});

test("a double click adds a finding once", async ({ inspector }) => {
  const { pickView } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1");
  await inspector.pick("#card");
  await inspector.button("Add to session").dblclick();
  await expect(pickView.getByRole("button", { name: "Session (2)" })).toBeVisible();
});

test("changing a value after copying removes the message, and a tab change says when it ends a recording", async ({
  inspector,
}) => {
  const status = inspector.panel.locator(".status");
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.expectValue("Height", "44");
  await inspector.copyReport();
  await expect(status).toHaveText("Copied as bug ticket, with 1 expected value");
  await inspector.expectValue("Height", "50");
  await expect(status).toBeEmpty();
  await inspector.runCheck("States");
  await inspector.button("Values").click();
  await expect(status).toHaveText("Recording cancelled");
});

test("in a low window the list of formats opens in sight, with the focus in it", async ({
  inspector,
}) => {
  await inspector.page.setViewportSize({ width: 640, height: 400 });
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("More ways to copy").click();
  const first = inspector.button("Copy as bug ticket");
  await expect(first).toBeInViewport({ ratio: 1 });
  await expect(first).toBeFocused();
  await expect(inspector.button("Add to session")).toBeInViewport({ ratio: 1 });
});
