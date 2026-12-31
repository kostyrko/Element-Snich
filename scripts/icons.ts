// Draws the icons. Run it again after changing src/page/logo.ts: node scripts/icons.ts
import { resolve } from "node:path";
import { chromium } from "@playwright/test";
import { LOGO, SMALL_LOGO } from "../src/page/logo.ts";

const draw = (shapes: typeof LOGO, edge = "") =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
    ${shapes.map(([shape, colour]) => `<path d="${shape}" fill="${colour}"/>`).join("")}${edge}
  </svg>`;
// Keeps the dark tile visible on a dark toolbar.
const edge = (width: number) =>
  `<rect x="${width / 2}" y="${width / 2}" width="${32 - width}" height="${32 - width}"
    rx="${7 - width / 2}" fill="none" stroke="#9aa0a6" stroke-width="${width}"/>`;

const icons = [
  { file: "public/icons/16.png", size: 16, svg: draw(SMALL_LOGO, edge(2)) },
  { file: "public/icons/32.png", size: 32, svg: draw(LOGO, edge(1.5)) },
  { file: "public/icons/48.png", size: 48, svg: draw(LOGO, edge(1.5)) },
  // The Chrome Web Store asks for 96 px of artwork inside 128 px, and a glow instead of an edge.
  { file: "public/icons/128.png", size: 128, svg: draw(LOGO), margin: 16 },
  { file: "site/icon.png", size: 128, svg: draw(LOGO, edge(1.5)) },
];

const browser = await chromium.launch();
for (const { file, size, svg, margin = 0 } of icons) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  const glow = margin ? "drop-shadow(0 0 2px rgb(255 255 255 / 65%))" : "none";
  await page.setContent(`<style>body { margin: ${margin}px }
    svg { display: block; width: ${size - 2 * margin}px; filter: ${glow} }</style>${svg}`);
  await page.screenshot({ path: resolve(import.meta.dirname, "..", file), omitBackground: true });
}
await browser.close();
