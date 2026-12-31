// Draws public/icons. Run it again after changing the picture: node scripts/icons.ts
import { resolve } from "node:path";
import { chromium } from "@playwright/test";

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="100%" height="100%">
  <rect width="32" height="32" rx="7" fill="#0f172a"/>
  <path d="M6 11V6h5M21 6h5v5M26 21v5h-5M11 26H6v-5" fill="none" stroke="#7dd3fc" stroke-width="3"/>
  <circle cx="16" cy="16" r="4.5" fill="#fbbf24"/>
</svg>`;

const browser = await chromium.launch();
for (const size of [16, 32, 48, 128]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body { margin: 0 } svg { display: block }</style>${ICON}`);
  await page.screenshot({
    path: resolve(import.meta.dirname, `../public/icons/${size}.png`),
    omitBackground: true,
  });
}
await browser.close();
