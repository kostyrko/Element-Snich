import type { Video } from "../video/state.ts";
import { copyText } from "./clipboard.ts";
import { saveFile } from "./dom.ts";
import { create, createPicture } from "./elements.ts";
import { LOGO } from "./logo.ts";
import { NOTHING, type Problem, type Watch } from "./problems.ts";
import { createProblemsPart, type ProblemActions } from "./problems-part.ts";
import { comparisons, elementName, sizeOf, titleOf } from "./report.ts";
import { FORMATS, type Format } from "./report-formats.ts";
import {
  OUTCOMES,
  type RetestResult,
  retestTitle,
  retestToMarkdown,
  summarize,
} from "./retest-run.ts";
import { createScenarioPart, type ScenarioActions } from "./scenario-part.ts";
import { type Finding, type Session, withAllowedAddress } from "./session.ts";
import { createCheckbox, createMoveButton, createSelect, type Topic, type Ui } from "./ui.ts";
import { createVideoPart } from "./video-part.ts";

const HINT = "Click an element";

export interface PickActions extends ProblemActions, ScenarioActions {
  /** `true` for a scenario, `false` for a bug report. */
  chooseScenario: (isScenario: boolean) => void;
  close: () => void;
  openDocs: (topic: Topic) => void;
  /** The tester knows how to start. */
  hideIntro: () => void;
  saveSession: (session: Session) => void;
  saveFinding: (finding: Finding) => void;
  removeFinding: (finding: Finding) => void;
  clearSession: () => void;
  startRetest: (report: string) => void;
  retestAgain: () => void;
  pickForRetest: (result: RetestResult) => void;
  showOnPage: (element: Element) => void;
  /** The tester opened or closed a part, so what is marked on the page may change. */
  partChanged: () => void;
}

type Part = "session" | "problems" | "retest" | undefined;

const FULL: Watch = { console: true, requests: true, video: true, pictures: true };
const MODES = {
  Light: "Findings, checks and Retest. Nothing else is watched.",
  Full: "Also lists console errors and failed requests, takes a picture of each finding, and can record a video of the tab.",
  Customise: "Choose what this session collects.",
};
type Mode = keyof typeof MODES;

/** Formats that a program reads from a file. */
const EXTENSIONS: Partial<Record<string, string>> = {
  Gherkin: "feature",
  "Playwright test": "spec.ts",
};

