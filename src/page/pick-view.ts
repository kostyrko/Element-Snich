import { copyText } from "./clipboard.ts";
import { create, createPicture } from "./elements.ts";
import { LOGO } from "./logo.ts";
import { comparisons, elementName, FORMATS, type Format, sizeOf, titleOf } from "./report.ts";
import {
  OUTCOMES,
  type RetestResult,
  retestTitle,
  retestToMarkdown,
  summarize,
} from "./retest-run.ts";
import type { Finding, Session } from "./session.ts";
import { createCheckbox, createMoveButton, createSelect, type Ui } from "./ui.ts";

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

  const hint = create("p", "name", HINT);
  const sessionButton = ui.button("Session (0)", () =>
    open(part === "session" ? undefined : "session"),
  );
  const retestButton = ui.button("Retest", () => open(part === "retest" ? undefined : "retest"));
  const move = createMoveButton(ui, () => element);

  const sessionName = create("input", "field");
  sessionName.autocomplete = "off";
  const started = create("p", "hint");
  const includeAddress = createCheckbox();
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
        findings.map(({ report }) => {
          if (includeAddress.input.checked) return report;
          const { address: _, ...withoutAddress } = report;
          return withoutAddress;
        }),
        sessionName.value.trim() || "Test session",
      );
      await copy(text, `Copied ${count(findings.length)} as ${format.value}`);
    },
    "primary",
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
  );
  const status = create("p", "status");

  const element = create(
    "section",
    "panel pick-view",
    create(
      "header",
      "header",
      createPicture("logo", 32, LOGO),
      hint,
      move.button,
      ui.iconButton("close", "Close", actions.close),
    ),
    create("div", "bar", status, create("div", "buttons", sessionButton, retestButton)),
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
    // The address can change while the page stays open.
    includeAddress.label.textContent = `Save the page address with new findings, and copy it. Without parameters: ${readAddress()}`;
    clear.hidden = findings.length === 0;
    clear.textContent = isClearing ? `Really clear ${count(findings.length)}?` : "Clear session";
    list.replaceChildren(...findings.map(createFinding));
  }

  function createFinding(finding: Finding, index: number) {
    const { report, id } = finding;
    const differences = comparisons(report).map(({ name, result }) => `${name}: ${result}`);
    const facts = [`${elementName(report)}, ${sizeOf(report.snapshot)}`, ...differences];
    const item = create("li", "", create("strong", "", titleOf(report)));
    item.append(create("p", "hint", facts.join(". ")));
    if (report.address && includeAddress.input.checked)
      item.append(create("p", "hint", report.address));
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
      item: { number },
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
    closeParts: () => open(undefined),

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
      if (draft && field instanceof HTMLTextAreaElement && list.contains(field)) {
        draft.note = field.value;
        return;
      }
      if (field !== sessionName && field !== includeAddress.input) return;
      actions.saveSession({
        name: sessionName.value.trim(),
        includeAddress: includeAddress.input.checked,
      });
    },

    showSession(session: Session, next: Finding[]) {
      findings = next;
      if (root.activeElement !== sessionName) sessionName.value = session.name;
      includeAddress.input.checked = session.includeAddress;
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
