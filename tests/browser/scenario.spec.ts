import { expect, Inspector, test } from "./fixtures.ts";

const press = (inspector: Inspector, name: string | RegExp) =>
  inspector.pickView.getByRole("button", { name, exact: true }).click();
const steps = (inspector: Inspector) =>
  inspector.pickView
    .getByRole("textbox", { name: /step \d/i })
    .evaluateAll((fields) => fields.map((field) => (field as HTMLTextAreaElement).value));

async function startRecording(inspector: Inspector, path = "/shop.html") {
  const { page, pickView } = inspector;
  await page.goto(new URL(path, page.url()).href);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  await press(inspector, "Start recording");
  await expect(pickView.locator(".recording")).toHaveText("Recording: 0 steps");
}

test("a scenario is recorded over two pages, edited and copied", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  await page.locator("#email").click();
  await page.keyboard.type("secret@example.com");
  await page.locator("#password").click();
  await page.keyboard.type("SECRET");
  await page.locator("#delivery").focus();
  await page.keyboard.press("c");
  await page.getByText("I accept the terms").click();
  await page.locator("#apply span").click();
  await page.locator("#text").click();
  await page.locator("#card").click();
  await page.locator("#pay").click();

  await expect(page).toHaveTitle("Paid");
  await expect(pickView.locator(".hint").filter({ hasText: "Pay" })).toBeVisible();
  await press(inspector, "Add expected result");
  await inspector.pick("#thanks");
  await press(inspector, "It is shown");
  // Picking a button must not count as a click on it.
  await press(inspector, "Add expected result");
  await inspector.pick("#print");
  await press(inspector, "It is shown");
  await page.locator("#print").click();
  await press(inspector, "Stop");
  expect(await steps(inspector)).toEqual([
    'Type <email> in the "Email" field',
    'Type <password> in the "Password" field',
    'Choose "Courier" in the "Delivery" list',
    'Tick the "I accept the terms" checkbox',
    'Click the "Apply code" button',
    'Click the text "Gift card"',
    'Click the "Pay" button',
    'The "Thank you" heading is shown',
    'The "Print the receipt" button is shown',
    'Click the "Print the receipt" button',
  ]);

  await pickView.getByLabel("Scenario name").fill("Pay by card");
  await pickView.getByLabel("Step 7", { exact: true }).focus();
  await press(inspector, "Remove, step 7");
  await press(inspector, "Join with previous, step 7");
  await pickView.getByLabel("Step 2", { exact: true }).fill("Enter <email>");
  await press(inspector, "Copy");
  await expect(pickView.locator(".status")).toHaveText("Copied the scenario as a test case");
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  expect(await copied()).toBe(`Test case: Pay by card

1. Open the page /shop.html
2. Enter <email>
3. Type <password> in the "Password" field
4. Choose "Courier" in the "Delivery" list
5. Tick the "I accept the terms" checkbox
6. Click the "Apply code" button and click the "Pay" button
   Expected: The "Thank you" heading is shown
   Expected: The "Print the receipt" button is shown
7. Click the "Print the receipt" button
`);
  await pickView.getByLabel("Scenario format").selectOption("Gherkin");
  await press(inspector, "Copy");
  await expect(pickView.locator(".status")).toHaveText("Copied the scenario as Gherkin");
  expect(await copied()).toContain("      | email | password |");

  // It is still there after a reload, but nothing opens or records by itself any more.
  await page.reload();
  await expect(inspector.host).toHaveCount(0);
  await inspector.open();
  await press(inspector, "Create a test scenario");
  expect(await steps(inspector)).toHaveLength(8);
  await press(inspector, "Delete scenario");
  await press(inspector, "Really delete 8 steps?");
  await expect(pickView.getByRole("button", { name: "Start recording" })).toBeFocused();
});

test("keys, reloads and Back are steps, and Esc belongs to the page", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  const count = pickView.locator(".recording");
  await page.locator("#text").click();
  await page.keyboard.press("Escape");
  await expect(count).toHaveText("Recording: 1 step");
  await page.locator("#email").focus();
  await page.keyboard.type("a@b.pl");
  await page.keyboard.press("Enter");
  await expect(page).toHaveTitle("Paid");
  await expect(count).toHaveText("Recording: 3 steps");
  await page.waitForTimeout(1100);
  await page.reload();
  await expect(count).toHaveText("Recording: 4 steps");
  await page.waitForTimeout(1100);
  await page.goBack();
  await expect(page).toHaveTitle("Shop");
  await expect(count).toHaveText("Recording: 5 steps");
  await press(inspector, "Stop");
  expect(await steps(inspector)).toEqual([
    "Press Escape",
    'Type <email> in the "Email" field',
    'Press Enter in the "Email" field',
    "Reload the page",
    "Go back",
  ]);
});

