// The documentation is on the website and in the extension, where it also works offline and always
// describes the installed version.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const font = join(root, "node_modules/@fontsource-variable/archivo");
const WEBSITE = "https://kostyrko.github.io/Element-Snich/";

export const FONT_FILES = [
  [join(font, "files/archivo-latin-wdth-normal.woff2"), "archivo.woff2"],
  [join(font, "LICENSE"), "archivo-LICENSE.txt"],
] as const;

/** The browser keeps the right space free for a picture if the page says how high it is. */
async function heightOf(picture: string) {
  const png = await readFile(join(root, `site/images/${picture}-light.png`));
  return String(Math.round((png.readUInt32BE(20) / png.readUInt32BE(16)) * 390));
}

/** A page of the website, with the heights of its pictures filled in. */
export async function readPage(name: string) {
  let page = await readFile(join(root, "site", name), "utf8");
  for (const [placeholder, picture = ""] of page.matchAll(/{{(\w+)-height}}/g)) {
    page = page.replace(placeholder, await heightOf(picture));
  }
  return page;
}

export async function addDocs(out: string) {
  await mkdir(out, { recursive: true });
  for (const name of ["style.css", "icon.png", "images"]) {
    await cp(join(root, "site", name), join(out, name), { recursive: true });
  }
  for (const [from, to] of FONT_FILES) await cp(from, join(out, to));
  // The rest of the website isn't in the extension.
  const page = (await readPage("docs.html"))
    .replaceAll('href="./', `href="${WEBSITE}`)
    .replaceAll('href="element-snitch-mcp.mjs"', `href="${WEBSITE}element-snitch-mcp.mjs"`);
  await writeFile(join(out, "docs.html"), page);
}
