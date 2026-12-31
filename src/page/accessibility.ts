import type { AxeResults, NodeResult, Result } from "axe-core";
import type { Check } from "./report.ts";
import { settle } from "./snapshot.ts";

type Axe = typeof import("axe-core");

/**
 * Runs axe-core on one element and what is inside it. Its results can quote the page, so only the
 * name of the rule, axe's own fixed text, and numbers are used.
 */
export async function checkAccessibility(
  target: Element,
  overlay: Element,
): Promise<{ check: Check; summary: string }> {
  await settle(target);
  const axe = await loadAxe();
  const results: AxeResults = await axe.run(
    { include: [target], exclude: [overlay] },
    {
      iframes: false,
      preload: false,
      runOnly: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"],
      rules: { "target-size": { enabled: true } },
    },
  );
  const problems = results.violations.map((result) => describe(result, `${impactOf(result)}: `));
  const unsure = results.incomplete.map((result) => describe(result, "Check by hand: "));
  const lines = problems.length > 0 ? problems : ["No problems found by the automatic checks."];
  if (target.matches(":hover")) lines.push("The pointer was over the element.");
  const count = problems.length === 1 ? "1 problem" : `${problems.length || "no"} problems`;
  return {
    check: { title: "Accessibility", lines: [...lines, ...unsure] },
    summary: unsure.length > 0 ? `${count}, ${unsure.length} to check by hand` : count,
  };
}

async function loadAxe(): Promise<Axe> {
  const world = globalThis as typeof globalThis & { axe?: Axe };
  // It is large, so it is only added to the page's isolated world when somebody needs it.
  if (!world.axe) await chrome.runtime.sendMessage("load-axe");
  if (!world.axe) throw new Error("axe-core didn't load");
  return world.axe;
}

function describe(result: Result, prefix: string): string {
  const places = result.nodes.length > 1 ? ` In ${result.nodes.length} places.` : "";
  const [node] = result.nodes;
  return `${prefix}${result.help}.${node ? numbers(result.id, node) : ""}${places} (${result.id})`;
}

function numbers(rule: string, node: NodeResult): string {
  const data = node.any[0]?.data ?? node.all[0]?.data;
  if (rule === "color-contrast" && Number(data?.contrastRatio) > 0) {
    return ` Contrast is ${Number(data.contrastRatio)}, needed is ${Number.parseFloat(data.expectedContrastRatio)}.`;
  }
  return "";
}

const impactOf = ({ impact }: Result) =>
  impact ? impact[0]?.toUpperCase() + impact.slice(1) : "Problem";
