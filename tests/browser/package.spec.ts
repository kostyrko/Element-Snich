import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Page } from "@playwright/test";
import { expect, type Inspector, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name, exact: true }).click();

const videoOf = ({ pickView }: Inspector) => pickView.locator(".video > p").first();

async function openPackage(inspector: Inspector, name = "Make a package"): Promise<Page> {
  const opened = inspector.page.context().waitForEvent("page");
  await press(inspector, name);
  const page = await opened;
  await expect(page.getByRole("button", { name: /^Save package/ })).toBeVisible();
  return page;
}

/** Saves the package and unpacks it with the computer's own program. */
async function unpack(page: Page, folder: string): Promise<string[]> {
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /^Save package/ }).click();
  const path = resolve(folder, "package.zip");
  await (await download).saveAs(path);
  await promisify(execFile)("unzip", ["-q", path, "-d", resolve(folder, "out")]);
  return (await readdir(resolve(folder, "out"), { recursive: true })).sort();
}

test("a scenario with a video becomes a package that works offline", async ({
  inspector,
}, testInfo) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  await pickView.getByLabel("Record the page's requests").check();
  await pickView.getByLabel("With what they send").check();
  await pickView.getByLabel("Record a video").check();
  await expect(pickView.locator(".scenario").getByText("private data too")).toBeVisible();
  await press(inspector, "Start recording");
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await expect(pickView.getByRole("button", { name: /^Stop/ })).toHaveCount(1);
  await page.locator("#customer").click();
  await page.keyboard.type("Zofia Kowalska");
  await page.locator("#order").click();
  await expect(page.getByText("Order 17 confirmed")).toBeVisible();
  await page.waitForTimeout(700);
  // The video goes on when the tab opens another page.
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveTitle("Paid");
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await page.locator("#print").click();
  await page.waitForTimeout(700);
  await press(inspector, "Stop");
  await expect(videoOf(inspector)).toHaveText(/^Video: 0:0\d, \d/);

  const packed = await openPackage(inspector);
  await expect(packed.getByLabel("Test scenario (4 steps)")).toBeChecked();
  const names = await unpack(packed, testInfo.outputPath());
  expect(names).toEqual([
    "report.html",
    "scenario.feature",
    "scenario.plan.md",
    "scenario.requests.txt",
    "scenario.spec.ts",
    "scenario.txt",
    "session.json",
    "video.mp4",
  ]);
  const session = JSON.parse(await readFile(testInfo.outputPath("out/session.json"), "utf8"));
  expect(session).toMatchObject({
    format: "element-snitch-session",
    version: 1,
    video: { file: "video.mp4" },
    scenario: { startPage: "/orders.html" },
  });
  expect(JSON.stringify(session)).not.toMatch(/Zofia|SECRET-TOKEN/);

  const report = await page.context().newPage();
  const errors: string[] = [];
  report.on("console", (message) => message.type() === "error" && errors.push(message.text()));
  await report.goto(pathToFileURL(testInfo.outputPath("out/report.html")).href);
  const video = report.locator("video");
  await expect
    .poll(() => video.evaluate((item: HTMLVideoElement) => item.readyState))
    .toBeGreaterThan(0);
  const moment = report.getByRole("button", { name: /Step: Click the "Print the receipt"/ });
  await moment.click();
  await expect
    .poll(() => video.evaluate((item: HTMLVideoElement) => item.currentTime))
    .toBeGreaterThan(0.3);
  await expect(report.getByText("The video can't be shown")).toBeHidden();
  expect(errors).toEqual([]);
});

const workerOf = ({ page }: Inspector) => {
  const [worker] = page.context().serviceWorkers();
  if (!worker) throw new Error("Missing worker");
  return worker;
};

