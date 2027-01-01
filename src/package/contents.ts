// What goes in a package. Nothing here touches the page or Chrome, so it can be tested on its own.
import { type FlowEntry, partsOf } from "../page/flow.ts";
import type { Report } from "../page/report.ts";
import { FORMATS } from "../page/report-formats.ts";
import type { Scenario } from "../page/scenario.ts";
import { SCENARIO_FORMATS } from "../page/scenario-formats.ts";
import type { KeptProblem } from "../page/session.ts";
import { extensionOf, type Video } from "../video/state.ts";
import { writeReportPage } from "./report-page.ts";
import { writeSessionFile } from "./session-file.ts";
import type { PackedFile } from "./zip.ts";

export interface PackedFinding {
  id: string;
  report: Report;
  picture?: Blob | undefined;
}

export interface Contents {
  name: string;
  findings: PackedFinding[];
  problems: KeptProblem[];
  scenario?: Scenario | undefined;
  flow: FlowEntry[];
  video?: (Video & { file: Blob }) | undefined;
}

export const PARTS = {
  findings: "Findings",
  pictures: "Pictures of findings",
  scenario: "Test scenario",
  requests: "Requests under each step",
  contents: "What the requests sent and received",
  problems: "Problems that came up while recording",
  video: "Video of the tab",
};
export type Part = keyof typeof PARTS;

/** How many of each there are. Zero means that there is nothing to choose. */
export function countParts(all: Contents): Record<Part, number> {
  const requests = all.flow.filter(({ kind }) => kind === "request");
  return {
    findings: all.findings.length,
    pictures: all.findings.filter(({ picture }) => picture).length,
    scenario: all.scenario?.steps.length ?? 0,
    requests: requests.length,
    contents: requests.filter((entry) => partsOf(entry).length > 0).length,
    problems: all.problems.length,
    video: all.video ? 1 : 0,
  };
}

/** Parts that only make sense with another one. */
export const NEEDS: Partial<Record<Part, Part>> = {
  pictures: "findings",
  requests: "scenario",
  contents: "requests",
};

export const isChosen = (part: Part, chosen: Set<Part>): boolean => {
  const needed = NEEDS[part];
  return chosen.has(part) && (needed === undefined || isChosen(needed, chosen));
};

/** Only what the tester ticked. Everything else is gone from here on. */
export function choose(all: Contents, chosen: Set<Part>): Contents {
  const has = (part: Part) => isChosen(part, chosen);
  return {
    name: all.name,
    findings: has("findings")
      ? all.findings.map(({ id, report, picture }) => ({
          id,
          report,
          ...(has("pictures") ? { picture } : {}),
        }))
      : [],
    problems: has("problems") ? all.problems : [],
    scenario: has("scenario") && all.scenario?.steps.length ? all.scenario : undefined,
    flow: has("requests") ? all.flow.map(has("contents") ? (entry) => entry : withoutContents) : [],
    video: has("video") ? all.video : undefined,
  };
}

function withoutContents(entry: FlowEntry): FlowEntry {
  if (entry.kind === "change") return entry;
  const { parameters: _, sent: __, received: ___, ...rest } = entry;
  return rest;
}

export const pictureName = (index: number) => `pictures/finding-${index + 1}.png`;
export const videoName = ({ type }: Video) => `video.${extensionOf(type)}`;

export async function writeFiles(contents: Contents, now = new Date()): Promise<PackedFile[]> {
  const { name, findings, scenario, flow, video } = contents;
  const reports = findings.map(({ report }) => report);
  const files: PackedFile[] = [
    { name: "report.html", content: await writeReportPage(contents, now) },
    { name: "session.json", content: writeSessionFile(contents, now) },
  ];
  if (reports.length > 0) {
    files.push(
      { name: "ticket.md", content: FORMATS["Bug ticket"](reports, name) },
      { name: "findings.feature", content: FORMATS.Gherkin(reports, name) },
      { name: "findings.spec.ts", content: FORMATS["Playwright test"](reports, name) },
    );
  }
  if (scenario) {
    for (const { write, extension } of Object.values(SCENARIO_FORMATS)) {
      if (extension === SCENARIO_FORMATS.Requests.extension && flow.length === 0) continue;
      files.push({ name: `scenario.${extension}`, content: write(scenario, flow, false) });
    }
  }
  findings.forEach(({ picture }, index) => {
    if (picture) files.push({ name: pictureName(index), content: picture });
  });
  if (video) files.push({ name: videoName(video), content: video.file });
  return files;
}
