// Each script is built on its own as an IIFE: Chrome injects inspector.js as a classic script,
// and injecting it a second time must not redeclare top-level names.
// "--test" builds into dist-test with an open shadow root, because Playwright can't look into a
// closed one.
import { copyFile, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build } from "vite";
import { addDocs } from "./docs.ts";

const root = resolve(import.meta.dirname, "..");
const isTest = process.argv.includes("--test");
const outDir = resolve(root, isTest ? "dist-test" : "dist");
const scripts = {
  background: "src/background.ts",
  inspector: "src/page/main.ts",
  resume: "src/resume.ts",
  // The extension's own pages.
  recorder: "src/video/recorder.ts",
  package: "src/package/page.ts",
  // Run in the page's own world.
  "watch-console": "src/watch/console.ts",
  "watch-requests": "src/watch/requests.ts",
  "watch-flow": "src/watch/flow.ts",
  "watch-contents": "src/watch/contents.ts",
};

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
      lib: {
        entry: resolve(root, entry),
        formats: ["iife"],
        name: "script",
        fileName: () => `${name}.js`,
      },
    },
  });
}

const axe = resolve(root, "node_modules/axe-core");
await copyFile(`${axe}/axe.min.js`, `${outDir}/axe.js`);
await copyFile(`${axe}/LICENSE`, `${outDir}/axe-LICENSE.txt`);
await addDocs(`${outDir}/docs`);

// The MCP server isn't part of the extension. It is one file, so that it only needs Node.
const { version } = JSON.parse(await readFile(resolve(root, "package.json"), "utf8"));
await build({
  root,
  configFile: false,
  logLevel: "warn",
  publicDir: false,
  define: { VERSION: JSON.stringify(version) },
  ssr: { noExternal: true },
  build: {
    target: "node20",
    outDir: resolve(root, "dist-mcp"),
    minify: false,
    ssr: resolve(root, "src/mcp/main.ts"),
    rollupOptions: { output: { entryFileNames: "element-snitch-mcp.mjs", codeSplitting: false } },
  },
});
await copyFile(resolve(root, "src/mcp/LICENSES.txt"), resolve(root, "dist-mcp/LICENSES.txt"));
