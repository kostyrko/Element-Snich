// The page where the tester chooses what goes in the package, looks at it and saves it.
import { saveFile } from "../page/dom.ts";
import { create } from "../page/elements.ts";
import {
  readFlow,
  readProblems,
  readScenario,
  readSession,
  withAllowedAddress,
} from "../page/session.ts";
import { pictureOf, readFile, VIDEO } from "../video/files.ts";
import { formatBytes } from "../video/state.ts";
import {
  type Contents,
  choose,
  countParts,
  isChosen,
  NEEDS,
  PARTS,
  type Part,
  writeFiles,
} from "./contents.ts";
import { type PackedFile, zip } from "./zip.ts";

const find = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const names = Object.keys(PARTS) as Part[];

readAll().then(show, () => {
  find("empty").textContent = "Couldn't read the session. Close this tab and try again.";
  find("empty").hidden = false;
});

function show(all: Contents) {
  const counts = countParts(all);
  const chosen = new Set(names.filter((name) => counts[name] > 0));
  const hasSomething = chosen.size > 0;
  /** Grows with each change, so that a slow answer about the one before is ignored. */
  let run = 0;
  let files: PackedFile[] = [];
  let fileName = "";

  find(hasSomething ? "parts" : "empty")
    .closest<HTMLElement>("main, p")
    ?.removeAttribute("hidden");
  if (all.video) find<HTMLVideoElement>("video").src = URL.createObjectURL(all.video.file);

  const boxes = names.flatMap((name) => {
    if (counts[name] === 0) return [];
    const input = create("input");
    input.type = "checkbox";
    input.checked = true;
    input.addEventListener("change", () => {
      if (input.checked) chosen.add(name);
      else chosen.delete(name);
      update();
    });
    const text =
      name === "video"
        ? PARTS[name]
        : `${PARTS[name]} (${counts[name]}${name === "scenario" ? " steps" : ""})`;
    const needed = NEEDS[name];
    const depth = needed ? (NEEDS[needed] ? " nested deep" : " nested") : "";
    find("parts").append(create("label", `part${depth}`, input, text));
    return [{ name, input }];
  });

  find("save").addEventListener("click", save);
  if (hasSomething) update();

  async function update() {
    for (const { name, input } of boxes) {
      const needed = NEEDS[name];
      input.disabled = needed !== undefined && !isChosen(needed, chosen);
    }
    const contents = choose(all, chosen);
    const button = find<HTMLButtonElement>("save");
    // Until the files fit the new choice.
    button.disabled = true;
    find("video").hidden = !contents.video;
    run += 1;
    const own = run;
    const next = await writeFiles(contents);
    if (own !== run) return;
    files = next;
    fileName = nameOf(contents);
    find("files").replaceChildren(...files.map(showFile));
    const bytes = files.reduce((sum, { content }) => sum + sizeOf(content), 0);
    const isEmpty = boxes.every(({ name }) => !isChosen(name, chosen));
    button.disabled = isEmpty;
    button.textContent = `Save package (${formatBytes(bytes)})`;
    find("status").textContent = isEmpty ? "Choose at least one thing." : fileName;
  }

  async function save() {
    const name = fileName;
    saveFile(await zip(files, new Date()), name);
    find("status").textContent = `Saved ${name}`;
  }
}

function nameOf({ name, scenario }: Contents): string {
  const title = name || scenario?.name || "test session";
  const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ["session"];
  return `${words.join("-")}-${new Date().toLocaleDateString("sv-SE")}.zip`;
}

async function readAll(): Promise<Contents> {
  const [{ session, findings, video }, scenario, flow, problems] = await Promise.all([
    readSession(),
    readScenario(),
    readFlow(),
    readProblems(),
  ]);
  const file = video?.state === "ready" ? await readFile(VIDEO) : undefined;
  return {
    name: session.name,
    findings: await Promise.all(
      findings.map(async ({ id, report }) => ({
        id,
        report: withAllowedAddress(report, session.includeAddress),
        picture: await readFile(pictureOf(id)),
      })),
    ),
    problems,
    scenario,
    flow,
    video: video && file ? { ...video, file } : undefined,
  };
}

const sizeOf = (content: string | Blob) => new Blob([content]).size;

/** Each text and picture opens here, so that nothing private leaves by mistake. */
function showFile({ name, content }: PackedFile) {
  const size = create("span", "size", formatBytes(sizeOf(content)));
  if (content instanceof Blob && !content.type.startsWith("image/")) {
    return create("div", "file", create("span", "", name, size));
  }
  const details = create("details", "", create("summary", "", name, size));
  details.addEventListener(
    "toggle",
    () => {
      if (content instanceof Blob) {
        const picture = create("img");
        picture.src = URL.createObjectURL(content);
        picture.alt = name;
        details.append(picture);
      } else details.append(create("pre", "", content));
    },
    { once: true },
  );
  return details;
}