test("a full session has pictures, problems and only what was ticked", async ({
  inspector,
}, testInfo) => {
  const { pickView, panel } = inspector;
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Full");
  await pickView.getByLabel("Session name").fill('Sign <b id="bad">up</b>');
  await press(inspector, "Session (0)");
  await expect(pickView.locator(".video")).toContainText("Up to 5 minutes");
  await inspector.pick("#buy");
  await inspector.expectValue("Height", "44");
  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1");
  await expect(panel).toBeHidden();
  await expect(pickView.locator(".status")).not.toContainText("picture");

  await press(inspector, "Session (1)");
  const packed = await openPackage(inspector);
  await expect(packed.getByLabel("Pictures of findings (1)")).toBeChecked();
  await expect(packed.locator("#status")).toHaveText(/^sign-b-id-bad-up-b-20\d\d-.*\.zip$/);
  await packed.getByText("pictures/finding-1.png").click();
  await expect
    .poll(() =>
      packed.locator("#files img").evaluate((item: HTMLImageElement) => item.naturalWidth),
    )
    .toBeGreaterThan(100);

  // Everything in the other format disappears too when the findings aren't wanted.
  await packed.getByLabel("Findings (1)", { exact: true }).uncheck();
  await expect(packed.getByLabel("Pictures of findings")).toBeDisabled();
  await expect(packed.getByText("Choose at least one thing.")).toBeVisible();
  await expect(packed.getByRole("button", { name: /^Save package/ })).toBeDisabled();
  await packed.getByLabel("Findings (1)", { exact: true }).check();
  await packed.getByLabel("Pictures of findings").uncheck();
  await expect(packed.getByText("pictures/finding-1.png")).toHaveCount(0);
  const names = await unpack(packed, testInfo.outputPath());
  expect(names).toEqual([
    "findings.feature",
    "findings.spec.ts",
    "report.html",
    "session.json",
    "ticket.md",
  ]);
  const html = await readFile(testInfo.outputPath("out/report.html"), "utf8");
  expect(html).toContain("&#60;b id=&#34;bad&#34;&#62;");
  expect(html).not.toContain("<img");

  // The session file can be used for a retest.
  await packed.close();
  const json = await readFile(testInfo.outputPath("out/session.json"), "utf8");
  await press(inspector, "Retest");
  await pickView.getByLabel("Paste an earlier report").fill(json);
  await press(inspector, "Check");
  await expect(pickView.getByText("Fail: 1")).toBeVisible();
});

const readStored = (inspector: Inspector) =>
  workerOf(inspector).evaluate(() => chrome.storage.local.get<Record<string, unknown>>(null));

const readPictures = (inspector: Inspector) =>
  workerOf(inspector).evaluate(
    () =>
      new Promise<string[]>((done) => {
        const request = indexedDB.open("element-snitch");
        request.onsuccess = () => {
          const keys = request.result.transaction("files").objectStore("files").getAllKeys();
          keys.onsuccess = () => done(keys.result.map(String));
          request.result.close();
        };
      }),
  );

test("findings get a picture and a check while a video records, and lose it with the session", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Full");
  await press(inspector, "Record video");
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await expect(pickView.getByText("Press Esc to use the page")).toBeVisible();
  await press(inspector, "Session (0)");
  await inspector.pick("#order");
  await inspector.choose("Add to session");
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1");
  await expect(pickView.locator(".status")).not.toContainText("picture");
  await expect.poll(() => readPictures(inspector)).toHaveLength(1);
  await press(inspector, "Stop video");
  await expect(videoOf(inspector)).toHaveText(/^Video: 0:0\d, \d/);

  await press(inspector, "Session (1)");
  await press(inspector, "Clear session");
  await press(inspector, /^Really clear/);
  await expect.poll(() => readPictures(inspector)).toEqual(["video"]);
});

test("a cancelled or failed video leaves the one before", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Full");
  await press(inspector, "Record video");
  await expect(videoOf(inspector)).toContainText("0:01 of");
  await press(inspector, "Stop video");
  const text = videoOf(inspector);
  await expect(text).toHaveText(/^Video: 0:0\d, \d/);
  const before = await text.textContent();

  const start = () =>
    workerOf(inspector).evaluate(async () => {
      const { video } = await chrome.storage.local.get<Record<string, object>>("video");
      await chrome.storage.local.set({
        video: { state: "recording", startedAt: Date.now(), ms: 0, bytes: 0, previous: video },
      });
    });
  // The page that records is gone, for example because Chrome closed it.
  await start();
  await press(inspector, "Stop video");
  await expect(text).toContainText("wasn't recorded. The one before is still here");
  await expect(text).toContainText(before?.replace("Video: ", "") ?? "missing");
  await press(inspector, "Delete video");
  await press(inspector, "Really delete the video?");
  await expect(text).toContainText("Chrome asks which tab");
  await start();
  await press(inspector, "Stop video");
  await expect(text).toHaveText("The video wasn't recorded.");
  await expect(pickView.getByRole("button", { name: "Try again" })).toBeVisible();
});

