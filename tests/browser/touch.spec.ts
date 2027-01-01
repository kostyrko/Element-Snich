import { expect, test } from "./fixtures.ts";

test("the tap that picks an element doesn't press the panel or reach the page", async ({
  inspector,
  context,
}) => {
  const { page, panel } = inspector;
  const cdp = await context.newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true });
  await page.evaluate(() => {
    const seen: string[] = [];
    Object.assign(window, { seen });
    for (const type of ["touchstart", "touchend", "pointerdown", "click"]) {
      document.addEventListener(type, () => seen.push(type));
    }
  });
  const tap = async (x: number, y: number) => {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  };
  await inspector.open();
  // The Close button appears here.
  await tap(1229, 313);
  await expect(panel).toBeVisible();
  await page.waitForTimeout(400);
  await expect(panel).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([]);

  await tap(1229, 313);
  await expect(inspector.host).toHaveCount(0);
});
