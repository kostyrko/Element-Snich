import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import {
  type Contents,
  choose,
  countParts,
  type Part,
  writeFiles,
} from "../../src/package/contents.ts";
import { momentsOf } from "../../src/package/timeline.ts";
import { zip } from "../../src/package/zip.ts";
import type { FlowEntry } from "../../src/page/flow.ts";
import { NO_SCENARIO } from "../../src/page/scenario.ts";
import type { KeptProblem } from "../../src/page/session.ts";
import { formatBytes, formatTime } from "../../src/video/state.ts";

const EVIL = `</script><img src=x onerror="alert(1)">'&`;
const body = (text: string) => ({ text, isJson: false, isWhole: true });
const flow: FlowEntry[] = [
  {
    kind: "request",
    id: "1",
    at: 2000,
    method: "POST",
    address: `/pay${EVIL}`,
    status: 500,
    sent: body(`SENT${EVIL}`),
  } as FlowEntry,
];
const problem: KeptProblem = {
  ...{ id: "1", kind: "error", text: EVIL, details: EVIL, time: "10:00:00" },
  ...{ at: 3000, count: 2, path: EVIL },
};
const contents: Contents = {
  name: EVIL,
  findings: [],
  problems: [problem, { ...problem, id: "2", at: 99_000 }],
  scenario: {
    ...NO_SCENARIO,
    startPath: EVIL,
    steps: [
      { kind: "action", text: EVIL, at: 1500 },
      { kind: "expected", text: `Expected ${EVIL}` },
    ],
  },
  flow,
  video: {
    ...{ state: "ready", startedAt: 1000, ms: 5000, bytes: 3, type: "video/mp4;codecs=avc3" },
    file: new Blob(["abc"], { type: "video/mp4" }),
  },
};
const all = new Set<Part>([
  "findings",
  "pictures",
  "scenario",
  "requests",
  "contents",
  "problems",
  "video",
]);
const without = (...parts: Part[]) => new Set([...all].filter((part) => !parts.includes(part)));

async function fileOf(chosen: Set<Part>, name: string) {
  const files = await writeFiles(choose(contents, chosen), new Date(0));
  return files.find((file) => file.name === name)?.content;
}

test("nothing from the page can become code in the report", async () => {
  const html = String(await fileOf(all, "report.html"));
  expect(html).not.toContain("<img");
  expect(html.match(/<script>/g)).toHaveLength(1);
  expect(html.match(/<\/script>/g)).toHaveLength(1);
  expect(html).toContain("&#60;/script&#62;");
  expect(html).toContain("default-src 'none'");
});

test("what isn't ticked is in none of the files", async () => {
  const textOf = async (chosen: Set<Part>) =>
    (await writeFiles(choose(contents, chosen)))
      .map(({ name, content }) => `${name} ${content}`)
      .join("\n");
  expect(await textOf(all)).toContain("SENT");
  expect(await textOf(without("contents"))).not.toContain("SENT");
  expect(await textOf(without("contents"))).toContain("status 500");
  // Contents belong to requests, and those to the scenario.
  expect(await textOf(without("requests"))).not.toMatch(/SENT|status 500/);
  expect(await textOf(without("scenario"))).not.toMatch(/SENT|status 500|scenario\./);
  expect(await textOf(without("video"))).not.toContain("video.mp4");
  expect(await textOf(without("problems"))).not.toContain("10:00:00");
  expect(countParts(contents)).toMatchObject({
    findings: 0,
    scenario: 2,
    requests: 1,
    contents: 1,
  });
});

test("moments are counted from the start of the video", () => {
  expect(momentsOf(contents).map(({ kind, ms }) => [kind, ms])).toEqual([
    ["step", 500],
    ["problem", 2000],
  ]);
  expect([formatTime(65_900), formatTime(-1), formatBytes(999), formatBytes(45_200_000)]).toEqual([
    "1:05",
    "0:00",
    "999 bytes",
    "45.2 MB",
  ]);
});

test("other programs can open the zip file", async ({ browserName: _ }, testInfo) => {
  const path = testInfo.outputPath("test.zip");
  const files = [
    { name: "a.txt", content: "Żółw 🐢" },
    { name: "folder/b.bin", content: new Blob([new Uint8Array([0, 255, 128])]) },
    { name: "empty.txt", content: "" },
  ];
  const packed = await zip(files, new Date(2027, 0, 2, 13, 14, 16));
  writeFileSync(path, new Uint8Array(await packed.arrayBuffer()));
  expect(execFileSync("unzip", ["-t", path]).toString()).toContain("No errors detected");
  expect(execFileSync("unzip", ["-p", path, "a.txt"]).toString()).toBe("Żółw 🐢");
  expect([...execFileSync("unzip", ["-p", path, "folder/b.bin"])]).toEqual([0, 255, 128]);
  expect(execFileSync("unzip", ["-l", path]).toString()).toContain("13:14");
});
