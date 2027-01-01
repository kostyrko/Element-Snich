// Finds the packages in the folder that the person chose, and reads them. It never writes.
import { readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { readFromZip } from "./unzip.ts";

const MAX_SESSION = 10_000_000;
const MAX_PICTURE = 10_000_000;
/** The folder can be the one for downloads, with many other zip files. */
const MAX_FILES = 200;
const VERSION = 1;

// A package can come from someone else, so its shape is checked. What isn't named here is kept.
const Entry = z.looseObject({ request: z.string().optional(), page: z.string().optional() });
const SessionFile = z.looseObject({
  savedAt: z.string(),
  session: z.string().optional(),
  findings: z.array(
    z.looseObject({
      number: z.number(),
      title: z.string().optional(),
      picture: z.string().optional(),
    }),
  ),
  problems: z.array(z.looseObject({ text: z.string() })),
  scenario: z
    .looseObject({
      name: z.string().optional(),
      startPage: z.string(),
      opening: z.array(Entry).optional(),
      steps: z.array(
        z.looseObject({
          kind: z.enum(["action", "expected"]),
          text: z.string(),
          followedBy: z.array(Entry).optional(),
        }),
      ),
    })
    .optional(),
  video: z.looseObject({ file: z.string(), seconds: z.number() }).optional(),
});
export type SessionData = z.infer<typeof SessionFile>;
export type FlowItem = z.infer<typeof Entry>;

const Header = z.looseObject({ format: z.literal("element-snitch-session"), version: z.number() });

export interface Package {
  file: string;
  /** Why it can't be read, for example because it is newer than this program. */
  problem?: string;
  data?: SessionData;
}

const INCOMPLETE =
  "This file isn't a complete Element Snitch package. It may still be downloading, or it was zipped again.";

/** Zip files directly in the folder, newest first. */
export async function findZips(folder: string): Promise<{ names: string[]; isCut: boolean }> {
  // Links are left out, because they can lead out of the folder.
  const names = (await readdir(folder, { withFileTypes: true }))
    .filter((item) => item.isFile() && item.name.toLowerCase().endsWith(".zip"))
    .map(({ name }) => name);
  const files = await Promise.all(
    names.map(async (name) => {
      // A file can be gone by now, for example when a download ends and gets its real name.
      const facts = await stat(join(folder, name)).catch(() => undefined);
      return facts ? [{ name, at: facts.mtimeMs }] : [];
    }),
  );
  const newest = files.flat().sort((a, b) => b.at - a.at);
  return {
    names: newest.slice(0, MAX_FILES).map(({ name }) => name),
    isCut: newest.length > MAX_FILES,
  };
}

/** Returns undefined for a zip file that has nothing to do with Element Snitch. */
export async function readPackage(folder: string, file: string): Promise<Package | undefined> {
  let json: unknown;
  try {
    const bytes = await readFromZip(join(folder, file), "session.json", MAX_SESSION);
    if (!bytes) return undefined;
    json = JSON.parse(bytes.toString("utf8"));
  } catch {
    return { file, problem: INCOMPLETE };
  }
  const header = Header.safeParse(json);
  if (!header.success) return undefined;
  if (header.data.version > VERSION) {
    return { file, problem: "Made by a newer Element Snitch. Update this MCP server to read it." };
  }
  const session = SessionFile.safeParse(json);
  if (!session.success) return { file, problem: INCOMPLETE };
  const { scenario } = session.data;
  // The reports leave out steps that the tester emptied, so their numbers would be different.
  if (scenario) scenario.steps = scenario.steps.filter(({ text }) => text.trim() !== "");
  return { file, data: session.data };
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Only names that Element Snitch itself writes, and only real pictures. */
export async function readPicture(
  folder: string,
  file: string,
  name: string,
): Promise<Buffer | undefined> {
  if (!/^pictures\/finding-\d+\.png$/.test(name)) return undefined;
  const picture = await readFromZip(join(folder, file), name, MAX_PICTURE).catch(() => undefined);
  return picture?.subarray(0, PNG.length).equals(PNG) ? picture : undefined;
}

export type TextFile =
  "scenario.feature" | "scenario.spec.ts" | "scenario.plan.md" | "findings.spec.ts";

export async function readText(
  folder: string,
  file: string,
  name: TextFile,
): Promise<string | undefined> {
  return (await readFromZip(join(folder, file), name, MAX_SESSION))?.toString("utf8");
}
