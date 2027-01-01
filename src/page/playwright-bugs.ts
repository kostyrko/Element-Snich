// Writes findings as Playwright tests. Each one fails while its bug is there.

import { toSelector } from "./locator.ts";
import {
  constantsIn,
  lineFor,
  locatorFor,
  onOneLine,
  quote,
  writeConstants,
} from "./playwright.ts";
import { KINDS } from "./problem-text.ts";
import { comparisons, line, passes, type Report, readable, wantedOf } from "./report.ts";
import { capitalize } from "./scenario.ts";
import type { Snapshot, ValueName } from "./snapshot.ts";

const MAX_TITLE = 120;

const comment = (text: string) => `  // ${onOneLine(line(text))}`;

export function bugsToPlaywright(reports: Report[], session = ""): string {
  const titles = new Map<string, number>();
  const tests = reports.flatMap((report) => {
    const title = titleFor(report);
    const count = (titles.get(title) ?? 0) + 1;
    titles.set(title, count);
    // Playwright doesn't accept the same title twice.
    return ["", ...writeTest(report, count > 1 ? `${title} (${count})` : title)];
  });
  const actions = reports.flatMap(({ recording }) => recording?.steps ?? []);
  return [
    'import { expect, test } from "@playwright/test";',
    "",
    ...(session ? [`// ${onOneLine(line(session))}`] : []),
    "// A draft from Element Snitch. Each test should fail until its bug is fixed. Run it before the",
    "// fix: if it passes, a step is missing. Keep it after the fix, so that the bug can't come back.",
    "// Set baseURL in playwright.config.ts to the site that you test.",
    ...writeConstants(actions.flatMap((step) => constantsIn(step.actions))),
    ...tests,
    "",
  ].join("\n");
}

/** Says what should be true, because that is what a test's title is for. */
function titleFor(report: Report): string {
  const { snapshot, target, note, problem } = report;
  if (problem) return `without ${problem}`;
  const name = target?.by === "css" ? undefined : (target?.name ?? target?.value);
  const element = name ? `${snapshot.element} "${name}"` : snapshot.element;
  const [first, ...others] = note && hasRightValues(report) ? [] : comparisons(report);
  const wanted = first && `${first.name} should be ${wantedOf(first.expected)}`;
  const more = others.length > 0 ? `, and ${others.length} more` : "";
  return line(`${element}: ${wanted ?? (note || "expected result")}${more}`).slice(0, MAX_TITLE);
}

const hasRightValues = (report: Report) =>
  comparisons(report).every(({ result }) => passes(result));

function writeTest(report: Report, title: string): string[] {
  const { snapshot, note, recording, problem } = report;
  const { width, height } = snapshot.viewport;
  const checks = problem ? writeProblemCheck(problem) : writeValueChecks(report);
  const notes = note.split("\n").filter((text) => line(text) !== "");
  // The bug is only in the words when all values are right.
  const isInWords = notes.length > 0 && hasRightValues(report);
  const hasCheck = !isInWords && checks.some((text) => !text.startsWith("  //"));
  return [
    // Without a check of the bug it would always pass.
    `test${hasCheck ? "" : ".fixme"}(${quote(title)}, async ({ page }) => {`,
    `  await page.setViewportSize({ width: ${width}, height: ${height} });`,
    ...(problem ? collectProblems(problem) : []),
    "",
    ...writeOpening(report),
    ...(recording?.steps ?? []).flatMap(({ text, actions }, index) => [
      "",
      comment(`${index + 2}. ${line(text)}`),
      ...(actions?.length ? actions.map(lineFor) : ["  // Write this step by hand."]),
    ]),
    "",
    ...checks,
    ...(notes.length > 0
      ? ["  // Expected, to check by hand or to write here:", ...notes.map((text) => comment(text))]
      : []),
    ...(checks.length === 0 && notes.length === 0
      ? ["  // The expected result isn't filled in, so there is nothing to check yet."]
      : []),
    "});",
  ];
}