test("only problems of the recorded tab and time are kept, without private data", async ({
  inspector,
}) => {
  const { page } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Full");
  const fail = (text: string) => page.evaluate((message) => console.error(message), text);
  await expect(async () => {
    await fail("Before the video");
    await fail("Again");
    const count = inspector.pickView.getByRole("button", { name: /^Problems/ });
    await expect(count).toContainText("2", { timeout: 300 });
  }).toPass();
  await press(inspector, "Record video");
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await page.keyboard.press("Escape");
  await inspector.open();
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await page.locator("#customer").evaluate((field: HTMLInputElement) => {
    field.value = "Zofia Kowalska";
    field.dispatchEvent(new InputEvent("input", { bubbles: true, composed: true }));
  });
  await fail("Again");
  await fail("No order for Zofia Kowalska, password=hunter22");
  const other = await page.context().newPage();
  await other.goto(new URL("/orders.html", page.url()).href);
  await other.evaluate(() => console.error("Other tab"));
  const kept = async () => JSON.stringify((await readStored(inspector)).problems ?? []);
  await expect.poll(kept).toContain("No order for");
  expect(await kept()).toContain("Again");
  expect(await kept()).not.toMatch(/Before the video|Other tab|Zofia|hunter22/);
});

test("the video asks for access only while it records, and can be cancelled and deleted", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  const hasAccess = () =>
    workerOf(inspector).evaluate(() => chrome.permissions.contains({ permissions: ["offscreen"] }));
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Customise");
  await pickView.getByLabel("Video of the tab", { exact: true }).check();
  expect(await hasAccess()).toBe(false);

  // No tab has the name that the tests choose, so Chrome goes on asking.
  await press(inspector, "Record video");
  await expect(videoOf(inspector)).toHaveText("Choose the tab in Chrome's window.");
  await press(inspector, "Cancel video");
  await expect(videoOf(inspector)).toContainText("Chrome asks which tab");
  await expect.poll(hasAccess).toBe(false);

  await page.evaluate(() => {
    document.title = "Orders";
  });
  await press(inspector, "Record video");
  await expect(videoOf(inspector)).toContainText("0:01 of 5:00");
  expect(await hasAccess()).toBe(true);
  // It goes on without the panel.
  await press(inspector, "Close");
  await inspector.open();
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await press(inspector, "Stop video");
  await expect(videoOf(inspector)).toHaveText(/^Video: 0:0\d, \d/);
  await expect.poll(hasAccess).toBe(false);

  const packed = await openPackage(inspector, "Watch");
  await expect(packed.locator("#video")).toBeVisible();
  await packed.close();
  await press(inspector, "Delete video");
  await press(inspector, "Really delete the video?");
  await expect(videoOf(inspector)).toContainText("Chrome asks which tab");
  const empty = page.context().waitForEvent("page");
  await workerOf(inspector).evaluate(() => chrome.tabs.create({ url: "package.html" }));
  await expect((await empty).getByText("There is nothing to pack yet")).toBeVisible();
});

test("problems during a recording are in the package, at their moment in the video", async ({
  inspector,
}, testInfo) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Session (0)");
  await press(inspector, "Full");
  await press(inspector, "Create a test scenario");
  await pickView.getByLabel("Record a video").check();
  await press(inspector, "Start recording");
  await expect(videoOf(inspector)).toContainText("of 5:00");
  await page.locator("#coupon").click();
  await expect(pickView.locator(".scenario .recording")).toContainText("1 problem");
  await page.waitForTimeout(400);
  await press(inspector, "Stop");
  await expect(videoOf(inspector)).toHaveText(/^Video: 0:0\d, \d/);
  const packed = await openPackage(inspector);
  await expect(packed.getByLabel("Problems that came up")).toBeChecked();
  await unpack(packed, testInfo.outputPath());
  const html = await readFile(testInfo.outputPath("out/report.html"), "utf8");
  expect(html).toMatch(/class="problem" data-at="[\d.]+"><b>0:0\d<\/b> Problem: Failed request/);
  const { problems } = JSON.parse(await readFile(testInfo.outputPath("out/session.json"), "utf8"));
  expect(problems[0]).toMatchObject({ kind: "request", page: "/orders.html", count: 1 });

  // They belong to this scenario, so they go with it.
  await packed.close();
  await press(inspector, "Delete scenario");
  await press(inspector, /^Really delete/);
  await expect
    .poll(() =>
      workerOf(inspector).evaluate(
        async () => (await chrome.storage.local.get("problems")).problems,
      ),
    )
    .toBeUndefined();
});
