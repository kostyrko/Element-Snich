import { expect, Inspector, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name, exact: true }).click();
const copied = (inspector: Inspector) =>
  inspector.page.evaluate(() => navigator.clipboard.readText());

async function openPage(inspector: Inspector) {
  const { page } = inspector;
  page.removeAllListeners("pageerror");
  await page.goto(new URL("/problems.html", page.url()).href);
  await inspector.open();
}
const isWatched = (inspector: Inspector, name: "console" | "requests") =>
  inspector.page.evaluate((key) => Symbol.for(key) in globalThis, `element-snitch:${name}`);

/** Clicks something in the page without picking it. */
const use = (inspector: Inspector, selector: string) =>
  inspector.page.locator(selector).evaluate((element: HTMLElement) => element.click());

test("nothing is watched until the tester asks for it", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await openPage(inspector);
  await use(inspector, "#calls");
  await expect(page).toHaveTitle("Done");
  await press(inspector, "Problems");
  await expect(pickView).toContainText("can list console errors and failed requests");
  await expect(pickView.locator("li:visible")).toHaveCount(0);
  expect(await isWatched(inspector, "console")).toBe(false);
});

test("Reload and watch lists problems from the very start, without private parts", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  await openPage(inspector);
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  await press(inspector, "Reload and watch");
  await expect(pickView.getByRole("button", { name: "Problems (2)" })).toBeVisible();
  await press(inspector, "Problems (2)");
  const list = pickView.locator("li:visible");
  await expect(list.filter({ hasText: "Console error: Cart sync failed" })).toContainText(
    "https://shop.example/pay",
  );
  await expect(list.filter({ hasText: "GET /early.json: status 404" })).toHaveCount(1);
  await expect(list).toHaveCount(2);
  await press(inspector, "Show 1 warning");
  await expect(list).toHaveCount(3);

  await use(inspector, "#again");
  await use(inspector, "#again");
  const repeated = list.filter({ hasText: "TypeError: total is undefined" });
  await expect(repeated).toContainText("2 times");
  await expect(repeated).toContainText("/problems.js:");

  await use(inspector, "#calls");
  await expect(page).toHaveTitle("Done");
  await expect(list.filter({ hasText: "PUT /order.json: status 404" })).toHaveCount(1);
  await expect(list.filter({ hasText: "POST /pay.json: status 404" })).toHaveCount(1);
  await expect(list.filter({ hasText: "GET http://127.0.0.1:9/down: no answer" })).toHaveCount(1);
  await expect(list.filter({ hasText: "/index.html" })).toHaveCount(0);
  await expect(pickView).not.toContainText("SECRET");
});

test("a problem becomes a ticket or a finding", async ({ inspector }) => {
  const { pickView } = inspector;
  await openPage(inspector);
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  await expect.poll(() => isWatched(inspector, "console")).toBe(true);
  await use(inspector, "#again");
  const item = pickView.locator("li:visible").filter({ hasText: "total is undefined" });
  await item.getByRole("button", { name: "Copy ticket" }).click();
  await expect(pickView.locator(".status")).toHaveText("Copied the ticket");
  const ticket = await copied(inspector);
  expect(ticket).toContain("## Console error: Uncaught TypeError: total is undefined");
  expect(ticket).toContain("The page works without this problem.");
  expect(ticket).not.toContain("All measured values");
  expect(ticket).not.toContain("127.0.0.1");

  expect(ticket).not.toContain("Styles are computed");
  await pickView.getByLabel("Put the page address in the tickets").check();
  await item.getByRole("button", { name: "Copy ticket" }).click();
  await expect.poll(() => copied(inspector)).toContain("/problems.html");
  await pickView.getByLabel("Put the page address in the tickets").uncheck();
  await item.getByRole("button", { name: "Add to session" }).dblclick();
  await expect(pickView.locator(".status")).toContainText("Saved as finding 1");
  await press(inspector, "Session (1)");
  await expect(pickView.locator("li:visible")).toContainText("The whole page");
  await pickView.getByLabel("Session format").selectOption("Gherkin");
  await press(inspector, "Copy session (1)");
  await expect(pickView.locator(".status")).toContainText("Copied 1 finding");
  expect(await copied(inspector)).toContain("Then it should work without this problem");

  await press(inspector, "Retest");
  await pickView.getByLabel("Paste an earlier report").fill(await copied(inspector));
  await press(inspector, "Check");
  await expect(pickView.locator("li:visible")).toContainText("Check by eye");
  await expect(pickView.locator("li:visible")).toContainText("total is undefined");
  await expect(pickView.locator("li:visible").getByRole("button")).toHaveCount(0);
});

