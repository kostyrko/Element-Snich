import { copyText } from "./clipboard.ts";
import { create, createPicture } from "./elements.ts";
import { readExpected } from "./expected.ts";
import type { Step } from "./locator.ts";
import { LOGO } from "./logo.ts";
import {
  type Check,
  compare,
  type Expectation,
  line,
  passes,
  type Report,
  readable,
  sizeOf,
  toHex,
} from "./report.ts";
import { FORMATS, type Format } from "./report-formats.ts";
import type { Target } from "./scenario.ts";
import { currentAddress } from "./session.ts";
import type { Difference } from "./similar.ts";
import type { Snapshot, ValueName } from "./snapshot.ts";
import { STATES, type StateName } from "./states.ts";
import { createCheckbox, createMoveButton, createStepsChoice, type Topic, type Ui } from "./ui.ts";

/** In the order of the panel. The first ones are always shown, the others on request. */
const LABELS: [ValueName, string][] = [
  ["height", "Height"],
  ["font-size", "Font size"],
  ["color", "Text colour"],
  ["background-color", "Background"],
  ["width", "Width"],
  ["padding", "Padding"],
  ["margin", "Margin"],
  ["font-family", "Font"],
  ["font-weight", "Font weight"],
  ["line-height", "Line height"],
  ["border-width", "Border width"],
  ["border-style", "Border style"],
  ["border-color", "Border colour"],
];
const ALWAYS_SHOWN = LABELS.slice(0, 4).map(([name]) => name);

const CHECK_HINTS = {
  Problems: "Did the page report errors or failed requests?",
  Similar: "Is it different from others like it?",
  Accessibility: "Can people read it and press it?",
  States: "Does it change on hover, focus or press?",
};
const CHECK_TOPICS: Record<CheckName, Topic> = {
  Problems: "problems",
  Similar: "similar",
  Accessibility: "accessibility",
  States: "states",
};

const WRITE_PATH = "Write the page's path in it, or include the page address in More.";

const TABS = ["Values", "Checks", "More"] as const;
type Tab = (typeof TABS)[number];
const TAB_TOPICS: Record<Tab, Topic> = {
  Values: "expected-value",
  Checks: "similar",
  More: "more",
};

/** What the main button does. It remembers the last choice. */
const ADD = "Add to session";
export type Choice = Format | typeof ADD;
const CHOICES: Record<Choice, { menu: string; button: string }> = {
  "Bug ticket": { menu: "Copy as bug ticket", button: "Copy report" },
  Gherkin: { menu: "Copy as Gherkin", button: "Copy as Gherkin" },
  "Playwright test": { menu: "Copy as Playwright test", button: "Copy Playwright test" },
  JSON: { menu: "Copy as JSON", button: "Copy as JSON" },
  "Prompt for AI": { menu: "Copy as prompt for AI", button: "Copy AI prompt" },
  [ADD]: { menu: ADD, button: ADD },
};

export type CheckName = keyof typeof CHECK_HINTS;

