// Takes the website's pictures of the panel, from the website's own example. After a change of the
// panel, run: npm run site && node scripts/build.ts --test && node scripts/pictures.ts
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dirname, "..");
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

const browser = await chromium.launch();
for (const colorScheme of ["light", "dark"] as const) {
  const context = await browser.newContext({
    colorScheme,
    viewport: { width: 1280, height: 690 },
    deviceScaleFactor: 2,
    permissions: ["clipboard-read", "clipboard-write"],
  });
  const page = await context.newPage();
  await page.route("**/*", async (route) => {
    const name = new URL(route.request().url()).pathname.slice(1) || "index.html";
    if (name.startsWith("images/")) return route.abort();
    // The test build, because Playwright can't look into a closed shadow root.
    const folder = name === "inspector.js" ? "dist-test" : "_site";
    const body = await readFile(resolve(root, folder, name));
    await route.fulfill({ body, contentType: TYPES[name.split(".")[1] ?? ""] ?? "image/png" });
  });
  await page.goto("https://localhost/");
  await page.locator("[data-sample]").evaluate((sample) => sample.scrollIntoView());

  const panel = page.locator("element-snitch .panel:visible");
  const click = (name: string) => panel.getByRole("button", { name, exact: true }).click();
  const pick = async (selector: string) => {
    const box = await page.locator(selector).boundingBox();
    if (!box) throw new Error(`No box for ${selector}`);
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  };
  const take = (name: string) =>
    panel.screenshot({
      path: resolve(root, `site/images/${name}-${colorScheme}.png`),
      // The corners are round, and what is behind the panel would show there.
      style: "body { visibility: hidden } html { background: transparent }",
      omitBackground: true,
    });

  await page.locator("[data-start]").click();
  await click("Session (0)");
  await panel.getByLabel(/^Save the page address/).check();
  await pick(".sample li:last-child button");
  await click("Checks");
  await click("Similar");
  await click("Expect height 40px");
  await take("panel");
  await click("More ways to copy");
  await click("Add to session");
  await pick(".sample h3");
  await panel.getByLabel("Expected font size").fill("20");
  await click("Add to session");
  await click("Session (2)");
  await click("Copy session (2)");
  const report = await page.evaluate(() => navigator.clipboard.readText());

  await page.addStyleTag({ content: ".sample li:last-child button { height: 40px !important }" });
  await click("Retest");
  await panel.getByLabel("Paste an earlier report").fill(report);
  await click("Check");
  await panel.getByLabel("Paste an earlier report").evaluate((field) => field.scrollTo(0, 0));
  await panel.getByText("Pass: 1").waitFor();
  await take("retest");

  await click("Retest");
  await click("Create a test scenario");
  await click("Start recording");
  await page.locator(".sample li:last-child button").click();
  await click("Add expected result");
  await pick(".sample li:first-child span");
  await panel.getByText("What should be true?").waitFor();
  await take("expected");
  await click("The list has 4 items");
  await click("Stop");
  await take("scenario");
  await context.close();
}
await browser.close();
