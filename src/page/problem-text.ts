// How a problem is written down. Nothing here touches the page.
import type { Problem } from "../watch/collect.ts";

export const KINDS = {
  error: "Console error",
  warning: "Console warning",
  request: "Failed request",
};

const MAX_TITLE = 100;

const wholeText = ({ kind, text }: Problem) => `${KINDS[kind]}: ${text}`;

/** The first line, because a message can have a whole list of code lines after it. */
export function titleOfProblem(problem: Problem): string {
  const [first = ""] = wholeText(problem).split("\n");
  return first.length > MAX_TITLE ? `${first.slice(0, MAX_TITLE)}…` : first;
}

/** The whole message, when the title doesn't have all of it. */
export const restOf = (problem: Problem) =>
  titleOfProblem(problem) === wholeText(problem) ? "" : problem.text;

export const factsOf = ({ details, time, count }: Problem) =>
  [details, `at ${time}`, count > 1 ? `${count} times` : ""].filter(Boolean).join(", ");

export const describeProblem = (problem: Problem) => `${wholeText(problem)} (${factsOf(problem)})`;
