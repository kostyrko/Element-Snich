import { runDrafts } from "./drafts.ts";
import { expect, type Inspector, stoppedStreams, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name, exact: true }).click();

async function startRecording(inspector: Inspector, withContents: boolean) {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  await pickView.getByLabel("Record the page's requests").check();
  if (withContents) await pickView.getByLabel("With what they send").check();
  await press(inspector, "Start recording");
  await expect
    .poll(() => page.evaluate(() => Symbol.for("element-snitch:flow") in globalThis))
    .toBe(true);
}

async function order({ page, pickView }: Inspector) {
  await page.locator("#customer").click();
  await page.keyboard.type("Anna Secret");
  await page.locator("#amount").click();
  await page.keyboard.type("4521");
  await page.locator("#order").click();
  await expect(page.getByText("Order 17 confirmed")).toBeVisible();
  await expect(pickView.locator(".recording")).toContainText("2 requests");
  // Page changes are noticed when the page has been quiet for a moment.
  await page.waitForTimeout(600);
}

const stored = (inspector: Inspector) =>
  inspector.page
    .context()
    .serviceWorkers()[0]
    ?.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));

async function choose({ pickView }: Inspector, format: string) {
  // A person focuses the list by using it, and Playwright doesn't.
  await pickView.getByLabel("Scenario format").focus();
  await pickView.getByLabel("Scenario format").selectOption(format);
}

async function copy(inspector: Inspector, format: string) {
  await choose(inspector, format);
  await press(inspector, "Copy");
  await expect(inspector.pickView.locator(".status")).toContainText("Copied the scenario");
  return inspector.page.evaluate(() => navigator.clipboard.readText());
}

test("a click, its requests and what the page then showed", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, true);
  await order(inspector);
  await page.locator("#coupon").click();
  await expect(page.getByText("doesn't work (422)")).toBeVisible();
  await page.waitForTimeout(600);
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveTitle("Paid");
  await expect(pickView.locator(".recording")).toHaveText("Recording: 5 steps, 3 requests");
  await press(inspector, "Stop");

  await expect(pickView.locator(".flow-title")).toHaveText([
    "2 requests",
    /^POST \/api\/coupon: status 422, \d+ ms$/,
    "What the page showed",
  ]);
  const text = (await copy(inspector, "Requests")).replace(/\d+ ms/g, "9 ms");
  expect(text).toContain(`4. Click the "Order" button
   Request: POST /api/orders: status 201, 9 ms
      Parameters: {"source":"web","key":"‹hidden›"}
      Sent: {"customer":"‹customer›","amount":"‹amount›","delivery":"Post","password":"‹hidden›"}
      Received: {"id":17,"token":"‹hidden›","got":{"customer":"‹customer›","amount":"‹amount›","delivery":"Post","password":"‹hidden›"}}
   Request: GET /api/orders/17: status 200, 9 ms
      Received: {"id":17,"token":"‹hidden›","got":""}
   Page: The address is now /orders.html/17
   Page: The "Order 17 confirmed" heading is shown
5. Click the "Use coupon" button
   Request: POST /api/coupon: status 422, 9 ms
      Sent: {"coupon":"WINTER","card_number":"‹hidden›"}`);
  expect(text).toContain("Page: The page /paid.html opened: status 200");
  expect(await stored(inspector)).not.toMatch(/Anna|4521|SECRET-|4111/);
});

test("requests can be moved, removed and turned into an expected result", async ({ inspector }) => {
  const { pickView } = inspector;
  await startRecording(inspector, true);
  await order(inspector);
  await press(inspector, "Stop");
  await press(inspector, "Step 4: 2 requests");
  await expect(pickView.locator(".flow-entry pre").nth(1)).toContainText('"amount": "‹amount›"');
  await press(inspector, 'Use as expected result, The "Order 17 confirmed" heading is shown');
  await expect(pickView.getByRole("textbox", { name: "Expected result, step 4" })).toHaveValue(
    'The "Order 17 confirmed" heading is shown',
  );
  await press(inspector, "Move to step 3, GET /api/orders/17");
  await expect(pickView.locator(".flow-title")).toHaveText([
    /^GET \/api\/orders\/17: status 200/,
    /^POST \/api\/orders: status 201/,
  ]);
  await press(inspector, "Remove, POST /api/orders");
  await press(inspector, "Remove, The address is now /orders.html/17");
  await expect(pickView.locator(".flow-title")).toHaveCount(1);
});

test("without contents, only the names of requests are kept", async ({ inspector }) => {
  const { pickView } = inspector;
  await startRecording(inspector, false);
  await order(inspector);
  await press(inspector, "Stop");
  const text = await copy(inspector, "Requests");
  expect(text).toContain("Request: POST /api/orders: status 201");
  expect(text).not.toMatch(/Sent|Received|Parameters|source/);
  await choose(inspector, "Playwright");
  await expect(pickView.getByLabel("Use the recorded answers")).toBeHidden();
  // A ticket about a bug has them too.
  await press(inspector, "Report a bug");
  await inspector.pick("#quiet");
  await inspector.button("More").click();
  await inspector.panel.getByLabel(/Put the recorded steps/).check();
  expect(await inspector.copyReport()).toContain(
    'Click the "Order" button (POST /api/orders: status 201, GET /api/orders/17: status 200).',
  );
});