export interface ElementActions {
  parent: () => void;
  child: () => void;
  refresh: () => void;
  pickAgain: () => void;
  close: () => void;
  openDocs: (topic: Topic) => void;
  addToSession: () => void;
  saveChoice: (choice: Choice) => void;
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
  target: Target;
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

/** The value as people write it, with a swatch in front of a single colour. */
function describeValue(name: ValueName, value: string) {
  const isColour = name.endsWith("color") && CSS.supports("color", value);
  return [...(isColour ? [createSwatch(value)] : []), readable(value)];
}

const count = (number: number, noun: string) =>
  number === 0 ? [] : [`${number} ${noun}${number === 1 ? "" : "s"}`];

/** The view is built once and then updated, so the tester keeps focus and typed text. */
export function createElementView(ui: Ui, root: ShadowRoot, actions: ElementActions) {
  let selection: Selection | undefined;
  let screenColour = "";
  let isCopied = false;
  let problemCount: number | undefined;
  let choice: Choice = "Bug ticket";
  let showsAll = false;
  let shownTab: Tab = "Values";

  const name = create("h2", "name");
  name.id = "name";
  const parent = ui.button("Parent", actions.parent);
  const child = ui.button("Back to child", actions.child);
  const refresh = ui.button("Refresh values", actions.refresh);
  const move = createMoveButton(ui, () => element);
  const noticeText = create("span");
  const notice = create("p", "notice", noticeText, refresh);
  const note = create("textarea", "field note");
  note.rows = 1;

  const checks = {
    Similar: createCheck("Similar"),
    Accessibility: createCheck("Accessibility"),
    States: createCheck("States"),
    Problems: createCheck("Problems"),
  };
  const allChecks = Object.values(checks);

  const rows = new Map(LABELS.map(([key, label]) => [key, createRow(key, label)]));
  const showAll = ui.button(
    "",
    () => {
      showsAll = !showsAll;
      showRows();
    },
    "quiet",
  );
  const colour = create("span");
  const colourRow = create(
    "div",
    "buttons more-buttons",
    ui.button("Pick colour from screen", actions.pickColour),
    colour,
  );
  // Chrome only offers it on secure pages.
  colourRow.hidden = !("EyeDropper" in globalThis);

  const text = createCheckbox();
  const testId = createCheckbox();
  const address = createCheckbox();
  const steps = createStepsChoice();
  const picture = create("div", "picture");
  const report = create("textarea", "field report");
  report.readOnly = true;
  report.ariaLabel = "Report preview";
  const preview = create("details", "", create("summary", "", "Preview report"), report);
  const status = create("p", "status");
  const probe = create("div");
  probe.hidden = true;

  const mainButton = ui.button("", () => run(choice), "primary");
  const menuButton = ui.iconButton("down", "More ways to copy", () =>
    openMenu(menuButton.ariaExpanded !== "true"),
  );
  menuButton.classList.replace("quiet", "primary");
  const choiceButtons = (Object.keys(CHOICES) as Choice[]).map((option) => ({
    option,
    button: ui.button(
      CHOICES[option].menu,
      () => {
        setChoice(option);
        actions.saveChoice(option);
        openMenu(false);
        mainButton.focus();
        run(option);
      },
      "quiet",
    ),
  }));
  const menu = create("div", "menu", ...choiceButtons.map(({ button }) => button));

  const parts: Record<Tab, HTMLElement> = {
    Values: create(
      "div",
      "part",
      create(
        "div",
        "values",
        create(
          "div",
          "columns",
          create("span"),
          create("span", "", "As is"),
          create("span", "", "To be"),
        ),
        ...[...rows.values()].map((valueRow) => valueRow.element),
        showAll,
      ),
      create("label", "note-label", "Expected result in words", note),
    ),
    Checks: create(
      "div",
      "part",
      ...allChecks.map(({ button, result }) => create("div", "", button, result)),
    ),
    More: create(
      "div",
      "part",
      create("div", "buttons", parent, child, move.button),
      create(
        "div",
        "",
        create("h3", "group", "Add to report"),
        text.element,
        testId.element,
        address.element,
        steps.element,
        colourRow,
      ),
      create("div", "", ui.button("Take screenshot", actions.screenshot), picture),
      preview,
    ),
  };
  const tabs = TABS.map((tab) => ({ tab, button: ui.button(tab, () => showTab(tab), "tab") }));

  const tabBar = create("div", "tabs", ...tabs.map(({ button }) => button));
  tabBar.role = "group";
  tabBar.ariaLabel = "Parts of the panel";

  const element = create(
    "section",
    "panel element-view",
    create(
      "header",
      "header",
      createPicture("logo", 32, LOGO),
      name,
      ui.button("Pick again", actions.pickAgain, "quiet"),
      ui.iconButton("help", "Help", () => actions.openDocs(TAB_TOPICS[shownTab])),
      ui.iconButton("close", "Close", actions.close),
    ),
    tabBar,
    create("div", "body", ...Object.values(parts)),
    // Outside the part that scrolls, so that it can't be missed. Below it, so that buttons don't
    // move away from the pointer when it appears.
    notice,
    create(
      "footer",
      "footer",
      // Above the buttons, so that they stay where they are when a message appears.
      status,
      menu,
      create("div", "split", mainButton, menuButton),
    ),
    probe,
  );
  element.setAttribute("aria-labelledby", name.id);
  element.hidden = true;

  const recordingButtons = [
    ui.button("Show focus", actions.showFocus),
    ui.button("Finish", actions.finishStates, "primary"),
  ];

  function showTab(tab: Tab) {
    shownTab = tab;
    for (const option of tabs) {
      parts[option.tab].hidden = option.tab !== tab;
      option.button.ariaPressed = String(option.tab === tab);
    }
    // Nobody can see the result now, so its marks on the page and a recording end too.
    if (tab !== "Checks") for (const box of allChecks) closeCheck(box.name);
  }

  /** The most used values, and those that the tester filled in. */
  function showRows() {
    for (const [key, { element: row, input }] of rows) {
      row.hidden = !showsAll && !ALWAYS_SHOWN.includes(key) && input.value === "";
    }
    showAll.textContent = showsAll ? "Show fewer" : `Show all ${LABELS.length} values`;
    showAll.ariaExpanded = String(showsAll);
  }

  function setChoice(next: Choice) {
    choice = next;
    mainButton.textContent = CHOICES[next].button;
    for (const { option, button } of choiceButtons) button.ariaCurrent = String(option === next);
    update();
  }

  function openMenu(isOpen: boolean) {
    menu.hidden = !isOpen;
    menuButton.ariaExpanded = String(isOpen);
    if (isOpen) choiceButtons.find(({ option }) => option === choice)?.button.focus();
  }

  function run(option: Choice) {
    if (option === ADD) actions.addToSession();
    else copyReport(option);
  }

  function createCheck(checkName: CheckName) {
    const label = create("span", "", checkName);
    const hint = create("span", "hint", CHECK_HINTS[checkName]);
    hint.ariaHidden = "true";
    const button = ui.button(checkName, () => {
      const box = checks[checkName];
      if (!result.hidden) closeCheck(checkName);
      else if (box.check) reopenCheck(checkName);
      else actions.check(checkName);
    });
    button.classList.add("card");
    button.ariaDescription = CHECK_HINTS[checkName];
    button.replaceChildren(label, hint);
    button.ariaExpanded = "false";
    const lines = create("ul", "lines");
    const more = create("div", "buttons");
    const include = createCheckbox("Include in report");
    const help = ui.help(CHECK_TOPICS[checkName], `How ${checkName} works`);
    const result = create("div", "result-box", lines, more, include.element, help);
    result.hidden = true;
    return {
      name: checkName,
      button,
      label,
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
        ui.button(`Expect ${difference.name} ${toHex(difference.common)}`, () => {
          setExpected(difference.name, toHex(difference.common));
          showTab("Values");
          rows.get(difference.name)?.input.focus();
          ui.announce(`Expected ${difference.name} set to ${toHex(difference.common)}`);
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
    const value = ui.button(
      "",
      async () => {
        const copied = await copyText(toHex(selection?.snapshot.values[key] ?? ""), root);
        if (!copied) document.getSelection()?.selectAllChildren(value);
        say(copied ? `Copied ${label.toLowerCase()}` : "Couldn't copy. The value is selected.");
      },
      "value",
    );
    value.title = "Copy";
    const input = create("input", "field");
    input.ariaLabel = `Expected ${label.toLowerCase()}`;
    input.autocomplete = "off";
    input.spellcheck = false;
    const result = create("span", "result");
    result.id = `result-${key}`;
    input.setAttribute("aria-describedby", result.id);
    const element = create("div", "row", create("span", "label", label), value, input, result);
    return { element, label, value, input, result };
  }

  function setExpected(key: ValueName, expected: string) {
    const valueRow = rows.get(key);
    if (!valueRow) return;
    valueRow.input.value = expected;
    showRows();
    update();
  }

  /** Reads the fields, shows how the values compare, and writes the report again. */
  function update() {
    if (!selection) return;
    // What was copied is no longer what the panel shows.
    if (isCopied) status.textContent = "";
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
    // The address can change while the page stays open.
    address.label.textContent = `Include page address, without parameters: ${currentAddress()}`;
    const current = toReport();
    if (current) report.value = FORMATS[choice === ADD ? "Bug ticket" : choice]([current]);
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
    const { snapshot, locator, target, typed, hoverValues } = selection;
    const expected: Report["expected"] = {};
    for (const [key, value] of typed) expected[key] = read(key, value, selection);
    return {
      snapshot,
      locator,
      target,
      hoverValues,
      expected,
      note: note.value.trim(),
      checks: allChecks.flatMap(({ check, include }) =>
        check && include.input.checked ? [check] : [],
      ),
      ...(testId.input.checked && selection.testId ? { testId: selection.testId } : {}),
      ...(text.input.checked && selection.text ? { text: selection.text } : {}),
      ...(address.input.checked ? { address: currentAddress() } : {}),
      ...(screenColour ? { screenColour } : {}),
      ...steps.chosen(),
    };
  }

  function explain(measured: string, { typed, value }: Expectation) {
    if (value === undefined) return "Can't compare. It will be reported as typed.";
    const result = compare(measured, value);
    return value === typed ? result : `Read as ${readable(value)}. ${result}`;
  }

  async function copyReport(format: Format) {
    update();
    if (await copyText(report.value, root)) {
      isCopied = true;
      const { expected = {}, checks = [] } = toReport() ?? {};
      const contents = [
        ...count(Object.keys(expected).length, "expected value"),
        ...count(checks.length, "check"),
      ];
      const copied = CHOICES[format].menu.replace("Copy", "Copied");
      const isWithoutPage =
        format === "Playwright test" && !address.input.checked && !steps.chosen();
      const missing = isWithoutPage ? `. ${WRITE_PATH}` : "";
      say([copied, contents.join(" and ")].filter(Boolean).join(", with ") + missing);
      return;
    }
    showTab("More");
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
    noticeText.textContent = next.notice;
    notice.hidden = next.notice === "";
    parent.ariaDisabled = String(next.lost || !next.hasParent);
    child.ariaDisabled = String(next.lost || !next.hasChild);
    refresh.hidden = next.lost;
    move.update();
    if (!isNewSnapshot) return;

    for (const box of allChecks) {
      closeCheck(box.name);
      box.check = undefined;
      box.differences = [];
      box.label.textContent = box.name;
    }
    screenColour = "";
    colour.textContent = "";
    picture.replaceChildren();
    text.input.checked = false;
    text.element.hidden = next.text === undefined;
    text.label.textContent = `Include text "${next.text}"`;
    testId.input.checked = false;
    address.input.checked = false;
    testId.element.hidden = next.testId === undefined;
    testId.label.textContent = `Include test ID "${next.testId}"`;
    for (const [key, valueRow] of rows) {
      const { value, input, label } = valueRow;
      value.replaceChildren(...describeValue(key, snapshot.values[key]));
      value.ariaLabel = `Copy ${label.toLowerCase()}, ${toHex(snapshot.values[key])}`;
      input.value = next.typed.get(key) ?? "";
    }
    showRows();
    showProblemCount();
    update();
  }

  function showProblemCount() {
    const { button, check, label } = checks.Problems;
    button.hidden = problemCount === undefined;
    if (!check) label.textContent = problemCount ? `Problems: ${problemCount}` : "Problems";
    const tab = tabs.find((option) => option.tab === "Checks")?.button;
    if (!tab) return;
    const badge = problemCount ? [create("span", "count", String(problemCount))] : [];
    tab.replaceChildren("Checks", ...badge);
    tab.ariaLabel = problemCount ? `Checks, ${problemCount} on the page to look at` : null;
  }

  /** The simple start, for every element that the tester picks. */
  function reset() {
    showsAll = false;
    showRows();
    showTab("Values");
    openMenu(false);
  }

  setChoice(choice);
  reset();
  showProblemCount();

  return {
    element,
    say,
    reset,
    update,
    setChoice(saved: unknown) {
      if (typeof saved === "string" && Object.hasOwn(CHOICES, saved)) setChoice(saved as Choice);
    },
    /** Returns false if there was nothing to close. */
    closeMenu() {
      if (menu.hidden) return false;
      openMenu(false);
      menuButton.focus();
      return true;
    },
    toReport,
    offerSteps: steps.offer,
    hasSteps: () => steps.chosen() !== undefined,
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
      box.check = { ...check, lines: check.lines.map(toHex) };
      box.differences = differences;
      // The buttons are replaced, so focus would get lost.
      const hadFocus = box.result.contains(root.activeElement);
      reopenCheck(checkName);
      if (hadFocus) box.button.focus();
      box.label.textContent = `${checkName}: ${summary}`;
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

    /** `undefined` when nothing is watched. */
    setProblemCount(next: number | undefined) {
      problemCount = next;
      showProblemCount();
    },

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
