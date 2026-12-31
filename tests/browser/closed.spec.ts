// The build that people install has a closed shadow root. Here it is only used from the outside.
import { resolve } from "node:path";
import { expect, test } from "./fixtures.ts";

test.use({ extension: resolve(import.meta.dirname, "../../dist") });

test("the installed build works with mouse and keyboard, and hides its panel from the page", async ({
  inspector,
}) => {
  const { page, host } = inspector;
  const copied = () => page.evaluate(() => navigator.clipboard.readText());
  await inspector.open();
  await inspector.pick("#buy");
  expect(await host.evaluate((element) => element.shadowRoot)).toBeNull();

  // Copy report is in the bottom right corner of the panel.
  await page.mouse.click(1200, 754);
  await expect.poll(copied).toContain("- Size: 160 × 40 CSS px");

  // Expected result, then to the end of the panel and back to Copy report.
  await page.mouse.click(1000, 170);
  await page.keyboard.type("Typed");
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.mouse.click(1200, 754);
  await expect.poll(copied).toContain("Typed");
  await page.evaluate(() => navigator.clipboard.writeText(""));
  await page.keyboard.press("Enter");
  await expect.poll(copied).toContain("Typed");

  await page.keyboard.press("Escape");
  await expect(host).toHaveCount(0);
});
