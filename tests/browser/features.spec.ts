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
  await inspector.button("Similar").click();
  const lines = panel.locator(".lines:visible");
  await expect(lines).toContainText("Compared with 5 other visible button elements");
  await expect(lines).toContainText("font-size: 5 of 6 have 14px, this one has 16px.");
  // The pointer was over the element when it was picked, which must not count as a difference.
  await expect(lines).not.toContainText("background-color");
  await expect(host.locator(".mark")).toHaveCount(3);

  await inspector.button("Expect font-size 14px").click();
  const report = await inspector.copyReport();
  expect(report).toContain("### Similar elements");
  expect(report).toContain("| font-size | 16px | 14px | 2 px larger than expected |");
  await panel.getByLabel("Include in report").filter({ visible: true }).uncheck();
  expect(await inspector.copyReport()).not.toContain("### Similar elements");
  await panel.getByRole("button", { name: /^Similar/ }).click();
  await expect(host.locator(".mark")).toHaveCount(0);
});

test("the consistency check says when there is too little to compare", async ({ inspector }) => {
  await openList(inspector);
  await inspector.pick("#submit");
  await inspector.button("Similar").click();
  await expect(inspector.panel.locator(".lines:visible")).toContainText("Too few to compare: 0");
});

test("the accessibility check finds contrast, name and size without quoting the page", async ({
  inspector,
}) => {
  const lines = inspector.panel.locator(".lines:visible");
  await openList(inspector);
  await inspector.pick("#pale");
  await inspector.button("Accessibility").click();
  await expect(lines).toContainText("(color-contrast)");
  await expect(lines).toContainText("needed is 4.5");

  await inspector.button("Pick again").click();
  await inspector.pick("#tiny");
  await inspector.button("Accessibility").click();
  await expect(lines).toContainText("(button-name)");
  await expect(lines).toContainText("(target-size)");
  expect(await inspector.copyReport()).not.toContain("FICTIONAL");

  await inspector.button("Pick again").click();
  await inspector.pick("#odd");
  await inspector.button("Accessibility").click();
  await expect(lines).toHaveText("No problems found by the automatic checks.");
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
  await inspector.button("States").click();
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

  await expect(lines).toContainText("background-color rgb(200, 200, 200) → rgb(0, 0, 255)");
  await expect(lines).toContainText(
    "Pressed: background-color rgb(200, 200, 200) → rgb(0, 128, 0)",
  );
  await expect(lines).toContainText("outline-width");
  await expect(lines).toContainText("Disabled: not recorded");
  expect(await inspector.copyReport()).toContain("### States");
  expect(await page.title()).toBe("Similar elements");

  await inspector.pick("#odd");
  expect(await page.title()).toBe("clicked");
});

test("Esc cancels a recording before it closes the inspector", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.button("States").click();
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
  await panel.getByText("Add to report").click();
  await panel.getByLabel('Include text "FICTIONAL-4242"').check();
  expect(await inspector.copyReport()).toContain("- Text: `FICTIONAL-4242`");
  await inspector.button("Parent").click();
  expect(await inspector.copyReport()).not.toContain("FICTIONAL");
});

test("a password is never offered", async ({ inspector }) => {
  await openList(inspector);
  await inspector.pick("#password");
  await inspector.panel.getByText("Add to report").click();
  await expect(inspector.panel.getByLabel("Include text")).toBeHidden();
});

test("the screenshot shows the element without the inspector", async ({ inspector, context }) => {
  const { page, panel } = inspector;
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await inspector.open();
  await inspector.pick("#buy");
  await panel.getByText("Add to report").click();
  await inspector.button("Take screenshot").click();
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
  await inspector.button("Pick from screen").click();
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
