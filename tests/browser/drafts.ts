import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";

/** Runs tests that Element Snitch wrote with the real Playwright, and gives back what it says. */
export async function runDrafts(folder: string, drafts: Record<string, string>, page: string) {
  await mkdir(folder);
  for (const [name, text] of Object.entries(drafts)) await writeFile(`${folder}/${name}`, text);
  const use = { baseURL: new URL(page).origin };
  // With a "testDir", Playwright also looks in folders that git ignores. Without its own
  // "outputDir", it would empty the one of these tests.
  const config = { use, testDir: ".", outputDir: "results", expect: { timeout: 2000 } };
  await writeFile(`${folder}/playwright.config.ts`, `export default ${JSON.stringify(config)};`);
  const cli = resolve("node_modules/@playwright/test/cli.js");
  const run = promisify(execFile)(
    process.execPath,
    [cli, "test", "-c", folder, "--reporter=line"],
    { env: { ...process.env, FORCE_COLOR: "0" } },
  );
  const { stdout } = await run.catch((error) => error);
  return String(stdout);
}
