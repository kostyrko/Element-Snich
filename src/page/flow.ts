// How the page talked to its server while a scenario was recorded, and what then changed on it.
import type { FlowRequest } from "../watch/flow-events.ts";
import type { Body } from "../watch/private.ts";
import type { Action, Scenario, Step } from "./scenario.ts";

export type { Body, FlowRequest };

/** Something that the page showed, or an address that it opened. */
export interface FlowChange {
  kind: "change";
  id: string;
  at: number;
  /** Such as `The "Thank you" heading is shown`. */
  text: string;
  /** For the expected result that the tester can make of it. */
  actions?: Action[];
  /** Set when the page has another address now. */
  path?: string;
}

/** `step` is set when the tester moved it to another step. */
export type FlowEntry = (FlowRequest | FlowChange) & { step?: number };

/** In place of a step, for what happened before the first one. */
export const OPENING = 0;
/** After this long, something else may have caused a request. */
export const SOON_MS = 3000;
export const MAX_ENTRIES = 200;
export const ONLY_LAST = `Only the last ${MAX_ENTRIES} entries are kept.`;
/** Chrome gives an extension 10 MB for everything. */
const MAX_BODIES = 2_000_000;

const actionTimes = (steps: Step[]) =>
  steps.flatMap(({ kind, at }) => (kind === "action" && at !== undefined ? [at] : []));

/** The step that an entry belongs to. Unless the tester moved it, that is the last one before it. */
export function stepOf({ at, step }: FlowEntry, steps: Step[]): number {
  const times = actionTimes(steps);
  if (step !== undefined && (step === OPENING || times.includes(step))) return step;
  return Math.max(OPENING, ...times.filter((time) => time <= at));
}

export const entriesOf = (step: number, steps: Step[], flow: FlowEntry[]) =>
  flow.filter((entry) => stepOf(entry, steps) === step).sort((a, b) => a.at - b.at);

/** Moves an entry to the step before or after, in the order of the list. */
export function moveEntry(entry: FlowEntry, by: 1 | -1, steps: Step[]): FlowEntry {
  const places = [OPENING, ...actionTimes(steps)];
  const next = places[places.indexOf(stepOf(entry, steps)) + by];
  return next === undefined ? entry : { ...entry, step: next };
}

/** Adds an entry, or what became known about it later. */
export function addEntry(flow: FlowEntry[], entry: FlowEntry): FlowEntry[] {
  const known = flow.some(({ id }) => id === entry.id);
  const next = known ? flow.map((old) => (old.id === entry.id ? entry : old)) : [...flow, entry];
  let left = MAX_BODIES;
  return next.slice(-MAX_ENTRIES).map((item) => {
    if (item.kind === "change") return item;
    left -= (item.sent?.text.length ?? 0) + (item.received?.text.length ?? 0);
    if (left > 0) return item;
    const dropped = { text: "Not kept: too much data", isJson: false, isWhole: false };
    return {
      ...item,
      ...(item.sent ? { sent: dropped } : {}),
      ...(item.received ? { received: dropped } : {}),
    };
  });
}

export const isFailed = (entry: FlowEntry) =>
  entry.kind === "request" && (entry.problem !== undefined || (entry.status ?? 0) >= 400);

/** The name of a GraphQL request. They all have the same address. */
export function operationOf({ sent }: FlowRequest): string | undefined {
  if (!sent?.isJson || !sent.isWhole) return undefined;
  const { operationName, query } = Object(JSON.parse(sent.text));
  return typeof operationName === "string" && typeof query === "string" ? operationName : undefined;
}

export function nameOfRequest(request: FlowRequest): string {
  const operation = operationOf(request);
  return `${request.method} ${request.address}${operation ? ` (${operation})` : ""}`;
}

export function describeEntry(entry: FlowEntry): string {
  if (entry.kind === "change") return entry.text;
  const { status, problem, ms } = entry;
  const result = problem ?? (status ? `status ${status}` : "no answer before the page changed");
  const redirected = entry.isRedirected ? ", after a redirect" : "";
  return `${nameOfRequest(entry)}: ${result}${redirected}${ms === undefined ? "" : `, ${ms} ms`}`;
}

/** Milliseconds between a step and what followed it. */
export function delayAfter({ at }: FlowEntry, step: number, steps: Step[]): number {
  if (step === OPENING) return 0;
  const until = steps.find((item) => item.at === step)?.until ?? step;
  return Math.max(0, at - Math.min(until, at));
}

/** Says when an entry came so late that the step may have nothing to do with it. */
export function delayOf(entry: FlowEntry, steps: Step[]): string {
  const step = stepOf(entry, steps);
  const delay = delayAfter(entry, step, steps);
  if (entry.step !== undefined || delay < SOON_MS) return "";
  return `${(delay / 1000).toFixed(1)} s after the step, so it may have another cause`;
}

export const partsOf = (entry: FlowEntry): [string, Body][] =>
  entry.kind === "change"
    ? []
    : (
        [
          ["Parameters", entry.parameters],
          ["Sent", entry.sent],
          ["Received", entry.received],
        ] as const
      ).flatMap(([title, body]) => (body ? [[title, body] as [string, Body]] : []));

export const textOfBody = ({ text, isWhole, isJson }: Body) =>
  isJson && !isWhole ? `${text}… (cut)` : text;

/** For a step in a ticket, such as `POST /orders: status 500`. */
export function shortFlow(step: number, { steps }: Scenario, flow: FlowEntry[]): string {
  const requests = entriesOf(step, steps, flow).flatMap((entry) =>
    entry.kind === "request" ? [entry] : [],
  );
  // What failed is what the ticket is about.
  const shown = [...requests.filter(isFailed), ...requests.filter((entry) => !isFailed(entry))]
    .slice(0, 3)
    .map((request) => describeEntry({ ...request, ms: undefined } as unknown as FlowEntry));
  const more = requests.length - shown.length;
  return [...shown, ...(more > 0 ? [`${more} more`] : [])].join(", ");
}

/** Every address has its own number or code in it, such as /orders/123. */
export const isChangingPart = (part: string) =>
  /^\d+$/.test(part) || /^[\da-f]{8}-[\da-f-]{27}$/i.test(part) || part.includes("‹");
