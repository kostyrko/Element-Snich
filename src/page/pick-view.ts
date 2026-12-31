import { copyText } from "./clipboard.ts";
import { create } from "./elements.ts";
import { comparisons, elementName, FORMATS, type Format, sizeOf, titleOf } from "./report.ts";
import {
  OUTCOMES,
  type RetestResult,
  retestTitle,
  retestToMarkdown,
  summarize,
} from "./retest-run.ts";
import type { Finding, Session } from "./session.ts";
import { createCheckbox, createSelect, type Ui } from "./ui.ts";

const HINT = "Click an element. Esc closes.";

export interface PickActions {
  close: () => void;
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

type Part = "session" | "retest" | undefined;

/** A small bar while the tester is picking. The session and the retest open on request. */
export function createPickView(ui: Ui, root: ShadowRoot, address: string, actions: PickActions) {
  let findings: Finding[] = [];
  let results: RetestResult[] = [];
  let removed: Finding | undefined;
  let editing = "";
  let part: Part;
  let isClearing = false;

  const hint = create("p", "name", HINT);
  const sessionButton = ui.button("Session (0)", () =>
    open(part === "session" ? undefined : "session"),
  );
  const retestButton = ui.button("Retest", () => open(part === "retest" ? undefined : "retest"));
  const move = ui.button("Move left", () => {
    const toLeft = element.dataset.side !== "left";
    element.dataset.side = toLeft ? "left" : "right";
    move.textContent = toLeft ? "Move right" : "Move left";
  });

  const sessionName = create("input", "field");
  sessionName.autocomplete = "off";
  const started = create("p", "hint");
  const includeAddress = createCheckbox(`Include page addresses, without parameters: ${address}`);
  const list = create("ol", "findings");
  const undo = ui.button("Undo remove", () => {
    if (removed) actions.saveFinding(removed);
    removed = undefined;
  });
  const clear = ui.button("Clear session", () => {
    if (isClearing) actions.clearSession();
    isClearing = !isClearing;
    render();
  });
  const sessionBody = create(
    "div",
    "body",
    create("label", "note-label", "Session name", sessionName),
    started,
    includeAddress.element,
    list,
    create("div", "buttons", undo, clear),
  );
  const format = createSelect("Session format", Object.keys(FORMATS));
  const copySession = ui.button(
    "Copy session",
    async () => {
      const text = FORMATS[format.value as Format](
        findings.map(({ report }) => report),
        sessionName.value.trim() || "Test session",
      );
      await copy(text, `Copied ${count(findings.length)} as ${format.value}`);
    },
    "button primary",
  );
  const sessionFooter = create("div", "footer", format, copySession);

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
      () => copy(retestToMarkdown(results), "Copied the retest result"),
      "button primary",
    ),
  );
  const retestBody = create(
    "div",
    "body",
    create("label", "note-label", "Paste an earlier report", pasted),
    create(
      "div",
      "buttons",
      ui.button("Check", () => actions.startRetest(pasted.value), "button primary"),
    ),
    warning,
    summary,
    resultList,
    resultButtons,
  );
  const status = create("p", "status");

  const element = create(
    "section",
    "panel pick-view",
    create("header", "header", hint, ui.button("Close", actions.close)),
    create("div", "bar", create("div", "buttons", sessionButton, retestButton, move), status),
    sessionBody,
    sessionFooter,
    retestBody,
  );
  element.ariaLabel = "Element Snitch";
  render();
  renderResults("");

  function open(next: Part) {
    part = next;
    isClearing = false;
    render();
    actions.partChanged();
  }

  function render() {
    sessionBody.hidden = sessionFooter.hidden = part !== "session";
    retestBody.hidden = part !== "retest";
    sessionButton.ariaExpanded = String(part === "session");
    retestButton.ariaExpanded = String(part === "retest");
    sessionButton.textContent = `Session (${findings.length})`;
    copySession.textContent = `Copy session (${findings.length})`;
    copySession.ariaDisabled = String(findings.length === 0);
    const [first] = findings;
    started.textContent = first?.report.time
      ? `${count(findings.length)}, started ${first.report.time}`
      : "No findings yet. Pick an element and choose Add to session.";
    undo.hidden = !removed;
    clear.hidden = findings.length === 0;
    clear.textContent = isClearing ? `Really clear ${count(findings.length)}?` : "Clear session";
    list.replaceChildren(...findings.map(createFinding));
  }

  function createFinding(finding: Finding) {
    const { report, id } = finding;
    const differences = comparisons(report).map(({ name, result }) => `${name}: ${result}`);
    const facts = [`${elementName(report)}, ${sizeOf(report.snapshot)}`, ...differences];
    const item = create("li", "", create("strong", "", titleOf(report)));
    item.append(create("p", "hint", facts.join(". ")));
    if (report.address) item.append(create("p", "hint", report.address));
    if (editing === id) {
      const field = create("textarea", "field note");
      field.ariaLabel = "Expected result";
      field.value = report.note;
      const save = ui.button("Save", () => {
        editing = "";
        actions.saveFinding({ id, report: { ...report, note: field.value.trim() } });
      });
      item.append(field, save);
      return item;
    }
    const edit = ui.button("Edit", () => {
      editing = id;
      render();
      list.querySelector("textarea")?.focus();
    });
    const remove = ui.button("Remove", () => {
      removed = finding;
      actions.removeFinding(finding);
    });
    item.append(create("div", "buttons", edit, remove));
    return item;
  }

  function renderResults(windowWarning: string) {
    warning.textContent = windowWarning;
    warning.hidden = windowWarning === "";
    summary.textContent = summarize(results);
    resultButtons.hidden = results.length === 0;
    const sorted = [...results].sort(
      (a, b) => OUTCOMES.indexOf(a.outcome) - OUTCOMES.indexOf(b.outcome),
    );
    resultList.replaceChildren(...sorted.map(createResult));
  }

  function createResult(result: RetestResult) {
    const { element: found, outcome, values, remarks, number } = result;
    const item = create(
      "li",
      "",
      create("strong", "", `${number}. ${outcome}: ${retestTitle(result)}`),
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
    item.append(
      create(
        "div",
        "buttons",
        ...(found ? [ui.button("Show", () => actions.showOnPage(found))] : []),
        ui.button(found ? "Wrong element? Pick it" : "Pick it", () =>
          actions.pickForRetest(result),
        ),
      ),
    );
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
    closeParts: () => open(undefined),

    /** Says what the next click is for. */
    setHint(text = HINT) {
      hint.textContent = text;
    },

    onInput() {
      actions.saveSession({
        name: sessionName.value.trim(),
        includeAddress: includeAddress.input.checked,
      });
    },

    showSession(session: Session, next: Finding[]) {
      findings = next;
      if (root.activeElement !== sessionName) sessionName.value = session.name;
      includeAddress.input.checked = session.includeAddress;
      // Leave a finding alone while the tester edits it.
      if (editing && root.activeElement?.closest("li")) return;
      render();
    },

    showResults(next: RetestResult[], windowWarning: string) {
      results = next;
      renderResults(windowWarning);
      say("", summarize(results));
    },
  };
}

const count = (number: number) => `${number} ${number === 1 ? "finding" : "findings"}`;