test("an element's report can include the problems, and the panel shows how many", async ({
  inspector,
}) => {
  await openPage(inspector);
  await inspector.pick("#buy");
  await inspector.button("Checks").click();
  await expect(inspector.button("Problems")).toBeHidden();
  await inspector.button("Pick again").click();
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  await expect.poll(() => isWatched(inspector, "console")).toBe(true);
  await use(inspector, "#again");
  await expect(inspector.pickView.getByRole("button", { name: "Problems (2)" })).toBeVisible();
  await inspector.pick("#buy");
  await inspector.button("Checks, 2 on the page to look at").click();
  await inspector.button("Problems: 2").click();
  expect(await inspector.copyReport()).toContain("Console error: Uncaught TypeError: total is");
});

test("Light, Full and Customise decide what is watched, and the choice is kept", async ({
  inspector,
}) => {
  const { page, pickView } = inspector;
  await openPage(inspector);
  await press(inspector, "Session (0)");
  await expect(pickView.getByRole("button", { name: "Light" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await press(inspector, "Customise");
  await pickView.getByLabel("Failed requests").check();
  await expect.poll(() => isWatched(inspector, "requests")).toBe(true);
  await use(inspector, "#again");
  await use(inspector, "#calls");
  await expect(page).toHaveTitle("Done");
  // One of them is from before, when nothing was watched yet. Chrome remembers those.
  await press(inspector, "Problems (4)");
  await expect(pickView).not.toContainText("total is undefined");

  await page.reload();
  await inspector.open();
  await expect(pickView.getByRole("button", { name: "Problems (1)" })).toBeVisible();
  await press(inspector, "Session (0)");
  await expect(pickView.getByLabel("Failed requests")).toBeChecked();
  await press(inspector, "Light");
  await expect(pickView.getByRole("button", { name: "Problems", exact: true })).toBeVisible();
  await use(inspector, "#calls");
  await page.reload();
  await inspector.open();
  await expect(pickView.getByRole("button", { name: "Problems", exact: true })).toBeVisible();
  expect(await isWatched(inspector, "requests")).toBe(false);
});

test("the page works the same while it is watched", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await openPage(inspector);
  await page.route("**/slow.json", () => {});
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  await expect.poll(() => isWatched(inspector, "requests")).toBe(true);
  const result = await page.evaluate(async () => {
    const rejections: string[] = [];
    addEventListener("unhandledrejection", ({ reason }) => rejections.push(String(reason)));
    let reads = 0;
    const secret = {
      password: "SECRET",
      get token() {
        reads += 1;
        return "SECRET";
      },
    };
    console.error("Login failed", secret);
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();
    console.error(proxy, Object.assign(new Error(), { message: Symbol("x") }));
    dispatchEvent(new Event("error"));
    const names = await Promise.all(
      [
        fetch("http://"),
        fetch("/index.html", { body: "x" }),
        fetch("/slow.json", { signal: AbortSignal.timeout(50) }),
      ].map((answer) => answer.then(String, ({ name }) => name)),
    );
    fetch("http://127.0.0.1:9/unhandled");
    await new Promise((resolve) => setTimeout(resolve, 300));
    return { reads, names, rejections };
  });
  expect(result.reads).toBe(0);
  expect(result.names).toEqual(["TypeError", "TypeError", "TimeoutError"]);
  expect(result.rejections).toEqual(["TypeError: Failed to fetch"]);
  await expect(pickView).toContainText("Login failed {password, token}");
  await expect(pickView).toContainText("GET /slow.json: no answer in time");
  await expect(pickView).not.toContainText("SECRET");
  await expect(pickView).not.toContainText("Failed to construct");
  await expect(pickView).not.toContainText("/index.html");
});

test("another open tab is watched too", async ({ inspector, context, extension }) => {
  const { page } = inspector;
  await openPage(inspector);
  const other = await context.newPage();
  await other.goto(page.url());
  await new Inspector(other, context, extension).open();
  await page.bringToFront();
  await press(inspector, "Problems");
  await press(inspector, "Watch for problems");
  for (const tab of [page, other]) {
    await expect
      .poll(() => tab.evaluate(() => Symbol.for("element-snitch:console") in globalThis))
      .toBe(true);
  }
});