test("requests aren't recorded unless the tester chose it", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await page.goto(new URL("/orders.html", page.url()).href);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  await expect(pickView.getByLabel("Record the page's requests")).not.toBeChecked();
  await press(inspector, "Start recording");
  await page.locator("#order").click();
  await expect(page.getByText("Order 17 confirmed")).toBeVisible();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  expect(await page.evaluate(() => Symbol.for("element-snitch:flow") in globalThis)).toBe(false);
  await press(inspector, "Stop");
  await expect(pickView.locator(".flow-title")).toHaveCount(0);
  await expect(
    pickView.getByLabel("Scenario format").locator("option", { hasText: "Requests" }),
  ).toHaveAttribute("hidden");
});

test("the Playwright draft does the same steps", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, true);
  await order(inspector);
  await press(inspector, "Add expected result");
  await inspector.pick("#result h2");
  await press(inspector, "It is shown");
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveTitle("Paid");
  await expect(pickView.locator(".recording")).toContainText("5 steps");
  await press(inspector, "Stop");
  const real = await copy(inspector, "Playwright");
  await pickView.getByLabel("Use the recorded answers").check();
  const mocked = await copy(inspector, "Playwright");
  expect(real).toContain(`  // 4. Click the "Order" button
  const answer1 = answerTo(page, "POST", "/api/orders");
  const answer2 = answerTo(page, "GET", "/api/orders/*");
  await page.getByRole("button", { name: "Order", exact: true }).click();
  expect((await answer1).status()).toBe(201);
  expect((await answer2).status()).toBe(200);
  await expect(page).toHaveURL((url) => isAddress(url, "/orders.html/*"));
  // Expected: The "Order 17 confirmed" heading is shown
  await expect(page.getByRole("heading", { name: "Order 17 confirmed", exact: true })).toBeVisible();`);
  expect(mocked).not.toMatch(/Anna|4521|SECRET-/);
  // The page in the mocked test gets another number than the server would give.
  const other = mocked.replaceAll('"id":17', '"id":18').replaceAll("Order 17", "Order 18");
  const drafts = { "real.spec.ts": real, "mocked.spec.ts": other };
  const said = await runDrafts(test.info().outputPath("draft"), drafts, page.url());
  expect(said).toContain("2 passed");
});

test("what was typed stays hidden letter by letter and on the next page", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, true);
  await page.locator("#customer").click();
  await page.keyboard.type("Zofia Kowalska");
  await page.locator("#search").click();
  await page.keyboard.type("diabetes", { delay: 60 });
  await page.waitForTimeout(700);
  await page.getByRole("link", { name: "Done" }).click();
  await expect(page).toHaveTitle("Paid");
  await expect(pickView.locator(".recording")).toContainText("3 steps");
  await page.locator("#print").click();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 4 steps, 9 requests");
  await press(inspector, "Stop");
  const text = await copy(inspector, "Requests");
  expect(text.match(/Parameters: {"term":"‹search›"}/g)).toHaveLength(8);
  // The counter changed with every letter, and only its last text is worth keeping.
  expect(text.match(/letters/g)).toHaveLength(1);
  expect(text).toContain('Sent: {"customer":"‹customer›"}');
  expect(await stored(inspector)).not.toMatch(/Zofia|Kowalska|diab/);
  const memory = await page
    .context()
    .serviceWorkers()[0]
    ?.evaluate(() => chrome.storage.session.get("typed"));
  expect(memory).toEqual({});
});

test("unusual requests are recorded, and the page notices nothing", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, true);
  const before = stoppedStreams;
  await page.locator("#stream").click();
  await expect.poll(() => stoppedStreams).toBe(before + 1);
  await page.locator("#again").click();
  await page.locator("#library").click();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 3 steps, 4 requests");
  await page.waitForTimeout(300);
  await press(inspector, "Stop");
  const text = await copy(inspector, "Requests");
  expect(text).toContain("Received: Not shown: application/x-ndjson");
  for (const name of ["first", "second", "angular"]) {
    expect(text).toContain(`Request: GET /api/${name}: status 200`);
  }
});

test("a page can't turn on contents", async ({ inspector }) => {
  const { page } = inspector;
  await startRecording(inspector, false);
  await page.evaluate(() => {
    window.dispatchEvent(new CustomEvent("element-snitch:flow-ask", { detail: "contents" }));
  });
  await order(inspector);
  expect(await stored(inspector)).not.toMatch(/"(sent|received|parameters)":/);
});

test("a press on a request line does just that, also when the panel is full", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, false);
  for (let count = 0; count < 8; count += 1) {
    await page.locator("#again").click();
    await page.locator("#quiet").click();
  }
  await press(inspector, "Stop");
  const list = pickView.getByRole("textbox", { name: /step \d/i });
  await expect(list).toHaveCount(16);
  for (const step of [2, 4, 6]) {
    const line = pickView.getByRole("button", { name: `Step ${step}: 2 requests`, exact: true });
    // The list is drawn again when the last answers come in.
    await expect(() => line.scrollIntoViewIfNeeded({ timeout: 500 })).toPass();
    const box = await line.boundingBox();
    if (!box) throw new Error("Missing line");
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(50);
    await page.mouse.up();
    await expect(line).toHaveAttribute("aria-expanded", "true");
  }
  await expect(list).toHaveCount(16);
});
