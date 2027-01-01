// The steps of a test scenario, and how they are written down.

import {
  delayOf,
  describeEntry,
  entriesOf,
  type FlowEntry,
  MAX_ENTRIES,
  ONLY_LAST,
  OPENING,
  partsOf,
  shortFlow,
  textOfBody,
} from "./flow.ts";

/** How a test can find an element. `value` is the role, label, text, test ID or CSS selector. */
export interface Target {
  by: "role" | "label" | "placeholder" | "text" | "testId" | "css";
  value: string;
  name?: string;
  isExact?: boolean;
  /** Which one, when several have the same name. */
  index?: number;
}

/** What a test has to do for a step. */
export interface Action {
  type:
    | "click"
    | "fill"
    | "choose"
    | "check"
    | "uncheck"
    | "upload"
    | "press"
    | "open"
    | "reload"
    | "back"
    | "see";
  target?: Target;
  /** Never what was typed. For "fill" it is the name of the placeholder, for "see" the check. */
  value?: string;
  /** For "see": what it should be, such as a text or a number. */
  expected?: string | number;
  /** The text as people see it isn't the one in the page's code. */
  isAsSeen?: boolean;
  /** The labels that were chosen in a list. */
  labels?: string[];
}

export interface Step {
  kind: "action" | "expected";
  /** A sentence such as `Click the "Pay" button`. The tester can change it. */
  text: string;
  /** Where something was typed or chosen. Doing it again there replaces the step. */
  field?: string;
  /** When it happened, in milliseconds since 1970. It also tells the steps apart. */
  at?: number;
  /** The last letter, when typing took a while. */
  until?: number;
  /** Joined steps have more than one. A step that the tester wrote has none. */
  actions?: Action[];
}

export interface Scenario {
  name: string;
  /** Without parameters. */
  startPath: string;
  steps: Step[];
  isRecording: boolean;
  /** When the last step was added. */
  changedAt: number;
  /** Different each time a recording starts or goes on, to notice when another tab does it. */
  startedBy?: string;
  /** Whether requests are recorded too, and if so, with what they send and receive. */
  requests?: "list" | "contents";
  /** Whether a video is recorded with it. */
  hasVideo?: boolean;
}

/** What a bug report needs of a scenario. */
export type Recording = Pick<Scenario, "startPath" | "steps">;

export const NO_SCENARIO: Scenario = {
  name: "",
  startPath: "/",
  steps: [],
  isRecording: false,
  changedAt: 0,
};

/** Typing twice in one field is one step. */
export function addStep(steps: Step[], step: Step): Step[] {
  const last = steps.at(-1);
  const isSameField = step.field !== undefined && last?.field === step.field;
  // Requests can start with the first letter, so the step keeps its time.
  if (isSameField) {
    const times = last.at !== undefined && step.at !== undefined && { at: last.at, until: step.at };
    return [...steps.slice(0, -1), { ...step, ...times }];
  }
  return [...steps, step];
}

export const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
export const lowerFirst = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

/** A step that was changed by hand is never replaced by what comes next. */
export const withoutField = ({ field: _, ...step }: Step): Step => step;

export function mergeWithPrevious(steps: Step[], index: number): Step[] {
  const previous = steps[index - 1];
  const step = steps[index];
  if (!previous || !step || previous.kind !== step.kind) return steps;
  const merged = {
    ...withoutField(previous),
    text: `${previous.text} and ${lowerFirst(step.text)}`,
    // One of them can be written by hand, and then the test isn't complete without the tester.
    ...(previous.actions && step.actions
      ? { actions: [...previous.actions, ...step.actions] }
      : { actions: [] }),
  };
  return [...steps.slice(0, index - 1), merged, ...steps.slice(index + 1)];
}

/** A step is one line in every format. */
export const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();
export const DEFAULT_NAME = "Recorded scenario";
export const openStep = ({ startPath }: Scenario) => `open the page ${startPath}`;

/** For the "Steps to reproduce" of a ticket, which has its own first step. */
export const actionsOf = (scenario: Scenario, flow: FlowEntry[] = []): string[] =>
  written(scenario)
    .filter(({ kind }) => kind === "action")
    .map(({ text, at }) => {
      const requests = at === undefined ? "" : shortFlow(at, scenario, flow);
      return requests ? `${text} (${requests})` : text;
    });

/** The steps without the ones that the tester emptied. `< email >` is the same as `<email>`. */
export const written = ({ steps }: Scenario) =>
  steps
    .map(({ text, ...step }) => ({
      ...step,
      text: oneLine(text).replace(/<\s*([^<>]+?)\s*>/g, "<$1>"),
    }))
    .filter(({ text }) => text !== "");

/** A numbered test case, with each expected result under the step it belongs to. */
export function scenarioToText(scenario: Scenario): string {
  return writeSteps("Test case", scenario, () => []);
}

/** The same steps, each with its requests and with what then changed on the page. */
export function scenarioToFlow(scenario: Scenario, flow: FlowEntry[]): string {
  const { steps } = scenario;
  const text = writeSteps("Requests of", scenario, (step) =>
    entriesOf(step, steps, flow).flatMap((entry) => {
      const delay = delayOf(entry, steps);
      return [
        `   ${entry.kind === "change" ? "Page" : "Request"}: ${describeEntry(entry)}${delay && ` (${delay})`}`,
        ...partsOf(entry).map(([title, body]) => `      ${title}: ${oneLine(textOfBody(body))}`),
      ];
    }),
  );
  return `${text}\nRequests are matched to steps by their time. Frames, WebSockets and the page's service worker aren't included.${flow.length >= MAX_ENTRIES ? ` ${ONLY_LAST}` : ""}\n`;
}

/** `more` gives lines to add under a step. */
function writeSteps(title: string, scenario: Scenario, more: (step: number) => string[]): string {
  let number = 1;
  const lines = [`1. ${capitalize(openStep(scenario))}`, ...more(OPENING)];
  for (const { kind, text, at } of written(scenario)) {
    if (kind === "expected") lines.push(`   Expected: ${text}`);
    else lines.push(`${++number}. ${text}`, ...(at === undefined ? [] : more(at)));
  }
  return [`${title}: ${oneLine(scenario.name) || DEFAULT_NAME}`, "", ...lines, ""].join("\n");
}

export function scenarioToGherkin(scenario: Scenario): string {
  const placeholders = new Set<string>();
  let previous = "Given";
  const lines = written(scenario).map(({ kind, text }) => {
    const keyword = kind === "action" ? "When" : "Then";
    const first = keyword === previous ? "And" : keyword;
    previous = keyword;
    for (const [, name] of text.matchAll(/<([^<>]+)>/g)) if (name) placeholders.add(name);
    const sentence = lowerFirst(text);
    return `    ${first} ${kind === "action" ? `I ${sentence}` : sentence}`;
  });
  const cells = (texts: string[]) =>
    `      | ${texts.map((text) => text.replaceAll("\\", "\\\\").replaceAll("|", "\\|")).join(" | ")} |`;
  const names = [...placeholders];
  const name = oneLine(scenario.name) || DEFAULT_NAME;
  return [
    `Feature: ${name}`,
    "",
    `  Scenario${names.length > 0 ? " Outline" : ""}: ${name}`,
    `    Given I ${openStep(scenario)}`,
    ...lines,
    ...(names.length > 0
      ? ["", "    Examples:", cells(names), cells(names.map(() => "fill in"))]
      : []),
    "",
  ].join("\n");
}
