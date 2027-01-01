// Builds the website into _site. It contains the extension from dist, once as a download and once
// for the example on the page.
import { execFile } from "node:child_process";
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { FONT_FILES, readPage } from "./docs.ts";

const root = resolve(import.meta.dirname, "..");
const out = join(root, "_site");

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
  ...FONT_FILES,
] as const) {
  await cp(from, join(out, to));
}

for (const name of ["index.html", "docs.html"]) {
  await writeFile(join(out, name), await readPage(name));
}

// Zipped inside a folder, because Chrome runs the extension from the unzipped folder.
const folder = join(out, "element-snitch");
await mkdir(folder);
await cp(join(root, "dist"), folder, { recursive: true });
await promisify(execFile)("zip", ["-qrX", "element-snitch.zip", "element-snitch"], { cwd: out });
await rm(folder, { recursive: true });
