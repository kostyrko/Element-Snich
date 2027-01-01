import { bugsToPlaywright } from "./playwright-bugs.ts";
import { toGherkin, toJson, toMarkdown, toPrompt } from "./report.ts";

export const FORMATS = {
  "Bug ticket": toMarkdown,
  Gherkin: toGherkin,
  "Playwright test": bugsToPlaywright,
  JSON: toJson,
  "Prompt for AI": toPrompt,
};
export type Format = keyof typeof FORMATS;
