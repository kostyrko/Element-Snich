// Writes a scenario as a test plan for Playwright's AI agents, in the form that its planner uses.
import { capitalize, DEFAULT_NAME, oneLine, openStep, type Scenario, written } from "./scenario.ts";

export function scenarioToPlan(scenario: Scenario): string {
  const name = oneLine(scenario.name) || DEFAULT_NAME;
  const steps = written(scenario);
  const typed = new Set(steps.flatMap(({ text }) => text.match(PLACEHOLDER) ?? []));
  let number = 1;
  return [
    `# ${name}`,
    "",
    "## Application Overview",
    "",
    "A tester recorded this scenario in the browser with Element Snitch. The names of buttons, links and fields are as shown on the page. Addresses without a site belong to the baseURL of the tests.",
    "",
    "## Test Scenarios",
    "",
    `### 1. ${name}`,
    "",
    "**Seed:** `tests/seed.spec.ts`",
    "",
    `#### 1.1. ${name}`,
    "",
    `**File:** \`tests/${fileName(name)}.spec.ts\``,
    "",
    // With the steps, because an agent can get only this part of the plan.
    ...(typed.size > 0
      ? [
          "**Test data:** what the tester typed isn't recorded. Choose a value for each of these, and use the same one everywhere:",
          ...[...typed].map((placeholder) => `  - \`${placeholder}\``),
          "",
        ]
      : []),
    "**Steps:**",
    `  1. ${capitalize(openStep(scenario))}`,
    ...steps.map(({ kind, text }) =>
      kind === "action" ? `  ${++number}. ${protect(text)}` : `    - expect: ${protect(text)}`,
    ),
    "",
  ].join("\n");
}

const fileName = (name: string) =>
  name
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu)
    ?.join("-") || "scenario";

const PLACEHOLDER = /<[^<>]+>/g;

/** Markdown takes <email> for HTML and hides it. */
const protect = (text: string) => text.replace(PLACEHOLDER, "`$&`");