/** A small bar while the tester is picking. The session and the retest open on request. */
export function createPickView(
  ui: Ui,
  root: ShadowRoot,
  readAddress: () => string,
  actions: PickActions,
) {
  let findings: Finding[] = [];
  let results: RetestResult[] = [];
  let skipped = 0;
  let removed: Finding | undefined;
  /** The finding that is open for editing, with the text typed so far. */
  let draft: { id: string; note: string } | undefined;
  let part: Part;
  let isClearing = false;
  let watch = NOTHING;
  let isCustom = false;
  let video: Video | undefined;
  let isScenarioShown = false;

  const hint = create("p", "name", HINT);
  const bugButton = ui.button("Report a bug", () => actions.chooseScenario(false), "tab");
  const scenarioButton = ui.button(
    "Create a test scenario",
    () => actions.chooseScenario(true),
    "tab",
  );
  const purpose = create("div", "tabs purpose", bugButton, scenarioButton);
  purpose.role = "group";
  purpose.ariaLabel = "What you want to do";
  const scenarioPart = createScenarioPart(ui, root, actions, copy, (text, name, type) => {
    say(`Saved ${saveText(text, name, type)}`);
  });
  const closeIntro = () => {
    intro.remove();
    actions.hideIntro();
  };
  const intro = create(
    "div",
    "intro",
    create("h2", "group", "New here?"),
    create(
      "ol",
      "",
      create("li", "", "Click anything on the page to see its size, font and colours."),
      create("li", "", "Type what it should be."),
      create("li", "", "Copy the finished bug report."),
    ),
    create("p", "hint", "For a test case, choose Create a test scenario and use the page."),
    create(
      "div",
      "buttons",
      ui.button("Got it", () => {
        closeIntro();
        bugButton.focus({ preventScroll: true });
      }),
      ui.button(
        "See all it can do",
        () => {
          closeIntro();
          actions.openDocs("start");
        },
        "quiet",
      ),
    ),
  );
  const sessionButton = ui.button("Session (0)", () =>
    open(part === "session" ? undefined : "session"),
  );
  const retestButton = ui.button("Retest", () => open(part === "retest" ? undefined : "retest"));
  const problemsButton = ui.button("Problems", () =>
    open(part === "problems" ? undefined : "problems"),
  );
  const problemsPart = createProblemsPart(
    ui,
    () => setWatch({ ...watch, console: true, requests: true }),
    actions,
  );
  const videoPart = createVideoPart(ui, actions);
  const move = createMoveButton(ui, () => element, true);

  const sessionName = create("input", "field");
  sessionName.autocomplete = "off";
  const started = create("p", "hint");
  const includeAddress = createCheckbox();
  const modes = (Object.keys(MODES) as Mode[]).map((mode) => ({
    mode,
    button: ui.button(
      mode,
      () => {
        isCustom = mode === "Customise";
        if (isCustom) render();
        else setWatch(mode === "Full" ? FULL : NOTHING);
      },
      "tab",
    ),
  }));
  const modeBar = create("div", "tabs", ...modes.map(({ button }) => button));
  modeBar.role = "group";
  modeBar.ariaLabel = "What this session collects";
  const modeHint = create("p", "hint");
  const watchConsole = createCheckbox("Console errors and warnings");
  const watchRequests = createCheckbox("Failed requests");
  const withPictures = createCheckbox("A picture of each finding");
  const withVideo = createCheckbox("Video of the tab");
  const choices = {
    console: watchConsole,
    requests: watchRequests,
    pictures: withPictures,
    video: withVideo,
  };
  const choiceNames = Object.keys(choices) as (keyof Watch)[];
  const custom = create("div", "", ...choiceNames.map((name) => choices[name].element));
  const list = create("ol", "findings");
  const undo = ui.button("Undo remove", () => {
    if (removed) actions.saveFinding(removed);
    removed = undefined;
    sessionButton.focus();
    say("Finding brought back");
  });
  const clear = ui.button("Clear session", (clickCount) => {
    // The second click of a double click must not confirm.
    if (isClearing && clickCount > 1) return;
    if (isClearing) {
      actions.clearSession();
      draft = undefined;
      sessionButton.focus();
      say("Session cleared");
    }
    isClearing = !isClearing;
    render();
  });
  const packageButton = ui.button("Make a package", actions.openPackage);
  const sessionBody = create(
    "div",
    "body",
    create("label", "note-label", "Session name", sessionName),
    create("div", "", modeBar, modeHint, custom),
    started,
    includeAddress.element,
    list,
    create("div", "buttons", undo, packageButton, clear),
    ui.help("session", "How Session works"),
  );
  const format = createSelect("Session format", Object.keys(FORMATS));
  const copySession = ui.button(
    "Copy session",
    () => copy(writeSession(), `Copied ${count(findings.length)} as ${format.value}`),
    "primary",
  );
  const saveButton = ui.button("", () => {
    const extension = EXTENSIONS[format.value];
    if (extension) say(`Saved ${saveText(writeSession(), readName(), extension)}`);
  });
  const sessionFooter = create("div", "footer", format, saveButton, copySession);

  const pasted = create("textarea", "field note");
  pasted.rows = 4;
  const warning = create("p", "notice");
  const summary = create("p", "hint");
  const resultList = create("ol", "findings");
  const resultButtons = create(
    "div",
    "buttons",
    ui.button("Check again", actions.retestAgain),
    ui.button(
      "Copy retest result",
      () => copy(retestToMarkdown(results, skipped), "Copied the retest result"),
      "primary",
    ),
  );
  const retestBody = create(
    "div",
    "body",
    create("label", "note-label", "Paste an earlier report", pasted),
    create(
      "div",
      "buttons",
      ui.button("Check", () => actions.startRetest(pasted.value), "primary"),
    ),
    warning,
    summary,
    resultList,
    resultButtons,
    ui.help("retest", "How Retest works"),
  );
  const status = create("p", "status");

  const bugBar = create(
    "div",
    "bar",
    create("div", "buttons", sessionButton, problemsButton, retestButton),
  );
  const element = create(
    "section",
    "panel pick-view",
    create(
      "header",
      "header",
      createPicture("logo", 32, LOGO),
      hint,
      move.button,
      ui.iconButton("help", "Help", () => actions.openDocs("start")),
      ui.iconButton("close", "Close", actions.close),
    ),
    purpose,
    status,
    videoPart.element,
    bugBar,
    scenarioPart.element,
    sessionBody,
    sessionFooter,
    problemsPart.element,
    retestBody,
  );
  element.ariaLabel = "Element Snitch";
  move.update();
  render();
  showProblems([]);
  renderResults("");

  function saveSession() {
    actions.saveSession({
      name: sessionName.value.trim(),
      includeAddress: includeAddress.input.checked,
      watch,
    });
  }

  function setWatch(next: Watch) {
    watch = next;
    render();
    saveSession();
  }

  function showProblems(problems: Problem[]) {
    const number = problems.filter(({ kind }) => kind !== "warning").length;
    problemsButton.textContent = number > 0 ? `Problems (${number})` : "Problems";
    problemsButton.classList.toggle("alert", number > 0);
    problemsPart.show(problems, watch);
    scenarioPart.showProblemCount(number);
  }

  /** Returns the name of the saved file. */
  function saveText(text: string, title: string, type: string): string {
    const words = title.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? ["session"];
    const name = `${words.join("-")}.${type}`;
    saveFile(new Blob([text], { type: "text/plain" }), name);
    return name;
  }

  function showSaveButton() {
    saveButton.hidden = !(format.value in EXTENSIONS);
    saveButton.textContent = `Save .${EXTENSIONS[format.value]}`;
  }

  const readName = () => sessionName.value.trim() || "Test session";

  function writeSession() {
    const reports = findings.map(({ report }) =>
      withAllowedAddress(report, includeAddress.input.checked),
    );
    return FORMATS[format.value as Format](reports, readName());
  }

  function open(next: Part) {
    part = next;
    isClearing = false;
    render();
    actions.partChanged();
  }

  function render() {
    sessionBody.hidden = sessionFooter.hidden = part !== "session";
    retestBody.hidden = part !== "retest";
    problemsPart.element.hidden = part !== "problems";
    problemsButton.ariaExpanded = String(part === "problems");
    const chosen = choiceNames.filter((name) => watch[name]).length;
    const isMixed = isCustom || (chosen > 0 && chosen < choiceNames.length);
    const mode: Mode = isMixed ? "Customise" : chosen === 0 ? "Light" : "Full";
    for (const option of modes) option.button.ariaPressed = String(option.mode === mode);
    modeHint.textContent = MODES[mode];
    custom.hidden = !isMixed;
    for (const name of choiceNames) choices[name].input.checked = watch[name];
    const { isRecording, hasVideo } = scenarioPart.get();
    videoPart.show(video, watch.video && !isScenarioShown, isRecording && hasVideo === true);
    packageButton.hidden = findings.length === 0;
    sessionButton.ariaExpanded = String(part === "session");
    retestButton.ariaExpanded = String(part === "retest");
    sessionButton.textContent = `Session (${findings.length})`;
    copySession.textContent = `Copy session (${findings.length})`;
    copySession.ariaDisabled = saveButton.ariaDisabled = String(findings.length === 0);
    showSaveButton();
    const [first] = findings;
    started.textContent = first?.report.time
      ? `${count(findings.length)}, started ${first.report.time}`
      : "No findings yet. Pick an element and choose Add to session.";
    undo.hidden = !removed;
    // The address can change while the page stays open.
    includeAddress.label.textContent = `Save the page address with new findings, and copy it. Without parameters: ${readAddress()}`;
    clear.hidden = findings.length === 0;
    clear.textContent = isClearing ? `Really clear ${count(findings.length)}?` : "Clear session";
    list.replaceChildren(...findings.map(createFinding));
  }

  function createFinding(finding: Finding, index: number) {
    const { report, id } = finding;
    const differences = comparisons(report).map(({ name, result }) => `${name}: ${result}`);
    const about = report.problem
      ? "The whole page"
      : `${elementName(report)}, ${sizeOf(report.snapshot)}`;
    const facts = [about, ...differences];
    const item = create("li", "", create("strong", "", titleOf(report)));
    item.append(create("p", "hint", facts.join(". ")));
    const { address } = withAllowedAddress(report, includeAddress.input.checked);
    if (address) item.append(create("p", "hint", address));
    if (draft?.id === id) {
      const field = create("textarea", "field note");
      field.ariaLabel = "Expected result";
      field.value = draft.note;
      const save = ui.button("Save", () => {
        const note = field.value.trim();
        draft = undefined;
        actions.saveFinding({ id, report: { ...report, note } });
        render();
        list.children[index]?.querySelector("button")?.focus();
        say("Finding saved");
      });
      item.append(field, save);
      return item;
    }
    const edit = ui.button("Edit", () => {
      draft = { id, note: report.note };
      render();
      list.querySelector("textarea")?.focus();
    });
    edit.ariaLabel = `Edit finding ${index + 1}`;
    const remove = ui.button("Remove", (clickCount) => {
      // The next finding moves into this place, so a double click would remove that one too.
      if (clickCount > 1) return;
      removed = finding;
      actions.removeFinding(finding);
      undo.hidden = false;
      undo.focus();
      say("Finding removed");
    });
    remove.ariaLabel = `Remove finding ${index + 1}`;
    item.append(create("div", "buttons", edit, remove));
    return item;
  }

  function renderResults(warningText: string) {
    warning.textContent = warningText;
    warning.hidden = warningText === "";
    summary.textContent = summarize(results, skipped);
    resultButtons.hidden = results.length === 0;
    const sorted = [...results].sort(
      (a, b) => OUTCOMES.indexOf(a.outcome) - OUTCOMES.indexOf(b.outcome),
    );
    resultList.replaceChildren(...sorted.map(createResult));
  }

  function createResult(result: RetestResult) {
    const {
      element: found,
      outcome,
      values,
      remarks,
      item: { number, problem },
    } = result;
    const badge = create("span", "badge", `${number}. ${outcome}`);
    badge.dataset.outcome = outcome;
    const item = create(
      "li",
      "",
      create("strong", "", badge, ` ${retestTitle(result)}`),
      ...values.map(({ name, before, now, expected, result: valueOutcome }) =>
        create(
          "p",
          "hint",
          `${name}: was ${before}, now ${now}, expected ${expected}. ${valueOutcome}`,
        ),
      ),
      ...remarks.map((remark) => create("p", "hint", remark)),
    );
    // Numbers in the list would follow the order here, not the report's.
    item.className = "unnumbered";
    if (problem !== undefined) return item;
    const pick = ui.button(found ? "Wrong element? Pick it" : "Pick it", () =>
      actions.pickForRetest(result),
    );
    pick.ariaLabel = `${pick.textContent}, finding ${number}`;
    const show = found && ui.button("Show", () => actions.showOnPage(found));
    if (show) show.ariaLabel = `Show finding ${number}`;
    item.append(create("div", "buttons", ...(show ? [show] : []), pick));
    return item;
  }

  async function copy(text: string, message: string) {
    say((await copyText(text, root)) ? message : "Couldn't copy. This page doesn't allow it.");
  }

  function say(message: string, spoken = message) {
    ui.say(status, message, spoken);
  }

  return {
    element,
    say,
    part: () => part,
    showProblems,
    closeParts: () => open(undefined),
    scenario: scenarioPart,
    offerSteps: problemsPart.offerSteps,

    showPurpose(isScenario: boolean) {
      isScenarioShown = isScenario;
      if (isScenario) open(undefined);
      else render();
      bugButton.ariaPressed = String(!isScenario);
      scenarioButton.ariaPressed = String(isScenario);
      bugBar.hidden = isScenario;
      scenarioPart.element.hidden = !isScenario;
    },

    showIntro(isSeen: boolean) {
      if (!isSeen) purpose.before(intro);
    },

    /** Says what the next click is for. */
    setHint(text = HINT) {
      hint.textContent = text;
      if (text !== HINT) ui.announce(text);
    },

    focus: () => sessionButton.focus({ preventScroll: true }),
    hasUnsavedText: () =>
      findings.some(({ id, report }) => id === draft?.id && report.note !== draft.note),

    onInput() {
      const field = root.activeElement;
      showSaveButton();
      if (scenarioPart.onInput(field)) return;
      if (draft && field instanceof HTMLTextAreaElement && list.contains(field)) {
        draft.note = field.value;
        return;
      }
      if (choiceNames.some((name) => field === choices[name].input)) {
        const isOn = (name: keyof Watch) => choices[name].input.checked;
        setWatch({
          console: isOn("console"),
          requests: isOn("requests"),
          pictures: isOn("pictures"),
          video: isOn("video"),
        });
      } else if (field === sessionName || field === includeAddress.input) saveSession();
    },

    closeVideo: videoPart.close,

    showSession(session: Session, next: Finding[], nextVideo: Video | undefined) {
      findings = next;
      video = nextVideo;
      if (root.activeElement !== sessionName) sessionName.value = session.name;
      includeAddress.input.checked = session.includeAddress;
      watch = session.watch;
      const field = root.activeElement as HTMLTextAreaElement | HTMLButtonElement | null;
      const label = list.contains(field) ? field?.ariaLabel : undefined;
      render();
      // The list was made again, so give focus back to the same thing in it.
      const same = [...list.querySelectorAll<HTMLElement>("textarea, button")].find(
        ({ ariaLabel }) => label && ariaLabel === label,
      );
      same?.focus();
      if (same instanceof HTMLTextAreaElement && field instanceof HTMLTextAreaElement) {
        same.setSelectionRange(field.selectionStart, field.selectionEnd);
      }
    },

    showResults(next: RetestResult[], nextSkipped: number, warningText: string) {
      results = next;
      skipped = nextSkipped;
      renderResults(warningText);
      ui.announce(summarize(results, skipped));
    },
  };
}

const count = (number: number) => `${number} ${number === 1 ? "finding" : "findings"}`;
