// Pages that get in the way: dialogs, frames, shadow roots, focus traps and blocked copying.
import { expect, test } from "./fixtures.ts";

test("the panel works in a modal dialog and outlives it", async ({ inspector }) => {
  const { page, panel } = inspector;
  await inspector.open();
  await page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.showModal());
  await inspector.pick("#dialog-button");
  await panel.getByLabel("Expected result").click();
  await page.keyboard.type("Kept");
  expect(await inspector.copyReport()).toContain("Kept");

  await page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.close());
  await expect(panel).toBeVisible();
  expect(await inspector.copyReport()).toContain("Kept");
});

test("an element in a shadow root in a dialog can be picked", async ({ inspector }) => {
  await inspector.page
    .locator("#dialog")
    .evaluate((dialog: HTMLDialogElement) => dialog.showModal());
  await inspector.open();
  await inspector.pick("#open-host button");
  expect(await inspector.copyReport()).toContain("Element: `button`");
  await inspector.clickMore("Parent");
  await expect(inspector.panel.locator(".name")).toContainText("div");
});

test("Esc closes the inspector and leaves the page's dialog open", async ({ inspector }) => {
  const dialog = inspector.page.locator("#dialog");
  await dialog.evaluate((element: HTMLDialogElement) => element.showModal());
  await inspector.open();
  await inspector.pick("#dialog-button");
  await inspector.page.keyboard.press("Escape");
  await expect(inspector.host).toHaveCount(0);
  await expect(dialog).toBeVisible();
});

test("an open menu stays open while its item is inspected", async ({ inspector }) => {
  await inspector.page.locator("#menu").evaluate((menu: HTMLElement) => menu.showPopover());
  await inspector.open();
  await inspector.pick("#menu-item");
  await inspector.copyReport();
  await expect(inspector.page.locator("#menu")).toBeVisible();
});

test("the panel works on a page with a focus trap, shortcuts and a click blocker", async ({
  inspector,
}) => {
  const { page, panel } = inspector;
  await page.evaluate(() => {
    const log: string[] = [];
    Object.assign(window, { log });
    const card = document.querySelector<HTMLElement>("#card");
    card?.focus();
    for (const type of ["keydown", "input", "beforeinput", "pointerdown", "focusin", "focusout"]) {
      document.addEventListener(type, () => log.push(type), true);
    }
    document.addEventListener("focusout", () => card?.focus(), true);
    document.addEventListener("focusin", () => card?.focus(), true);
    document.addEventListener("click", (event) => event.stopImmediatePropagation(), true);
  });
  await inspector.open();
  await inspector.pick("#buy");
  await panel.getByLabel("Expected result").click();
  await page.keyboard.type("Typed");
  expect(await inspector.copyReport()).toContain("Typed");
  expect(await page.evaluate(() => (window as unknown as { log: string[] }).log)).toEqual([]);
});

test("a frame can be picked without pressing what's inside it", async ({ inspector }) => {
  const { page, panel } = inspector;
  const count = page.frameLocator("#frame").locator("#frame-count");
  await inspector.open();
  await inspector.point("#buy");
  await inspector.point("#frame");
  await expect(inspector.tooltip).toContainText("iframe  300 × 100");
  await page.mouse.down();
  await page.mouse.up();
  await expect(panel.locator(".notice")).toContainText("This is a frame");
  await expect(count).toHaveText("0");

  await inspector.pick("#frame");
  await expect(count).toHaveText("1");
});

test("leaving a frame goes on to the next element", async ({ inspector }) => {
  await inspector.open();
  await inspector.point("#frame");
  await expect(inspector.tooltip).toContainText("iframe");
  await inspector.point("#buy");
  await expect(inspector.tooltip).toContainText("button");
});

test("a closed shadow root is named as a limit", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#closed-host");
  await expect(inspector.panel.locator(".notice")).toContainText("hides its contents");
});

test("the outline follows scrolling and layout changes", async ({ inspector }) => {
  const { page, outline } = inspector;
  await inspector.open();
  const isOnTarget = async () => {
    const [mark, card] = await Promise.all([
      outline.boundingBox(),
      page.locator("#card").boundingBox(),
    ]);
    return JSON.stringify(mark) === JSON.stringify(card);
  };
  await inspector.point("#card");
  await page.evaluate(() => scrollTo(0, 5));
  await expect.poll(isOnTarget).toBe(true);
  await inspector.pick("#card");
  await page.evaluate(() => scrollTo(0, 50));
  await expect.poll(isOnTarget).toBe(true);
  await page.evaluate(() => document.querySelector("#buy")?.remove());
  await expect.poll(isOnTarget).toBe(true);
});

test("on a small window every control can still be reached", async ({ inspector }) => {
  await inspector.page.setViewportSize({ width: 320, height: 360 });
  await inspector.open();
  await inspector.pick("#buy");
  const panel = await inspector.panel.boundingBox();
  expect(panel?.y).toBeGreaterThanOrEqual(0);
  expect((panel?.x ?? 0) + (panel?.width ?? 0)).toBeLessThanOrEqual(320);
  await inspector.expectValue("Border colour", "red");
  await inspector.copyReport();
});

