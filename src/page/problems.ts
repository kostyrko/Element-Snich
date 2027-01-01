// Console errors and failed requests. The watchers in src/watch find them in the page's own world.
import { keepLast, PROBLEM, type Problem, WATCH, type WatcherName } from "../watch/collect.ts";
import { locate } from "./locator.ts";
import { describeProblem, KINDS, titleOfProblem } from "./problem-text.ts";
import type { Recorded, Report } from "./report.ts";
import { takeSnapshot } from "./snapshot.ts";

export type { Problem };
/** What the tester allowed for this session. */
export type Watch = Record<WatcherName | "video" | "pictures", boolean>;
export const NOTHING: Watch = { console: false, requests: false, video: false, pictures: false };
const WATCHERS: WatcherName[] = ["console", "requests"];

export const watchedNames = (watch: Watch) => WATCHERS.filter((name) => watch[name]);

/** A finding about the whole page. */
export function reportProblem(problem: Problem, address?: string, recorded?: Recorded): Report {
  const page = document.documentElement;
  return {
    snapshot: takeSnapshot(page),
    locator: locate(page),
    expected: {},
    note: "",
    checks: [{ title: "Problem on the page", lines: [describeProblem(problem)] }],
    problem: titleOfProblem(problem),
    ...(address === undefined ? {} : { address }),
    ...recorded,
  };
}

/** Listens to the watchers in this page, and starts or stops them. */
export function createProblemList(
  onChange: (problems: Problem[]) => void,
  onProblem: (problem: Problem) => void,
) {
  let problems = new Map<string, Problem>();
  let current = NOTHING;

  function add(event: Event) {
    const problem = readProblem((event as CustomEvent).detail);
    if (!problem || watchedNames(current).length === 0) return;
    keepLast(problems, problem);
    onChange([...problems.values()]);
    onProblem(problem);
  }
  window.addEventListener(PROBLEM, add);

  return {
    all: () => [...problems.values()],
    close: () => window.removeEventListener(PROBLEM, add),

    /** Returns false when Chrome didn't allow it. */
    async watch(next: Watch): Promise<boolean> {
      const names = watchedNames(next);
      if (names.join() === watchedNames(current).join()) return true;
      current = next;
      problems = new Map();
      onChange([]);
      const isDone = await chrome.runtime.sendMessage({ type: "watch", names });
      window.dispatchEvent(new CustomEvent(WATCH, { detail: names.join(" ") }));
      return isDone !== false;
    },
  };
}

/** The page could send events like ours, so nothing in them is taken for granted. */
function readProblem(detail: unknown): Problem | undefined {
  try {
    const { id, kind, text, details, time, at, count } = JSON.parse(String(detail));
    if (!Object.hasOwn(KINDS, kind) || !Number.isInteger(count) || count < 1) return undefined;
    return {
      kind,
      count,
      id: String(id),
      text: String(text).slice(0, 500),
      details: String(details).slice(0, 500),
      time: String(time).slice(0, 8),
      at: Number.isFinite(at) ? at : Date.now(),
    };
  } catch {
    return undefined;
  }
}