function writeOpening({ recording, address }: Report): string[] {
  const path = recording?.startPath ?? (address && pathOf(address));
  return [
    "  // 1. Open the page",
    ...(path
      ? []
      : [
          "  // The report has no page address. Write the path of the page here, or nothing is found.",
        ]),
    `  await page.goto(${quote(path || "/")});`,
  ];
}

/** Without the site, because a test usually runs on another one than the tester's. */
const pathOf = (address: string) =>
  /^https?:/.test(address) ? new URL(address).pathname : address;

function writeValueChecks(report: Report): string[] {
  const { snapshot, locator, target, hoverValues } = report;
  const compared = comparisons(report);
  if (compared.length === 0) return [];
  const isCheckable = ({ expected, result }: (typeof compared)[number]) =>
    expected.value !== undefined && result !== "Can't compare";
  const place = target ?? { by: "css" as const, value: toSelector(locator) };
  const lines = compared.flatMap((item) => {
    const { name, measured, expected } = item;
    const about = `${capitalize(name)}: as is ${readable(measured)}, to be ${wantedOf(expected)}`;
    return [
      comment(isCheckable(item) ? about : `${about}. Write this check by hand.`),
      ...(isCheckable(item) ? [writeValueCheck(name, expected.value ?? "", snapshot)] : []),
    ];
  });
  return compared.some(isCheckable)
    ? [
        `  const element = ${locatorFor(place)};`,
        ...(hoverValues?.length ? ["  await element.hover();"] : []),
        ...lines,
      ]
    : lines;
}

function writeValueCheck(name: ValueName, value: string, snapshot: Snapshot): string {
  const { hasCssSize, zoom = 1 } = snapshot;
  if ((name === "width" || name === "height") && !hasCssSize) {
    const size = Math.round(Number.parseFloat(value) * zoom * 100) / 100;
    // With the padding and the border, which its size in CSS leaves out. Playwright's boundingBox()
    // gives another size for an inline element with blocks in it.
    const measure = `element.evaluate((node) => node.getBoundingClientRect().${name})`;
    return `  await expect.poll(() => ${measure}).toBeCloseTo(${size}, 1);`;
  }
  if (name === "font-family" && !value.includes(",")) {
    // The first font is enough, as in the report.
    const font = value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
    return `  await expect(element).toHaveCSS("font-family", /^${onOneLine(font)}(,|$)/i);`;
  }
  return `  await expect(element).toHaveCSS(${quote(name)}, ${quote(value)});`;
}

/** Listens from the start, because many problems come up while the page loads. */
function collectProblems(problem: string): string[] {
  const add = "problems.push";
  const isMessage = (type: string) =>
    `  page.on("console", (message) => message.type() === "${type}" && ${add}(message.text()));`;
  return [
    "  const problems: string[] = [];",
    ...(problem.startsWith(KINDS.request)
      ? [
          '  page.on("response", (response) => {',
          `    if (response.status() >= 400) ${add}(\`\${response.url()}: status \${response.status()}\`);`,
          "  });",
          // A page stops requests on purpose too, for example when it opens another page.
          '  page.on("requestfailed", (request) => {',
          '    const isStopped = request.failure()?.errorText === "net::ERR_ABORTED";',
          `    if (!isStopped) ${add}(\`\${request.url()}: no answer\`);`,
          "  });",
        ]
      : problem.startsWith(KINDS.warning)
        ? [isMessage("warning")]
        : [isMessage("error"), `  page.on("pageerror", (error) => ${add}(error.message));`]),
  ];
}

const writeProblemCheck = (problem: string) => [
  comment(`As is: ${problem}`),
  "  // Gives the problem time to come up. Other problems of this kind fail the test too.",
  "  await page.waitForTimeout(2000);",
  "  expect(problems).toEqual([]);",
];