test("when copying fails, the report is shown and selected", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.runInExtension(`
    Object.defineProperty(navigator, "clipboard", { value: undefined });
    document.execCommand = () => false;
  `);
  await inspector.button("Copy report").click();
  await expect(inspector.panel.locator(".status")).toContainText("Couldn't copy");
  await expect(inspector.report).toBeVisible();
  const selected = await inspector.report.evaluate(
    (field: HTMLTextAreaElement) => field.selectionEnd - field.selectionStart,
  );
  expect(selected).toBeGreaterThan(100);
});

test("a page that Chrome closes to extensions gets a message", async ({ inspector, context }) => {
  await inspector.page.goto("chrome://version");
  await inspector.clickIcon();
  const worker = context.serviceWorkers()[0];
  await expect
    .poll(async () => {
      const popups = await worker?.evaluate(() =>
        chrome.runtime.getContexts({ contextTypes: ["POPUP" as chrome.runtime.ContextType] }),
      );
      const badge = await worker?.evaluate(async () => {
        const [tab] = await chrome.tabs.query({ active: true });
        return chrome.action.getBadgeText(tab?.id === undefined ? {} : { tabId: tab.id });
      });
      return popups?.length === 1 || badge === "!";
    })
    .toBe(true);
});

test("the panel works in a modal dialog that opens after picking", async ({ inspector }) => {
  await inspector.open();
  await inspector.pick("#buy");
  await inspector.page
    .locator("#dialog")
    .evaluate((dialog: HTMLDialogElement) => dialog.showModal());
  expect(await inspector.copyReport()).toContain("Element: `button`");
});

test("holding Esc closes only the inspector", async ({ inspector }) => {
  const { page } = inspector;
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const type of ["keydown", "keyup"]) document.addEventListener(type, () => seen.push(type));
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
  await page.locator("#dialog").evaluate((dialog: HTMLDialogElement) => dialog.showModal());
  await inspector.open();
  await inspector.pick("#dialog-button");
  await page.keyboard.down("Escape");
  await page.keyboard.down("Escape");
  await page.keyboard.up("Escape");
  await expect(inspector.host).toHaveCount(0);
  await expect(page.locator("#dialog")).toBeVisible();
  expect(await seen()).toEqual([]);

  await page.keyboard.press("Escape");
  await expect(page.locator("#dialog")).toBeHidden();
  expect(await seen()).toContain("keydown");
});

test("the panel scrolls on a page that blocks the wheel", async ({ inspector }) => {
  const { page, panel } = inspector;
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.evaluate(() => {
    document.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
  });
  await inspector.open();
  await inspector.pick("#buy");
  await panel.locator(".body").hover();
  await page.mouse.wheel(0, 100);
  await expect
    .poll(() => panel.locator(".body").evaluate((body) => body.scrollTop))
    .toBeGreaterThan(0);
});

test("an element on top of a frame can be picked", async ({ inspector }) => {
  await inspector.page.locator("#buy").evaluate((button) => {
    button.style.position = "absolute";
    const frame = document.querySelector("#frame")?.getBoundingClientRect();
    button.style.top = `${(frame?.top ?? 0) + 5}px`;
  });
  await inspector.open();
  await inspector.point("#frame");
  await expect(inspector.tooltip).toContainText("iframe");
  await inspector.pick("#buy");
  await expect(inspector.panel.locator(".name")).toContainText("button");
});

test("the page hears about focus when the tester goes back to it", async ({ inspector }) => {
  const { page, panel } = inspector;
  await inspector.open();
  await inspector.pick("#buy");
  await panel.getByLabel("Expected result").click();
  const focused = page.locator("#card").evaluate(
    (card) =>
      new Promise((done) => {
        card.addEventListener("focus", () => done(true));
      }),
  );
  await page.locator("#card").click();
  expect(await focused).toBe(true);
});

test("zoom is taken out of sizes, scaling is named, and the panel stays on screen", async ({
  inspector,
}) => {
  const { page, panel } = inspector;
  await page.evaluate(() => {
    document.documentElement.style.zoom = "1.5";
  });
  await inspector.open();
  await inspector.pick("#buy");
  const box = await panel.boundingBox();
  expect(box?.y).toBeGreaterThanOrEqual(0);
  expect(await inspector.outline.boundingBox()).toEqual(await page.locator("#buy").boundingBox());
  const zoomed = await inspector.copyReport();
  expect(zoomed).toContain("160 × 40 CSS px\n");

  await page.locator("#buy").evaluate((button) => {
    button.style.transform = "scale(0.5)";
  });
  await inspector.button("Refresh values").click();
  expect(await inspector.copyReport()).toContain("80 × 20 CSS px as drawn");
});

test("a page's backdrop style doesn't cover the page", async ({ inspector }) => {
  await inspector.page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.insertRule("::backdrop { background: red }");
    document.adoptedStyleSheets = [sheet];
  });
  await inspector.open();
  const display = await inspector.host.evaluate(
    (host) => getComputedStyle(host, "::backdrop").display,
  );
  expect(display).toBe("none");
});