test("a bug found while recording gets the steps", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  await page.locator("#apply").click();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  await press(inspector, "Report a bug");
  await inspector.pick("#pay");
  await expect(inspector.panel).toContainText("The ticket has your recorded steps");
  expect(await inspector.copyReport()).toContain('2. Click the "Apply code" button.\n3. Find the');
  await inspector.button("More").click();
  await inspector.panel.getByLabel("Put the recorded steps (1) in the ticket").uncheck();
  expect(await inspector.copyReport()).not.toContain("Apply code");
});

test("closing stops the recording", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  await page.locator("#apply").click();
  await pickView.getByRole("button", { name: "Close" }).click();
  await page.reload();
  await page.waitForTimeout(300);
  await expect(inspector.host).toHaveCount(0);
});

test("what was typed never gets into a step", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, "/controls.html");
  await page.locator("#email").click();
  await page.keyboard.type("secret@x.pl");
  await page.locator("#continue").click();
  await page.locator("#editor").click();
  await page.keyboard.type("My secret message");
  await press(inspector, "Add expected result");
  await inspector.pick("#editor");
  await press(inspector, "It is shown");
  await page.locator("#editor").click();
  await page.keyboard.press("Enter");
  await expect(pickView.locator(".recording")).toHaveText("Recording: 5 steps");
  await press(inspector, "Add expected result");
  await inspector.pick("#sent");
  await press(inspector, "It is shown");
  await press(inspector, "Stop");
  expect(await steps(inspector)).toEqual([
    'Type <email> in the "Email" field',
    'Click the "Continue as ‹email›" button',
    'Type <message> in the "Message" field',
    'The "Message" field is shown',
    'Press Enter in the "Message" field',
    'The text "‹message›" is shown',
  ]);
  const stored = await page
    .context()
    .serviceWorkers()[0]
    ?.evaluate(async () => JSON.stringify(await chrome.storage.local.get(null)));
  expect(stored).not.toMatch(/secret/i);
});

test("icons, custom controls and frames", async ({ inspector }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector, "/controls.html");
  await page.locator("#cog").click();
  await page.locator("#delete path").click();
  await page.locator("#bold").click();
  await page.locator("#toggle").click();
  await page.locator("#suggestion").click({ noWaitAfter: true });
  await page.locator("#frame").click();
  await expect(pickView.locator(".status")).toContainText("This part is a frame");
  await page.locator("#open").click();
  await press(inspector, "Stop");
  expect(await steps(inspector)).toEqual([
    'Click the text "Settings"',
    'Click the "Delete row" button',
    'Click the "‹b› Bold" button',
    'Click the "Show more" button',
    'Click the text "London"',
    'Click the "Open dialog" button',
  ]);
  await expect(pickView).toContainText("Open the page /controls.html");
  // Editing doesn't take Esc from the page.
  await page.locator("#dialog").click();
  await page.keyboard.press("Escape");
  await expect(page.locator("#dialog")).toBeHidden();
  await expect(inspector.host).toHaveCount(1);
});

test("a recording doesn't start in another tab, but it can go on there", async ({
  inspector,
  context,
  extension,
}) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  await page.locator("#apply").click();
  const tab = await context.newPage();
  await tab.goto(page.url());
  const other = new Inspector(tab, context, extension);
  await other.open();
  await expect(other.pickView.getByRole("button", { name: "Report a bug" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await press(other, "Create a test scenario");
  await expect(other.pickView.getByLabel("Step 2", { exact: true })).toBeVisible();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  await press(other, "Continue recording");
  await expect(pickView.locator(".recording")).toBeHidden();
  await tab.locator("#card").click();
  await expect(other.pickView.locator(".recording")).toHaveText("Recording: 2 steps");
});

test("recording says that it is paused on another site", async ({ inspector, context }) => {
  const { page, pickView } = inspector;
  await startRecording(inspector);
  await page.locator("#apply").click();
  const badge = () =>
    context.serviceWorkers()[0]?.evaluate(async () => {
      const [tab] = await chrome.tabs.query({ active: true });
      return chrome.action.getBadgeText({ tabId: tab?.id ?? 0 });
    });
  await page.goto(page.url().replace("127.0.0.1", "localhost"));
  await expect.poll(badge).toBe("II");
  await inspector.open();
  await expect(pickView.locator(".recording")).toHaveText("Recording: 1 step");
  await expect.poll(badge).toBe("");
});
