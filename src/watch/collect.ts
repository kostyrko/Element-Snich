// Runs in the page's own world, next to the page's scripts, because only there can console messages
// and requests be seen. It keeps what it finds in the page, and only tells the inspector.

import { hideInText } from "./private.ts";

export interface Problem {
  /** The same problem again has the same id. */
  id: string;
  kind: "error" | "warning" | "request";
  text: string;
  /** Where it came from, or more about the request. */
  details: string;
  /** Of the first time, such as 15:20:31. */
  time: string;
  /** Of the last time, in milliseconds since 1970. */
  at: number;
  count: number;
}

/** A page can hear these events too. They only hold what the page itself did. */
export const PROBLEM = "element-snitch:problem";
/** Names the watchers that should be on. Each of them answers with what it has so far. */
export const WATCH = "element-snitch:watch";
export type WatcherName = "console" | "requests";

/** Of each kind, so that many warnings don't hide an error. */
export const MAX_PROBLEMS = 100;
const MAX_LENGTH = 500;

/** Returns undefined when this watcher already runs in the page. */
export function createCollector(name: WatcherName) {
  const page = globalThis as unknown as Record<symbol, boolean>;
  const key = Symbol.for(`element-snitch:${name}`);
  if (page[key]) return undefined;
  page[key] = true;

  const problems = new Map<string, Problem>();
  let isOn = true;
  let isSending = false;

  function send(problem: Problem) {
    // A listener of the page that fails would come back here as a new problem.
    if (isSending) return;
    isSending = true;
    // Text, because objects don't get from one world to the other.
    window.dispatchEvent(new CustomEvent(PROBLEM, { detail: JSON.stringify(problem) }));
    isSending = false;
  }

  window.addEventListener(WATCH, (event) => {
    isOn = String((event as CustomEvent).detail)
      .split(" ")
      .includes(name);
    if (!isOn) problems.clear();
    for (const problem of problems.values()) send(problem);
  });

  return function add(kind: Problem["kind"], message: string, details = "") {
    if (!isOn) return;
    const text = hideInText(withoutPrivateParts(message)).slice(0, MAX_LENGTH);
    const id = `${kind} ${text}`;
    const known = problems.get(id);
    const time = new Date().toLocaleTimeString("sv-SE");
    const problem = known ?? { id, kind, text, details, time, at: Date.now(), count: 0 };
    problem.count += 1;
    problem.at = Date.now();
    keepLast(problems, problem);
    send(problem);
  };
}

/** Adds a problem, and drops the oldest of its kind when there are too many. */
export function keepLast(problems: Map<string, Problem>, problem: Problem) {
  problems.set(problem.id, problem);
  const same = [...problems.values()].filter(({ kind }) => kind === problem.kind);
  if (same.length > MAX_PROBLEMS && same[0]) problems.delete(same[0].id);
}

/** The page must work the same when something goes wrong in here. */
export function quietly(work: () => void) {
  try {
    work();
  } catch {
    // Then this one problem isn't listed.
  }
}

/** Addresses in a message can hold passwords, tokens and whole files. */
export const withoutPrivateParts = (text: string) =>
  text
    .replace(/\bdata:[^\s"'<>()]+/gi, "data:…")
    // name:password@
    .replace(/\/\/[^\s/@"'<>()]+@/g, "//")
    // ?token=, &token=, ;jsessionid= and #access_token=
    .replace(/[?&;#][\w.%[\]-]+=[^\s"'<>()]*/g, "")
    // Whatever else follows "?" or "#" in an address.
    .replace(/(\/[^\s?#"'<>()]*)[?#][^\s"'<>()]*/g, "$1");

/** The path is enough for the page's own server. */
export function shortAddress(address: string | URL): string {
  const url = URL.parse(address, document.baseURI);
  if (!url) return "an invalid address";
  const { origin, pathname, protocol } = url;
  if (!/^https?:$/.test(protocol)) return `${protocol}…`;
  return withoutPrivateParts(origin === location.origin ? pathname : origin + pathname);
}

export const isSameOrigin = (address: string) =>
  URL.parse(address, document.baseURI)?.origin === location.origin;
