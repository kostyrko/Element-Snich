// report.html: one page that works without the internet and without the extension. Texts in it come
// from the tested page, so every one of them goes through safe(), and its security policy only
// allows the one script below.
import {
  delayOf,
  describeEntry,
  entriesOf,
  isFailed,
  OPENING,
  partsOf,
  textOfBody,
} from "../page/flow.ts";
import { toSelector } from "../page/locator.ts";
import { factsOf, restOf, titleOfProblem } from "../page/problem-text.ts";
import { comparisons, elementName, formatSize, readable, titleOf } from "../page/report.ts";
import { capitalize, openStep, type Scenario } from "../page/scenario.ts";
import { formatTime } from "../video/state.ts";
import { type Contents, type PackedFinding, pictureName, videoName } from "./contents.ts";
import { momentsOf } from "./timeline.ts";

export const safe = (text: unknown) =>
  String(text).replace(/[&<>"']/g, (letter) => `&#${letter.charCodeAt(0)};`);

const STYLE = `
:root { color-scheme: light dark; --text: light-dark(#082637, #eef8fa); --quiet: light-dark(#4a6271, #a9c1cb);
  --line: light-dark(#cfe0e5, #27485a); --accent: light-dark(#006876, #52e0e6); --bad: light-dark(#b3261e, #ffb4ab);
  --card: light-dark(#fff, #0b2433); --soft: light-dark(#eaf4f6, #123447); }
* { box-sizing: border-box; }
body { max-width: 860px; margin: 0 auto; padding: 32px 20px 64px; color: var(--text);
  background: light-dark(#f6fafb, #071a25); font: 16px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
h1 { margin: 0 0 4px; font-size: 28px; line-height: 1.2; }
h2 { margin: 40px 0 12px; font-size: 20px; }
h3 { margin: 0 0 8px; font-size: 17px; }
p { margin: 6px 0; }
.quiet { color: var(--quiet); font-size: 14px; }
.bad { color: var(--bad); }
.card { margin: 0 0 16px; padding: 18px; background: var(--card); border: 1px solid var(--line); border-radius: 12px; }
video, img { display: block; max-width: 100%; border: 1px solid var(--line); border-radius: 8px; }
video { width: 100%; max-height: 70vh; background: #000; }
img { max-height: 480px; margin: 12px 0; }
table { width: 100%; margin: 12px 0; border-collapse: collapse; font-size: 15px; }
th, td { padding: 6px 12px 6px 0; text-align: left; vertical-align: top; border-bottom: 1px solid var(--line); }
th { color: var(--quiet); font-weight: 500; }
ol { margin: 8px 0; padding-left: 26px; }
li { margin: 4px 0; }
.expected { margin: 4px 0; padding-left: 12px; border-left: 3px solid var(--accent); }
.note { white-space: pre-wrap; }
pre { max-height: 320px; margin: 4px 0 10px; padding: 10px; overflow: auto; background: var(--soft);
  border-radius: 8px; font-size: 13px; white-space: pre-wrap; }
summary { cursor: pointer; }
.timeline { position: relative; height: 22px; margin: 10px 0; background: var(--soft); border-radius: 6px; }
.timeline button { position: absolute; top: 3px; width: 6px; height: 16px; min-width: 0; padding: 0; margin-left: -3px;
  background: var(--accent); border: 0; border-radius: 3px; }
.timeline button.problem { background: var(--bad); }
.moments { max-height: 300px; margin: 0; padding: 0; overflow: auto; list-style: none; }
.moments button { width: 100%; padding: 5px 8px; color: inherit; font: inherit; text-align: left; background: none;
  border: 0; border-radius: 6px; cursor: pointer; }
.moments button:hover { background: var(--soft); }
.moments .problem { color: var(--bad); }
.moments b { display: inline-block; min-width: 44px; color: var(--accent); }
button:focus-visible, summary:focus-visible { outline: 3px solid var(--accent); outline-offset: 1px; }
@media print { .timeline, video { display: none; } }
`;

/** Jumps to a moment in the video, and says so when the video file isn't there. */
const SCRIPT = `
const video = document.querySelector("video");
document.addEventListener("click", ({ target }) => {
  const button = target.closest("[data-at]");
  if (!button || !video) return;
  video.currentTime = Number(button.dataset.at);
  video.scrollIntoView({ block: "nearest" });
});
video?.addEventListener("error", () => { document.querySelector("[data-missing]").hidden = false; });
`;

export async function hashOf(text: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return `'sha256-${btoa(String.fromCharCode(...new Uint8Array(hash)))}'`;
}

export async function writeReportPage(contents: Contents, now: Date): Promise<string> {
  const { name, findings, problems, scenario, video } = contents;
  const title = name || scenario?.name || "Test session";
  const facts = [
    now.toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" }),
    ...(findings.length > 0 ? [count(findings.length, "finding")] : []),
    ...(problems.length > 0 ? [count(problems.length, "problem")] : []),
  ];
  const policy = [
    "default-src 'none'",
    "img-src 'self' file:",
    "media-src 'self' file:",
    `style-src ${await hashOf(STYLE)}`,
    `script-src ${await hashOf(SCRIPT)}`,
    // Where a mark is on the timeline.
    "style-src-attr 'unsafe-inline'",
  ].join("; ");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width">
<title>${safe(title)}</title>
<style>${STYLE}</style>
</head>
<body>
<h1>${safe(title)}</h1>
<p class="quiet">${safe(facts.join(", "))}. Made with Element Snitch.</p>
${video ? writeVideo(contents) : ""}
${findings.length > 0 ? `<h2>Findings</h2>\n${findings.map(writeFinding).join("\n")}` : ""}
${scenario ? writeScenario(scenario, contents) : ""}
${problems.length > 0 ? `<h2>Problems on the page</h2>\n${writeProblems(contents)}` : ""}
<script>${SCRIPT}</script>
</body>
</html>
`;
}

function writeVideo(contents: Contents): string {
  const { video } = contents;
  if (!video) return "";
  const moments = momentsOf(contents);
  const name = { step: "Step", problem: "Problem", finding: "Finding" };
  const marks = moments.map(({ kind, text, ms }) => {
    const label = `${formatTime(ms)} ${name[kind]}: ${text}`;
    return `<button type="button" class="${kind}" data-at="${ms / 1000}" style="left: ${((ms / video.ms) * 100).toFixed(2)}%" title="${safe(label)}" tabindex="-1" aria-hidden="true"></button>`;
  });
  const items = moments.map(
    ({ kind, text, ms }) =>
      `<li><button type="button" class="${kind}" data-at="${ms / 1000}"><b>${formatTime(ms)}</b> ${name[kind]}: ${safe(text)}</button></li>`,
  );
  return `<h2>Video</h2>
<div class="card">
<video controls preload="metadata" src="${videoName(video)}"></video>
<p class="bad" data-missing hidden>The video can't be shown. Unzip the whole package first, and open report.html from its folder.</p>
${moments.length > 0 ? `<div class="timeline">${marks.join("")}</div>\n<p class="quiet">Choose a moment to jump to it.</p>\n<ol class="moments">${items.join("\n")}</ol>` : ""}
</div>`;
}

function writeFinding({ report, picture }: PackedFinding, index: number): string {
  const { snapshot, note, problem, address, steps = [], checks, text, locator } = report;
  const compared = comparisons(report);
  const facts = [
    ["Page", address],
    ["Element", problem ? undefined : elementName(report)],
    ["Text", text],
    ["Place in the page", problem ? undefined : toSelector(locator)],
    ["Window", formatSize(snapshot.viewport)],
    ["Browser", snapshot.browser],
    ["Time", report.time],
  ].filter(([, value]) => value);
  return `<article class="card">
<h3>${index + 1}. ${safe(titleOf(report))}</h3>
${picture ? `<img src="${pictureName(index)}" alt="The element on the page">` : ""}
${
  compared.length > 0
    ? `<table><tr><th>What</th><th>As is</th><th>To be (expected)</th><th>Result</th></tr>${compared
        .map(
          ({ name, measured, expected, result }) =>
            `<tr><td>${safe(name)}</td><td>${safe(readable(measured))}</td><td>${safe(expected.value === undefined ? expected.typed : readable(expected.value))}</td><td>${safe(result)}</td></tr>`,
        )
        .join("")}</table>`
    : ""
}
${note ? `<p><strong>Expected result</strong></p><p class="note">${safe(note)}</p>` : ""}
${steps.length > 0 ? `<p><strong>Steps</strong></p><ol>${steps.map((step) => `<li>${safe(step)}</li>`).join("")}</ol>` : ""}
${checks
  .map(
    ({ title, lines }) =>
      `<p><strong>${safe(title)}</strong></p><ul>${lines.map((line) => `<li>${safe(line)}</li>`).join("")}</ul>`,
  )
  .join("")}
<table>${facts.map(([name, value]) => `<tr><th>${name}</th><td>${safe(value)}</td></tr>`).join("")}</table>
${
  problem
    ? ""
    : `<details><summary>All measured values</summary><table>${Object.entries(snapshot.values)
        .map(([name, value]) => `<tr><th>${safe(name)}</th><td>${safe(readable(value))}</td></tr>`)
        .join("")}</table></details>`
}
</article>`;
}

function writeScenario(scenario: Scenario, { flow }: Contents): string {
  const { steps } = scenario;
  const entries = (step: number) =>
    entriesOf(step, steps, flow)
      .map((entry) => {
        const parts = partsOf(entry);
        const delay = delayOf(entry, steps);
        const title = `<span class="${isFailed(entry) ? "bad" : "quiet"}">${safe(describeEntry(entry))}${delay ? ` (${safe(delay)})` : ""}</span>`;
        if (parts.length === 0) return `<p>${title}</p>`;
        return `<details><summary>${title}</summary>${parts
          .map(([name, body]) => `<p class="quiet">${name}</p><pre>${safe(textOfBody(body))}</pre>`)
          .join("")}</details>`;
      })
      .join("");
  // An expected result belongs to the step above it.
  const items: string[] = [`${safe(capitalize(openStep(scenario)))}${entries(OPENING)}`];
  for (const { kind, text, at } of steps) {
    if (text.trim() === "") continue;
    if (kind === "expected") {
      items[items.length - 1] += `<p class="expected">Expected: ${safe(text)}</p>`;
    } else items.push(`${safe(text)}${at === undefined ? "" : entries(at)}`);
  }
  return `<h2>Test scenario${scenario.name ? `: ${safe(scenario.name)}` : ""}</h2>
<div class="card"><ol>${items.map((item) => `<li>${item}</li>`).join("\n")}</ol></div>`;
}

const writeProblems = ({ problems }: Contents) =>
  problems
    .map(
      (problem) => `<article class="card"><h3>${safe(titleOfProblem(problem))}</h3>
${restOf(problem) ? `<pre>${safe(restOf(problem))}</pre>` : ""}
<p class="quiet">${safe(factsOf(problem))}, on ${safe(problem.path)}</p></article>`,
    )
    .join("\n");

const count = (number: number, word: string) => `${number} ${word}${number === 1 ? "" : "s"}`;
