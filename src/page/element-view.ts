import { copyText } from "./clipboard.ts";
import { create, createPicture } from "./elements.ts";
import { readExpected } from "./expected.ts";
import type { Step } from "./locator.ts";
import { LOGO } from "./logo.ts";
import {
  type Check,
  compare,
  type Expectation,
  FORMATS,
  type Format,
  line,
  passes,
  type Report,
  sizeOf,
  withAlpha,
} from "./report.ts";
import type { Difference } from "./similar.ts";
import type { Snapshot, ValueName } from "./snapshot.ts";
import { STATES, type StateName } from "./states.ts";
import { createCheckbox, createMoveButton, createSelect, type Ui } from "./ui.ts";

const GROUPS: [string, [ValueName, string][]][] = [
  [
    "Typography",
    [
      ["font-size", "Font size"],
      ["line-height", "Line height"],
      ["font-weight", "Font weight"],
      ["font-family", "Font"],
    ],
  ],
  [
    "Colour",
    [
      ["color", "Text"],
      ["background-color", "Background"],
    ],
  ],
  [
    "Size",
    [
      ["width", "Width"],
      ["height", "Height"],
    ],
  ],
  [
    "Spacing",
    [
      ["padding", "Padding"],
      ["margin", "Margin"],
    ],
  ],
  [
    "Border",
    [
      ["border-width", "Border width"],
      ["border-style", "Border style"],
      ["border-color", "Border colour"],
    ],
  ],
];

export type CheckName = "Similar" | "Accessibility" | "States";

export interface ElementActions {
  parent: () => void;
  child: () => void;
  refresh: () => void;
  pickAgain: () => void;
  close: () => void;
  addToSession: () => void;
  /** Runs a check, which then calls showResult. */
  check: (name: CheckName) => void;
  closeCheck: (name: CheckName) => void;
  /** An earlier result is open again. */
  reopenCheck: (name: CheckName) => void;
  showFocus: () => void;
  finishStates: () => void;
  pickColour: () => void;
  screenshot: () => void;
}

/** What the view needs to know about the picked element. The element itself stays outside. */
export interface Selection {
  snapshot: Snapshot;
  locator: Step[];
  /** What the tester typed for this element's values. The view keeps it up to date. */
  typed: Map<ValueName, string>;
  testId: string | undefined;
  text: string | undefined;
  notice: string;
  /** Values that changed when the pointer left the element. */
  hoverValues: ValueName[];
  lost: boolean;
  hasParent: boolean;
  hasChild: boolean;
}

function createSwatch(colour: string) {
  const swatch = create("span", "swatch");
  swatch.style.background = colour;
  return swatch;
}

/** The value in words, with a swatch in front of a single colour. */
function describeValue(name: ValueName, value: string) {
  const isColour = name.endsWith("color") && CSS.supports("color", value);
  return [...(isColour ? [createSwatch(value)] : []), withAlpha(value)];
}

