// What happened while the video was recorded, and when in the video.
import { titleOfProblem } from "../page/problem-text.ts";
import { titleOf } from "../page/report.ts";
import type { Contents } from "./contents.ts";

export interface Moment {
  kind: "step" | "problem" | "finding";
  text: string;
  /** From the start of the video. */
  ms: number;
}

export function momentsOf({ video, scenario, problems, findings }: Contents): Moment[] {
  if (!video) return [];
  const moment = (kind: Moment["kind"], text: string, at: number): Moment => ({
    kind,
    text,
    ms: at - video.startedAt,
  });
  return [
    ...(scenario?.steps ?? []).flatMap(({ kind, text, at }) =>
      kind === "action" && at !== undefined ? [moment("step", text, at)] : [],
    ),
    ...problems.map((problem) => moment("problem", titleOfProblem(problem), problem.at)),
    // The id of a finding starts with the time when it was saved.
    ...findings.map(({ id, report }) =>
      moment("finding", titleOf(report), Date.parse(id.slice(0, 24))),
    ),
  ]
    .filter(({ ms }) => ms >= 0 && ms <= video.ms)
    .sort((a, b) => a.ms - b.ms);
}
