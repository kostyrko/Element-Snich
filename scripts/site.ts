// Builds the website into _site. It contains the extension from dist, once as a download and once
// for the example on the page.
import { execFile } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "_site");
const font = join(root, "node_modules/@fontsource-variable/archivo");

await rm(out, { recursive: true, force: true });
await cp(join(root, "site"), out, { recursive: true });
for (const [from, to] of [
  [join(root, "dist/inspector.js"), "inspector.js"],
  [join(root, "dist/axe.js"), "axe.js"],
  [join(root, "dist/watch-console.js"), "watch-console.js"],
  [join(root, "dist/watch-requests.js"), "watch-requests.js"],
  [join(root, "dist/axe-LICENSE.txt"), "axe-LICENSE.txt"],
  [join(root, "dist-mcp/element-snitch-mcp.mjs"), "element-snitch-mcp.mjs"],
  [join(root, "dist-mcp/LICENSES.txt"), "element-snitch-mcp-LICENSES.txt"],
  [join(font, "files/archivo-latin-wdth-normal.woff2"), "archivo.woff2"],
  [join(font, "LICENSE"), "archivo-LICENSE.txt"],
] as const) {
  await cp(from, join(out, to));
}

/** The browser keeps the right space free for a picture if the page says how high it is. */
async function heightOf(picture: string) {
  const png = await readFile(join(root, `site/images/${picture}-light.png`));
  return String(Math.round((png.readUInt32BE(20) / png.readUInt32BE(16)) * 390));
}
for (const name of ["index.html", "docs.html"]) {
  let page = await readFile(join(out, name), "utf8");
  for (const [placeholder, picture = ""] of page.matchAll(/{{(\w+)-height}}/g)) {
    page = page.replace(placeholder, await heightOf(picture));
  }
  await writeFile(join(out, name), page);
}

// Zipped inside a folder, because Chrome runs the extension from the unzipped folder.
const folder = join(out, "element-snitch");
await mkdir(folder);
await cp(join(root, "dist"), folder, { recursive: true });
await promisify(execFile)("zip", ["-qrX", "element-snitch.zip", "element-snitch"], { cwd: out });
await rm(folder, { recursive: true });