/** The view is built once and then updated, so the tester keeps focus and typed text. */
export function createElementView(ui: Ui, root: ShadowRoot, actions: ElementActions) {
  let selection: Selection | undefined;
  let screenColour = "";
  let isCopied = false;

  const name = create("h2", "name");
  name.id = "name";
  const parent = ui.button("Parent", actions.parent);
  const child = ui.button("Back to child", actions.child);
  const refresh = ui.button("Refresh values", actions.refresh);
  const move = createMoveButton(ui, () => element);
  const notice = create("p", "notice");
  const note = create("textarea", "field note");
  note.rows = 2;

  const checks = {
    Similar: createCheck("Similar"),
    Accessibility: createCheck("Accessibility"),
    States: createCheck("States"),
  };
  const allChecks = Object.values(checks);

  const rows = new Map(
    GROUPS.flatMap(([, values]) => values).map(([key, label]) => [key, createRow(key, label)]),
  );
  const colour = create("span", "value");
  const colourRow = create(
    "div",
    "row",
    create("span", "label", "On screen"),
    colour,
    ui.button("Pick from screen", actions.pickColour, "wide quiet"),
  );
  // Chrome only offers it on secure pages.
  colourRow.hidden = !("EyeDropper" in globalThis);

  const text = createCheckbox();
  const testId = createCheckbox();
  const picture = create("div", "picture");
  const extras = create(
    "details",
    "",
    create("summary", "", "Add to report"),
    text.element,
    testId.element,
    ui.button("Take screenshot", actions.screenshot),
    picture,
  );
  const report = create("textarea", "field report");
  report.readOnly = true;
  report.ariaLabel = "Report preview";
  const preview = create("details", "", create("summary", "", "Preview report"), report);
  const format = createSelect("Format", Object.keys(FORMATS));
  const status = create("p", "status");
  const probe = create("div");
  probe.hidden = true;

  const element = create(
    "section",
    "panel element-view",
    create(
      "header",
      "header",
      createPicture("logo", 32, LOGO),
      name,
      ui.button("Pick again", actions.pickAgain),
      move.button,
      ui.iconButton("close", "Close", actions.close),
    ),
    create(
      "div",
      "body",
      create("div", "buttons", parent, child, refresh),
      create("label", "note-label", "Expected result", note),
      create(
        "section",
        "",
        create("h3", "group", "Check"),
        create("div", "buttons", ...allChecks.map(({ button }) => button)),
        ...allChecks.map(({ result }) => result),
      ),
      ...GROUPS.map(([title, values]) =>
        create(
          "section",
          "",
          create("h3", "group", title),
          ...values.flatMap(([key]) => rows.get(key)?.element ?? []),
          ...(title === "Colour" ? [colourRow] : []),
        ),
      ),
      extras,
      preview,
    ),
    // Outside the part that scrolls, so that it can't be missed. Below it, so that buttons don't
    // move away from the pointer when it appears.
    notice,
    create(
      "footer",
      "footer",
      // Above the buttons, so that they stay where they are when a message appears.
      status,
      format,
      ui.button("Add to session", actions.addToSession),
      ui.button("Copy report", copyReport, "primary"),
    ),
    probe,
  );
  element.setAttribute("aria-labelledby", name.id);
  element.hidden = true;

  const recordingButtons = [
    ui.button("Show focus", actions.showFocus),
    ui.button("Finish", actions.finishStates, "primary"),
  ];

  function createCheck(checkName: CheckName) {
    const button = ui.button(checkName, () => {
      const box = checks[checkName];
      if (!result.hidden) closeCheck(checkName);
      else if (box.check) reopenCheck(checkName);
      else actions.check(checkName);
    });
    button.ariaExpanded = "false";
    const lines = create("ul", "lines");
    const more = create("div", "buttons");
    const include = createCheckbox("Include in report");
    const result = create("div", "result-box", lines, more, include.element);
    result.hidden = true;
    return {
      name: checkName,
      button,
      lines,
      more,
      include,
      result,
      check: undefined as Check | undefined,
      differences: [] as Difference[],
    };
  }

  function reopenCheck(checkName: CheckName) {
    const { check, differences } = checks[checkName];
    if (!check) return;
    const again = checkName === "States" ? "Record again" : "Run again";
    openCheck(checkName, check.lines.map(line), [
      ...differences.map((difference) =>
        ui.button(`Expect ${difference.name} ${difference.common}`, () => {
          setExpected(difference.name, difference.common);
          ui.announce(`Expected ${difference.name} set to ${difference.common}`);
        }),
      ),
      ui.button(again, () => actions.check(checkName)),
    ]);
    checks[checkName].include.element.hidden = false;
    actions.reopenCheck(checkName);
  }

  function closeCheck(checkName: CheckName) {
    const { button, result } = checks[checkName];
    if (result.hidden) return;
    result.hidden = true;
    button.ariaExpanded = "false";
    actions.closeCheck(checkName);
  }

  function openCheck(checkName: CheckName, lines: string[], more: HTMLElement[]) {
    for (const other of allChecks) if (other.name !== checkName) closeCheck(other.name);
    const box = checks[checkName];
    box.lines.replaceChildren(...lines.map((entry) => create("li", "", entry)));
    // Leaves buttons that stay in place, because they can have focus.
    if (more.length === 0 || more.some((button, index) => button !== box.more.children[index])) {
      box.more.replaceChildren(...more);
    }
    box.include.element.hidden = true;
    box.result.hidden = false;
    box.button.ariaExpanded = "true";
  }

  function createRow(key: ValueName, label: string) {
    const value = create("span", "value");
    const input = create("input", "field");
    input.ariaLabel = `Expected ${label.toLowerCase()}`;
    input.autocomplete = "off";
    input.spellcheck = false;
    const result = create("span", "result");
    result.id = `result-${key}`;
    input.setAttribute("aria-describedby", result.id);
    const expectation = create("div", "expectation", create("span", "", "Expected"), input, result);
    expectation.hidden = true;

    const copy = ui.iconButton("copy", `Copy ${label.toLowerCase()}`, async () => {
      const copied = await copyText(selection?.snapshot.values[key] ?? "", root);
      if (!copied) document.getSelection()?.selectAllChildren(value);
      say(copied ? `Copied ${label.toLowerCase()}` : "Couldn't copy. The value is selected.");
    });
    const expect = ui.button(
      "Expect",
      () => {
        setExpected(key, expectation.hidden ? "" : undefined);
        if (!expectation.hidden) input.focus();
      },
      "quiet",
    );
    expect.ariaLabel = `Expect ${label.toLowerCase()}`;
    expect.ariaExpanded = "false";

    return {
      element: create(
        "div",
        "row",
        create("span", "label", label),
        value,
        copy,
        expect,
        expectation,
      ),
      value,
      input,
      result,
      expectation,
      expect,
    };
  }

  /** Fills in an expected value, or closes the field when there is none. */
  function setExpected(key: ValueName, expected: string | undefined) {
    const valueRow = rows.get(key);
    if (!valueRow) return;
    valueRow.input.value = expected ?? "";
    valueRow.expectation.hidden = expected === undefined;
    valueRow.expect.ariaExpanded = String(expected !== undefined);
    update();
  }

  /** Reads the fields, shows how the values compare, and writes the report again. */
  function update() {
    if (!selection) return;
    isCopied = false;
    for (const [key, { input, result }] of rows) {
      const typed = input.value.trim();
      if (typed) selection.typed.set(key, typed);
      else selection.typed.delete(key);
      const expectation = typed ? read(key, typed, selection) : undefined;
      const measured = selection.snapshot.values[key];
      result.classList.toggle("good", passes(compare(measured, expectation?.value)));
      result.textContent = expectation ? explain(measured, expectation) : "";
    }
    const current = toReport();
    if (current) report.value = FORMATS[format.value as Format]([current]);
  }

  /** A line height of 1.5 or a padding of 1em depends on the font size, so use the expected one. */
  function read(key: ValueName, text: string, { snapshot, typed }: Selection): Expectation {
    const fontSize = readExpected("font-size", typed.get("font-size") ?? "", snapshot, probe).value;
    if (key === "font-size" || !fontSize) return readExpected(key, text, snapshot, probe);
    const values = { ...snapshot.values, "font-size": fontSize };
    return readExpected(key, text, { ...snapshot, values }, probe);
  }

  function toReport(): Report | undefined {
    if (!selection) return undefined;
    const { snapshot, locator, typed, hoverValues } = selection;
    const expected: Report["expected"] = {};
    for (const [key, value] of typed) expected[key] = read(key, value, selection);
    return {
      snapshot,
      locator,
      hoverValues,
      expected,
      note: note.value.trim(),
      checks: allChecks.flatMap(({ check, include }) =>
        check && include.input.checked ? [check] : [],
      ),
      ...(testId.input.checked && selection.testId ? { testId: selection.testId } : {}),
      ...(text.input.checked && selection.text ? { text: selection.text } : {}),
      ...(screenColour ? { screenColour } : {}),
    };
  }

  function explain(measured: string, { typed, value }: Expectation) {
    if (value === undefined) return "Can't compare. It will be reported as typed.";
    const result = compare(measured, value);
    return value === typed ? result : `Read as ${value}. ${result}`;
  }

  async function copyReport() {
    update();
    if (await copyText(report.value, root)) {
      isCopied = true;
      const count = selection?.typed.size ?? 0;
      const values = count === 1 ? "1 expected value" : `${count} expected values`;
      say(`Copied as ${format.value}${count > 0 ? `, with ${values}` : ""}`);
      return;
    }
    preview.open = true;
    report.focus();
    report.select();
    say("Couldn't copy. The report is selected, so you can copy it yourself.");
  }

  function say(message: string, spoken = message) {
    ui.say(status, message, spoken);
  }

  function showSelection(next: Selection) {
    const isNewSnapshot = selection?.snapshot !== next.snapshot;
    selection = next;
    const { snapshot } = next;
    name.replaceChildren(`${snapshot.element} `, create("span", "size", sizeOf(snapshot)));
    notice.textContent = next.notice;
    notice.hidden = next.notice === "";
    parent.ariaDisabled = String(next.lost || !next.hasParent);
    child.ariaDisabled = String(next.lost || !next.hasChild);
    refresh.ariaDisabled = String(next.lost);
    move.update();
    if (!isNewSnapshot) return;

    for (const box of allChecks) {
      closeCheck(box.name);
      box.check = undefined;
      box.differences = [];
      box.button.textContent = box.name;
    }
    screenColour = "";
    colour.textContent = "";
    picture.replaceChildren();
    text.input.checked = false;
    text.element.hidden = next.text === undefined;
    text.label.textContent = `Include text "${next.text}"`;
    testId.input.checked = false;
    testId.element.hidden = next.testId === undefined;
    testId.label.textContent = `Include test ID "${next.testId}"`;
    for (const [key, valueRow] of rows) {
      valueRow.value.replaceChildren(...describeValue(key, snapshot.values[key]));
      valueRow.input.value = next.typed.get(key) ?? "";
      valueRow.expectation.hidden = valueRow.input.value === "";
      valueRow.expect.ariaExpanded = String(!valueRow.expectation.hidden);
    }
    update();
  }

  return {
    element,
    say,
    update,
    toReport,
    show: showSelection,

    /** After the text was saved in the session. */
    clearNote() {
      note.value = "";
      selection?.typed.clear();
    },

    /** A note that is already in a copied report doesn't belong to the next element. */
    clearCopiedNote() {
      if (isCopied) note.value = "";
    },

    hasNote: () => note.value.trim() !== "",
    hasUnsavedText: () =>
      !isCopied && (note.value.trim() !== "" || (selection?.typed.size ?? 0) > 0),

    showWaiting(checkName: CheckName) {
      say("");
      openCheck(checkName, ["Checking…"], []);
    },

    showResult(
      checkName: CheckName,
      check: Check,
      summary: string,
      differences: Difference[] = [],
    ) {
      const box = checks[checkName];
      // When the tester runs a check again, they have already decided about the report.
      if (!box.check) box.include.input.checked = true;
      box.check = check;
      box.differences = differences;
      // The buttons are replaced, so focus would get lost.
      const hadFocus = box.result.contains(root.activeElement);
      reopenCheck(checkName);
      if (hadFocus) box.button.focus();
      box.button.textContent = `${checkName}: ${summary}`;
      update();
      ui.announce(`${checkName}: ${summary}`);
    },

    showFailure(checkName: CheckName, message: string) {
      openCheck(checkName, [message], []);
      ui.announce(message);
    },

    /** The list ticks itself while the tester goes through the states. */
    showRecording(recorded: StateName[]) {
      const hints: Record<StateName, string> = {
        Normal: "move the pointer away from the element",
        Hover: "move the pointer over it",
        Focus: "choose Show focus, with the pointer away",
        Pressed: "press and hold the mouse button on it. The page won't get the click",
        Disabled: "only if the app can disable it",
      };
      openCheck(
        "States",
        [
          ...STATES.map((state) =>
            recorded.includes(state) ? `✓ ${state}: recorded` : `○ ${state}: ${hints[state]}`,
          ),
          "Esc cancels the recording.",
        ],
        recordingButtons,
      );
      ui.announce(recorded.length > 0 ? `${recorded.at(-1)} recorded` : "Recording states");
    },

    closeCheck,

    showColour(value: string) {
      screenColour = value;
      colour.replaceChildren(createSwatch(value), value);
      update();
    },

    showPicture(canvas: HTMLCanvasElement, copy: () => void, save: () => void) {
      canvas.className = "screenshot";
      canvas.role = "img";
      canvas.ariaLabel = "Screenshot of the element";
      picture.replaceChildren(
        canvas,
        create(
          "p",
          "hint",
          "It can show private data. It isn't part of the copied text or the session.",
        ),
        create("div", "buttons", ui.button("Copy image", copy), ui.button("Save image", save)),
      );
    },
  };
}
