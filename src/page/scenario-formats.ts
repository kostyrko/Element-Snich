import type { FlowEntry } from "./flow.ts";
import { scenarioToPlaywright } from "./playwright.ts";
import { type Scenario, scenarioToFlow, scenarioToGherkin, scenarioToText } from "./scenario.ts";
import { scenarioToPlan } from "./test-plan.ts";

interface ScenarioFormat {
  write: (scenario: Scenario, flow: FlowEntry[], withMocks: boolean) => string;
  /** For "Copied the scenario as ...". */
  spoken: string;
  extension: string;
}
export const SCENARIO_FORMATS = {
  "Test case": { write: scenarioToText, spoken: "a test case", extension: "txt" },
  Gherkin: { write: scenarioToGherkin, spoken: "Gherkin", extension: "feature" },
  Playwright: {
    write: scenarioToPlaywright,
    spoken: "a Playwright draft",
    extension: "spec.ts",
  },
  "Plan for AI agents": { write: scenarioToPlan, spoken: "a test plan", extension: "plan.md" },
  Requests: { write: scenarioToFlow, spoken: "a list of requests", extension: "requests.txt" },
} satisfies Record<string, ScenarioFormat>;
