// Problems that come up while a scenario or a video is recorded. They are kept for the package, and
// only from the tab that is recorded.
import type { KeptProblem } from "../page/session.ts";
import type { Video } from "./state.ts";

const MAX_KEPT = 200;
let last: Promise<unknown> = Promise.resolve();

/** One after another, because Chrome keeps one list for all of them. */
export function keepProblems(tabId: number, problems: KeptProblem[]) {
  last = last.then(() => keep(tabId, problems)).catch(() => {});
}

async function keep(tabId: number, next: KeptProblem[]) {
  const { video, problems = [] } = await chrome.storage.local.get<{
    video?: Video;
    problems?: KeptProblem[];
  }>(["video", "problems"]);
  const { recordingTab, recordingSince } = await chrome.storage.session.get<{
    recordingTab?: number;
    recordingSince?: number;
  }>(["recordingTab", "recordingSince"]);

  const isInVideo = ({ at }: KeptProblem) => {
    if (!video?.startedAt || video.tabId !== tabId || at < video.startedAt) return false;
    return video.state === "recording" || at <= video.startedAt + video.ms;
  };
  const isInScenario = ({ at }: KeptProblem) =>
    recordingTab === tabId && recordingSince !== undefined && at >= recordingSince;

  const wanted = next.filter((problem) => isInVideo(problem) || isInScenario(problem));
  if (wanted.length === 0) return;
  const all = new Map(problems.map((problem) => [problem.id, problem]));
  for (const problem of wanted) all.set(problem.id, problem);
  await chrome.storage.local.set({ problems: [...all.values()].slice(-MAX_KEPT) });
}
