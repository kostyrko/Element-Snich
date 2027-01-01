// How people find out what Element Snitch can do.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { expect, type Inspector, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string) =>
  inspector.host.locator(".panel:visible").getByRole("button", { name, exact: true }).click();

/** The documentation that a button opens, in a new tab. */
async function opened(inspector: Inspector, name: string) {
  const tab = inspector.page.context().waitForEvent("page");
  await press(inspector, name);
  const docs = await tab;
  await docs.waitForLoadState();
  return docs;
}
async function expectPart(docs: Page, topic: string) {
  expect(docs.url()).toMatch(new RegExp(`^chrome-extension://\\w+/docs/docs\\.html#${topic}$`));
  await expect(docs.locator(`#${topic} > :is(h2, h3)`)).toBeInViewport();
  await docs.close();
}

test.describe("for somebody new", () => {
  test.use({ isNew: true });

  test("the panel says how to start, until it is closed", async ({ inspector }) => {
    const { page, pickView, panel } = inspector;
    const intro = pickView.getByRole("heading", { name: "New here?" });
    await inspector.open();
    await expect(intro).toBeVisible();
    // It doesn't stand in the way.
    await inspector.pick("#buy");
    await expect(panel).toBeVisible();
    await press(inspector, "Pick again");
    await press(inspector, "Got it");
    await expect(intro).toBeHidden();
    await page.reload();
    await inspector.open();
    await expect(pickView).toBeVisible();
    await page.waitForTimeout(300);
    await expect(intro).toBeHidden();
  });

  test("the first lines lead to everything it can do", async ({ inspector }) => {
    await inspector.open();
    await expectPart(await opened(inspector, "See all it can do"), "start");
    await expect(inspector.pickView.getByText("New here?")).toBeHidden();
  });
});

test("each tool opens its own part of the documentation", async ({ inspector }) => {
  test.slow();
  const open = async (name: string, topic: string) =>
    expectPart(await opened(inspector, name), topic);
  await inspector.open();
  await open("Help", "start");
  for (const [tool, topic] of [
    ["Problems", "problems"],
    ["Retest", "retest"],
    ["Session (0)", "session"],
  ] as const) {
    await press(inspector, tool);
    await open(`How ${tool.replace(" (0)", "")} works`, topic);
  }
  await press(inspector, "Full");
  await open("How Video works", "video");
  await press(inspector, "Light");
  await press(inspector, "Create a test scenario");
  await open("How test scenarios work", "scenario");
  await press(inspector, "Report a bug");
  await inspector.pick("#buy");
  await open("Help", "expected-value");
  await inspector.runCheck("Similar");
  await open("How Similar works", "similar");
  await press(inspector, "Accessibility");
  await open("How Accessibility works", "accessibility");
  await press(inspector, "More");
  await open("Help", "more");
});

test("the documentation in the extension needs nothing from the internet", async ({
  inspector,
}) => {
  await inspector.open();
  const asked: string[] = [];
  const wrong: string[] = [];
  inspector.page.context().on("request", (request) => asked.push(request.url()));
  inspector.page.context().on("console", (message) => wrong.push(message.text()));
  const docs = await opened(inspector, "Help");
  for (const picture of await docs.locator("main img").all()) {
    await picture.scrollIntoViewIfNeeded();
    await expect
      .poll(() => picture.evaluate((image) => (image as HTMLImageElement).naturalWidth))
      .toBeGreaterThan(0);
  }
  expect(await docs.evaluate(() => document.fonts.check("16px Archivo"))).toBe(true);
  expect(asked.filter((url) => url.startsWith("http"))).toEqual([]);
  expect(wrong).toEqual([]);
  // Links to other parts of the website go to the website.
  const links = await docs
    .locator("a")
    .evaluateAll((all) => all.map((link) => link.getAttribute("href") ?? ""));
  expect(links.filter((link) => !/^(#|docs\.html$|https:)/.test(link))).toEqual([]);
});

test("every part that the panel opens exists", async () => {
  const root = resolve(import.meta.dirname, "../..");
  const [ui, docs] = await Promise.all(
    ["src/page/ui.ts", "site/docs.html"].map((name) => readFile(resolve(root, name), "utf8")),
  );
  const [, list = ""] = /type Topic =([^;]+);/.exec(ui ?? "") ?? [];
  const topics = [...list.matchAll(/"([\w-]+)"/g)].map(([, topic]) => topic);
  expect(topics.length).toBeGreaterThan(10);
  for (const topic of topics) expect(docs).toContain(`<section id="${topic}"`);
});
