// The website, with the real inspector on it. It uses the test build, to look into the panel.
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";

const root = resolve(import.meta.dirname, "../..");
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

const test = base.extend<{ page: Page }>({
  page: async ({ page, context }, use) => {
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    // In a folder, as on GitHub Pages. Everything has to come from there.
    await page.route("**/*", async (route) => {
      const { pathname } = new URL(route.request().url());
      expect(pathname).toMatch(/^\/Element-Snich\//);
      const name = pathname.slice("/Element-Snich/".length) || "index.html";
      const folder = name === "inspector.js" ? "dist-test" : "_site";
      const body = await readFile(resolve(root, folder, name));
      await route.fulfill({ body, contentType: TYPES[name.split(".")[1] ?? ""] ?? "image/png" });
    });
    await page.goto("https://localhost/Element-Snich/");
    await use(page);
    expect(errors).toEqual([]);
  },
});

const panelOf = (page: Page) => page.locator("element-snitch .panel:visible");
async function start(page: Page) {
  await page.getByRole("button", { name: "Start Element Snitch" }).click();
  await expect(panelOf(page)).toBeVisible();
}
const click = (page: Page, name: string) =>
  panelOf(page).getByRole("button", { name, exact: true }).click();

async function pick(page: Page, selector: string) {
  await page.locator(selector).scrollIntoViewIfNeeded();
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`No box for ${selector}`);
  // Near the left edge, away from the panel.
  await page.mouse.click(box.x + 5, box.y + box.height / 2);
}

test("the example's three mistakes can be found, fixed and retested", async ({ page }) => {
  const panel = panelOf(page);
  await start(page);
  await pick(page, ".sample li:last-child button");
  await click(page, "Checks");
  await click(page, "Similar");
  await expect(panel).toContainText("height: 3 of 4 have 40px, this one has 36px.");
  // The instructions and the example stay readable beside the panel.
  const [sampleBox, panelBox] = [
    await page.locator("[data-sample]").boundingBox(),
    await panel.boundingBox(),
  ];
  expect((sampleBox?.x ?? 0) + (sampleBox?.width ?? 0)).toBeLessThan(panelBox?.x ?? 0);
  await click(page, "Expect height 40px");
  await click(page, "More ways to copy");
  await click(page, "Add to session");

  await pick(page, ".sample .terms");
  await click(page, "Checks");
  await click(page, "Accessibility");
  await expect(panel).toContainText("Contrast is 2.21, needed is 4.5.");
  await click(page, "Pick again");

  await pick(page, ".sample h3");
  await panel.getByLabel("Expected font size").fill("20");
  await expect(panel).toContainText("2 px smaller than expected");
  await click(page, "Add to session");

  await click(page, "Session (2)");
  await click(page, "Copy session (2)");
  await expect(panel).toContainText("Copied 2 findings");
  const report = await page.evaluate(() => navigator.clipboard.readText());
  // The report on the page is a real one, only shorter. The window has another size here.
  const example = await page.locator("pre").innerText();
  for (const line of example.split("\n")) {
    if (!line.startsWith("1. Open the page")) expect(report).toContain(line);
  }

  await click(page, "Close");
  await page.getByRole("button", { name: "Fix the page" }).click();
  await start(page);
  await click(page, "Retest");
  await panel.getByLabel("Paste an earlier report").fill(report);
  await click(page, "Check");
  await expect(panel).toContainText("Pass: 2");
});

test("the example can be recorded as a test scenario", async ({ page }) => {
  const panel = panelOf(page);
  await start(page);
  await click(page, "Create a test scenario");
  await click(page, "Start recording");
  await page.locator(".sample li:nth-child(2) button").click();
  await expect(panel).toContainText("Recording: 1 step");
  await click(page, "Stop");
  await expect(panel.getByLabel("Step 2", { exact: true })).toHaveValue(
    /^Click the .*"Add" button/,
  );
});

test("the documentation uses the names that the panel has", async ({ page }) => {
  await page.goto("https://localhost/Element-Snich/docs.html");
  const names = new Set(await page.locator("main em").allInnerTexts());
  const files = ["page", "package"].map((folder) => resolve(root, "src", folder));
  const sources = await Promise.all(
    files.map(async (folder) => {
      const inside = (await readdir(folder)).filter((name) => name.endsWith(".ts"));
      return Promise.all(inside.map((name) => readFile(resolve(folder, name), "utf8")));
    }),
  );
  const code = sources.flat().join("\n");
  // These are put together from two parts.
  const known = ["Show all 13 values", "Copy as Playwright test", "Save .spec.ts"];
  const plain = (name: string) => name.replace("’", "'");
  const wrong = [...names].filter((name) => !known.includes(name) && !code.includes(plain(name)));
  expect(names.size).toBeGreaterThan(30);
  expect(wrong).toEqual([]);
});

for (const name of ["", "docs.html"]) {
  for (const colorScheme of ["light", "dark"] as const) {
    for (const width of [320, 390, 768, 1280]) {
      test(`fits ${width} px and is accessible, ${colorScheme} ${name}`, async ({ page }) => {
        await page.goto(`https://localhost/Element-Snich/${name}`);
        await page.emulateMedia({ colorScheme });
        await page.setViewportSize({ width, height: 800 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
        await page.addScriptTag({ path: resolve(root, "node_modules/axe-core/axe.min.js") });
        const problems = await page.evaluate(async () => {
          // The example's pale line is one of its mistakes.
          const { violations } = await (
            window as unknown as { axe: typeof import("axe-core") }
          ).axe.run({ exclude: [".sample .terms"] });
          return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html)}`);
        });
        expect(problems).toEqual([]);
      });
    }
  }

  test(`every link and file on the page exists ${name}`, async ({ page }) => {
    await page.goto(`https://localhost/Element-Snich/${name}`);
    const missing = await page.evaluate(async () => {
      const urls = [...document.querySelectorAll("[href], [src], [srcset]")].map((element) => {
        const name = ["href", "src", "srcset"].find((attribute) => element.hasAttribute(attribute));
        return new URL(element.getAttribute(name ?? "") ?? "", location.href);
      });
      const results = await Promise.all(
        urls
          .filter(({ origin }) => origin === location.origin)
          .map(async (url) => {
            const answer = await fetch(url).catch(() => undefined);
            if (!answer?.ok) return [url.href];
            if (!url.hash) return [];
            const target = new DOMParser().parseFromString(await answer.text(), "text/html");
            return target.querySelector(url.hash) ? [] : [url.href];
          }),
      );
      return results.flat();
    });
    expect(missing).toEqual([]);
  });
}
