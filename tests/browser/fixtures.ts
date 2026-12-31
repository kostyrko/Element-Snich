import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import { type BrowserContext, test as base, chromium, expect, type Page } from "@playwright/test";

const TEST_BUILD = resolve(import.meta.dirname, "../../dist-test");
const PAGES = resolve(import.meta.dirname, "../control-page");
const TYPES: Record<string, string> = { html: "text/html", css: "text/css", js: "text/javascript" };

/** Set CONTROL_FONT_SIZE=16px to break the control page on purpose. I01 must then fail. */
const FONT_SIZE = process.env.CONTROL_FONT_SIZE ?? "14px";

async function startSite() {
  const server = createServer(async (request, response) => {
    const name = new URL(request.url ?? "/", "http://site").pathname.slice(1) || "index.html";
    response.setHeader("Content-Type", TYPES[name.split(".")[1] ?? ""] ?? "text/plain");
    // A strict policy, so every test also proves that the inspector works on careful sites.
    response.setHeader(
      "Content-Security-Policy",
      "default-src 'self'; require-trusted-types-for 'script'",
    );
    try {
      const file = await readFile(resolve(PAGES, name), "utf8");
      response.end(
        name === "control.css" ? file.replace("font-size: 14px", `font-size: ${FONT_SIZE}`) : file,
      );
    } catch {
      response.writeHead(404).end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Missing port");
  return { port: address.port, close: () => server[Symbol.asyncDispose]() };
}

export class Inspector {
  readonly page: Page;
  private readonly context: BrowserContext;
  private readonly extension: string;
  constructor(page: Page, context: BrowserContext, extension: string) {
    this.page = page;
    this.context = context;
    this.extension = extension;
  }

  /** Runs the real toolbar action over the DevTools protocol, which is what grants activeTab. */
  async clickIcon() {
    await this.page.bringToFront();
    const browser = this.context.browser();
    if (!browser) throw new Error("Missing browser");
    const cdp = await browser.newBrowserCDPSession();
    const { targetInfos } = await cdp.send("Target.getTargets", { filter: [{ type: "tab" }] });
    const target = targetInfos.find((item) => item.url === this.page.url());
    if (!target) throw new Error("Missing tab");
    const { extensions } = await cdp.send("Extensions.getExtensions");
    const extension = extensions.find((item) => item.path === this.extension);
    if (!extension) throw new Error("Missing extension");
    await cdp.send("Extensions.triggerAction", { id: extension.id, targetId: target.targetId });
    await cdp.detach();
  }

  get host() {
    return this.page.locator("element-snitch");
  }
  get pickView() {
    return this.host.locator(".pick-view");
  }
  get outline() {
    return this.host.locator(".outline");
  }
  get tooltip() {
    return this.host.locator(".tooltip");
  }
  get panel() {
    return this.host.locator(".element-view");
  }

  async open() {
    await this.clickIcon();
    await expect(this.host).toHaveCount(1);
  }

  async point(selector: string) {
    const box = await this.page.locator(selector).boundingBox();
    if (!box) throw new Error(`No box for ${selector}`);
    await this.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  }

  /** Runs code where the inspector runs, which page scripts can't reach. */
  async runInExtension(expression: string) {
    const cdp = await this.context.newCDPSession(this.page);
    const contexts: { id: number; origin: string }[] = [];
    cdp.on("Runtime.executionContextCreated", ({ context }) => contexts.push(context));
    await cdp.send("Runtime.enable");
    const world = contexts.find(({ origin }) => origin.startsWith("chrome-extension://"));
    if (!world) throw new Error("Missing extension context");
    await cdp.send("Runtime.evaluate", { expression, contextId: world.id });
    await cdp.detach();
  }

  /** Clicks where the element is. Playwright's own click would wait for the element to react. */
  async pick(selector: string) {
    await this.point(selector);
    await this.page.mouse.down();
    await this.page.mouse.up();
  }

  value(label: string) {
    return this.panel.locator(".row", { has: this.page.getByText(label, { exact: true }) });
  }
  get report() {
    return this.panel.getByLabel("Report preview");
  }
  button(name: string) {
    return this.panel.getByRole("button", { name, exact: true });
  }

  async expectValue(label: string, text: string) {
    await this.button(`Expect ${label.toLowerCase()}`).click();
    await this.page.keyboard.type(text);
    return this.value(label).locator(".result");
  }

  async copyReport(format = "Markdown") {
    await this.panel.getByLabel("Format").selectOption(format);
    await this.button("Copy report").click();
    await expect(this.panel.locator(".status")).toContainText(`Copied as ${format}`);
    return this.page.evaluate(() => navigator.clipboard.readText());
  }
}

export const test = base.extend<{
  context: BrowserContext;
  inspector: Inspector;
  extension: string;
}>({
  extension: [TEST_BUILD, { option: true }],
  context: async ({ extension }, use) => {
    // An empty path gives every test a fresh profile.
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
    });
    // A click before the worker has started for the first time is lost.
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    await expect
      .poll(() => worker.evaluate(() => chrome.action.onClicked.hasListeners()))
      .toBe(true);
    await use(context);
    await context.close();
  },
  inspector: async ({ context, extension }, use) => {
    const site = await startSite();
    const page = context.pages()[0] ?? (await context.newPage());
    const errors: Error[] = [];
    page.on("pageerror", (error) => errors.push(error));
    const origin = `http://127.0.0.1:${site.port}`;
    await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin });
    await page.goto(`${origin}/?token=FICTIONAL-TOKEN`);
    await use(new Inspector(page, context, extension));
    await site.close();
    expect(errors).toEqual([]);
  },
});
export { expect };
