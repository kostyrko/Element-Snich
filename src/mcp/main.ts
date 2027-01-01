// Starts the MCP server. An AI assistant runs this program and talks to it through stdin and
// stdout, so nothing else may be written to stdout.
import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server.ts";

/** Filled in by scripts/build.ts. */
declare const VERSION: string;

const [given] = process.argv.slice(2);
// A settings file isn't read by a shell, so "~" has to be replaced here.
const folder = given && resolve(given.replace(/^~(?=$|[/\\])/, homedir()));
const isFolder = folder && (await stat(folder).catch(() => undefined))?.isDirectory();

if (folder && isFolder) {
  serveStdio(() => createServer(folder, VERSION));
} else {
  console.error(
    folder
      ? `There is no folder ${folder}`
      : "Say which folder has the packages: node element-snitch-mcp.mjs <folder>",
  );
  process.exitCode = 1;
}
