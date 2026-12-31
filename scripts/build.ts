// Each script is built on its own as an IIFE: Chrome injects inspector.js as a classic script,
// and injecting it a second time must not redeclare top-level names.
// "--test" builds into dist-test with an open shadow root, because Playwright can't look into a
// closed one.
import { copyFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";

const root = resolve(import.meta.dirname, "..");
const isTest = process.argv.includes("--test");
const outDir = resolve(root, isTest ? "dist-test" : "dist");
const scripts = { background: "src/background.ts", inspector: "src/page/main.ts" };

for (const [index, [name, entry]] of Object.entries(scripts).entries()) {
  await build({
    root,
    configFile: false,
    logLevel: "warn",
    publicDir: index === 0 ? "public" : false,
    define: { SHADOW_MODE: JSON.stringify(isTest ? "open" : "closed") },
    build: {
      target: "chrome128",
      outDir,
      emptyOutDir: index === 0,
      minify: false,
      lib: { entry: resolve(root, entry), formats: ["iife"], name, fileName: () => `${name}.js` },
    },
  });
}

const axe = resolve(root, "node_modules/axe-core");
await copyFile(`${axe}/axe.min.js`, `${outDir}/axe.js`);
await copyFile(`${axe}/LICENSE`, `${outDir}/axe-LICENSE.txt`);
