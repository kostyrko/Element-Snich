import { create } from "./elements.ts";
import type { Choice } from "./expected-results.ts";
import {
  addEntry,
  type Body,
  delayOf,
  describeEntry,
  entriesOf,
  type FlowEntry,
  isFailed,
  MAX_ENTRIES,
  moveEntry,
  nameOfRequest,
  ONLY_LAST,
  OPENING,
  partsOf,
  textOfBody,
} from "./flow.ts";
import { canMock } from "./playwright.ts";
import {
  addStep,
  capitalize,
  mergeWithPrevious,
  NO_SCENARIO,
  openStep,
  type Scenario,
  type Step,
  withoutField,
} from "./scenario.ts";
import { SCENARIO_FORMATS } from "./scenario-formats.ts";
import { createCheckbox, createSelect, type Ui } from "./ui.ts";
import { VIDEO_HINT, type VideoActions } from "./video-part.ts";

export interface ScenarioActions extends VideoActions {
  /** Starts or stops taking steps from the page. */
  record: (isOn: boolean) => void;
  /** Lets the tester click what they expect to see. */
  pickExpected: () => void;
  saveScenario: (scenario: Scenario) => void;
  saveFlow: (flow: FlowEntry[]) => void;
  /** The tester starts with a new scenario, or deletes this one. */
  forgetProblems: () => void;
}

/** Records a scenario, then lets the tester edit it and take it along. */
export function createScenarioPart(
  ui: Ui,
  root: ShadowRoot,
  actions: ScenarioActions,
  copy: (text: string, message: string) => void,
  save: (text: string, name: string, type: string) => void,
) {
  let scenario = NO_SCENARIO;
  let flow: FlowEntry[] = [];
  /** Steps whose requests are shown, by their time. */
  const opened = new Set<number>();
  let isClearing = false;
  /** The tester picked an element and now says what they expect of it. */
  let isChoosing = false;
  let problems = 0;

  const intro = create(
    "p",
    "hint",
    "Use the page as you normally do. Each click and each filled field becomes a step. What you type is not kept. On another site or in a new tab, click the Element Snitch icon again.",
  );
  const start = ui.button("Start recording", (clicks) => record(true, clicks), "primary");
  const withRequests = createCheckbox("Record the page's requests to the server too");
  const withContents = createCheckbox("With what they send and receive");
  const privacy = create(
    "p",
    "hint",
    "Passwords, tokens and what you type are hidden. Cookies and headers aren't recorded. Read the rest before you share it.",
  );
  const withVideo = createCheckbox("Record a video of the tab too");
  const videoHint = create("p", "hint", `${VIDEO_HINT} It replaces an earlier video.`);
  const startBody = create(
    "div",
    "body",
    intro,
    create(
      "div",
      "",
      withRequests.element,
      withContents.element,
      privacy,
      withVideo.element,
      videoHint,
    ),
    create("div", "buttons", start),
    ui.help("scenario", "How test scenarios work"),
  );

  const stop = ui.button("Stop", (clicks) => record(false, clicks), "primary");
  const progress = create("p", "recording");
  const last = create("p", "hint");
  const addWhileRecording = ui.button("Add expected result", actions.pickExpected);
  const recordingBody = create(
    "div",
    "body",
    create("div", "", progress, last),
    create("div", "buttons", addWhileRecording, stop),
  );

  const expectedTitle = create("p", "hint");
  const expectedList = create("div", "menu");
  const expectedBody = create(
    "div",
    "body",
    create("div", "", create("h3", "group", "What should be true?"), expectedTitle),
    expectedList,
    create(
      "div",
      "buttons",
      ui.button("Cancel", () => cancelExpected()),
    ),
    ui.help("expected", "How expected results work"),
  );

  const name = create("input", "field");
  name.autocomplete = "off";
  const list = create("ol", "steps");
  const clear = ui.button(
    "Delete scenario",
    (clicks) => {
      // The second click of a double click must not confirm.
      if (isClearing && clicks > 1) return;
      if (isClearing) {
        changeFlow([]);
        actions.forgetProblems();
        opened.clear();
        change(NO_SCENARIO);
        start.focus();
      }
      isClearing = !isClearing;
      render();
    },
    "quiet",
  );
  const flowHint = create("p", "hint");
  const addExpected = ui.button("Add expected result", actions.pickExpected);
  const editBody = create(
    "div",
    "body",
    create("label", "note-label", "Scenario name", name),
    flowHint,
    list,
    create(
      "div",
      "buttons",
      ui.button("Add step", () => insert({ kind: "action", text: "", at: Date.now() })),
      addExpected,
      ui.button("Continue recording", (clicks) => record(true, clicks)),
      ui.button("Make a package", actions.openPackage),
      clear,
    ),
    ui.help("playwright", "How Playwright tests work"),
  );
  const format = createSelect("Scenario format", Object.keys(SCENARIO_FORMATS));
  const requestsOption = [...format.options].find(({ value }) => value === "Requests");
  const withMocks = createCheckbox("Use the recorded answers as mocks");
  const chosen = () => SCENARIO_FORMATS[format.value as keyof typeof SCENARIO_FORMATS];
  const write = () =>
    chosen().write(scenario, flow, withMocks.input.checked && !withMocks.element.hidden);
  const footer = create(
    "div",
    "footer",
    format,
    ui.button("Save file", () => save(write(), scenario.name || "scenario", chosen().extension)),
    ui.button("Copy", () => copy(write(), `Copied the scenario as ${chosen().spoken}`), "primary"),
  );
  const mocksRow = create("div", "mocks", withMocks.element);
  const element = create(
    "div",
    "scenario",
    startBody,
    recordingBody,
    expectedBody,
    editBody,
    mocksRow,
    footer,
  );
  render();

  function change(next: Scenario) {
    scenario = next;
    actions.saveScenario(scenario);
    render();
  }

  function changeFlow(next: FlowEntry[]) {
    flow = next;
    actions.saveFlow(flow);
  }

  /** `clicks` is 0 when the button was pressed with the keyboard. */
  function record(isOn: boolean, clicks = 1) {
    // The second click of a double click.
    if (clicks > 1) return;
    const isNew = isOn && scenario.steps.length === 0;
    if (isNew) actions.forgetProblems();
    // First, because Chrome only allows it right after the click.
    if (isNew && scenario.hasVideo) actions.startVideo();
    if (!isOn && scenario.hasVideo) actions.stopVideo();
    const startPath = isNew ? location.pathname : scenario.startPath;
    const startedBy = `${Date.now()}-${Math.random()}`;
    change({ ...scenario, startPath, isRecording: isOn, changedAt: Date.now(), startedBy });
    actions.record(isOn);
    if (clicks === 0) (isOn ? stop : scenario.steps.length > 0 ? name : start).focus();
  }

  /** Shows what can be expected of an element. */
  function chooseExpected(name: string, choices: Choice[], onChosen: (step: Step) => void) {
    isChoosing = true;
    expectedTitle.textContent = capitalize(name);
    expectedList.replaceChildren(
      ...choices.map(({ label, step }) =>
        ui.button(
          label,
          (clicks) => {
            // The second click of a double click.
            if (clicks > 1) return;
            isChoosing = false;
            render();
            onChosen(step);
            if (clicks === 0 && scenario.isRecording) addWhileRecording.focus();
          },
          "quiet",
        ),
      ),
    );
    render();
    expectedList.querySelector<HTMLElement>("button")?.focus();
  }

  /** Returns true when there was something to cancel. */
  function cancelExpected(): boolean {
    if (!isChoosing) return false;
    isChoosing = false;
    render();
    (scenario.isRecording ? addWhileRecording : addExpected).focus();
    return true;
  }

  /** Puts a step at the end, ready to be changed. */
  function insert(step: Step) {
    change({ ...scenario, steps: [...scenario.steps, step], changedAt: Date.now() });
    focusStep(scenario.steps.length - 1);
  }

  function focusStep(index: number) {
    list.querySelectorAll("textarea")[index]?.focus();
  }

  function render() {
    const { steps, isRecording } = scenario;
    expectedBody.hidden = !isChoosing;
    recordingBody.hidden = !isRecording || isChoosing;
    startBody.hidden = isRecording || steps.length > 0 || isChoosing;
    editBody.hidden = footer.hidden = isRecording || steps.length === 0 || isChoosing;
    if (steps.length === 0) isClearing = false;
    clear.textContent = isClearing ? `Really delete ${count(steps.length)}?` : "Delete scenario";
    renderProgress();
    if (root.activeElement !== name) name.value = scenario.name;
    withRequests.input.checked = scenario.requests !== undefined;
    withContents.input.checked = scenario.requests === "contents";
    withVideo.input.checked = scenario.hasVideo === true;
    videoHint.hidden = !scenario.hasVideo;
    withContents.element.hidden = privacy.hidden = !withRequests.input.checked;
    flowHint.textContent = `${FLOW_HINT}${flow.length >= MAX_ENTRIES ? ` ${ONLY_LAST}` : ""}`;
    flowHint.hidden = !flow.some(({ kind }) => kind === "request");
    if (requestsOption) requestsOption.hidden = requestsOption.disabled = flow.length === 0;
    if (flow.length === 0 && format.value === "Requests") format.selectedIndex = 0;
    withMocks.element.hidden = format.value !== "Playwright" || !canMock(flow);
    mocksRow.hidden = footer.hidden || withMocks.element.hidden;
    if (editBody.hidden) return;
    const { scrollTop } = editBody;
    let number = 1;
    const open = create("span", "", capitalize(openStep(scenario)));
    list.replaceChildren(
      create("li", "step", create("span", "step-label", "1."), open, createFlow(OPENING, 1)),
      ...steps.map((step, index) =>
        createItem(step, index, step.kind === "action" ? ++number : number),
      ),
    );
    editBody.scrollTop = scrollTop;
  }

  function renderProgress() {
    const { steps } = scenario;
    const found = problems > 0 ? `, ${problems} ${problems === 1 ? "problem" : "problems"}` : "";
    const requests = flow.filter(({ kind }) => kind === "request").length;
    const sent = requests > 0 ? `, ${countRequests(requests)}` : "";
    progress.textContent = `Recording: ${count(steps.length)}${sent}${found}`;
    last.textContent = steps.at(-1)?.text ?? "Use the page now.";
  }

  /** What followed a step: one line, and the rest when the tester opens it. */
  function createFlow(step: number, number: number) {
    const place = create("div", "flow");
    const entries = entriesOf(step, scenario.steps, flow);
    if (entries.length === 0) return place;
    const requests = entries.flatMap((entry) => (entry.kind === "request" ? [entry] : []));
    const failed = requests.filter(isFailed).length;
    const [first] = requests;
    const title =
      requests.length === 1 && first
        ? describeEntry(first)
        : requests.length > 1
          ? `${countRequests(requests.length)}${failed > 0 ? `, ${failed} failed` : ""}`
          : "What the page showed";
    const isOpen = opened.has(step);
    const toggle = ui.button(
      title,
      () => {
        if (isOpen) opened.delete(step);
        else opened.add(step);
        render();
        focusFlow(number);
      },
      failed > 0 ? "quiet flow-title bad" : "quiet flow-title",
    );
    toggle.ariaExpanded = String(isOpen);
    toggle.dataset.flow = String(number);
    toggle.ariaLabel = `Step ${number}: ${title}`;
    place.append(toggle);
    if (isOpen) place.append(...entries.map((entry) => createEntry(entry, step, number)));
    return place;
  }

  /** Without a jump: the list was made again, but the tester is still at the same place in it. */
  function focusFlow(number: number, entry = "") {
    const place = list.querySelector<HTMLElement>(`[data-entry="${CSS.escape(entry)}"] button`);
    const field = place ?? list.querySelector<HTMLElement>(`[data-flow="${number}"]`) ?? name;
    field.focus({ preventScroll: true });
    field.scrollIntoView({ block: "nearest" });
  }

  function createEntry(entry: FlowEntry, step: number, number: number) {
    const { steps } = scenario;
    const button = (label: string, run: () => void) => {
      const element = ui.button(
        label,
        () => {
          const ids = entriesOf(step, steps, flow).map(({ id }) => id);
          const next = ids[ids.indexOf(entry.id) + 1] ?? ids[ids.indexOf(entry.id) - 1];
          run();
          render();
          focusFlow(number, next);
        },
        "quiet",
      );
      element.ariaLabel = `${label}, ${entry.kind === "request" ? nameOfRequest(entry) : entry.text}`;
      return element;
    };
    const move = (by: 1 | -1) =>
      changeFlow(flow.map((old) => (old.id === entry.id ? moveEntry(old, by, steps) : old)));
    const canMove = (by: 1 | -1) => moveEntry(entry, by, steps) !== entry;
    const host =
      entry.kind === "request" && !entry.address.startsWith("/")
        ? hostOf(entry.address)
        : undefined;
    const isFromHost = (old: FlowEntry) => old.kind === "request" && hostOf(old.address) === host;
    const delay = delayOf(entry, steps);
    const element = create(
      "div",
      "flow-entry",
      create("p", isFailed(entry) ? "bad" : "", describeEntry(entry)),
      ...(delay ? [create("p", "hint", delay)] : []),
      ...partsOf(entry).map(([title, body]) =>
        create("div", "", create("p", "hint", title), create("pre", "long", pretty(body))),
      ),
      create(
        "div",
        "flow-buttons",
        ...(entry.kind === "change" && entry.actions
          ? [button("Use as expected result", () => useAsExpected(entry, step))]
          : []),
        ...(entry.kind === "request" && canMove(-1)
          ? [button(`Move to step ${number - 1}`, () => move(-1))]
          : []),
        ...(entry.kind === "request" && canMove(1)
          ? [button(`Move to step ${number + 1}`, () => move(1))]
          : []),
        button("Remove", () => changeFlow(flow.filter(({ id }) => id !== entry.id))),
        ...(host
          ? [
              button(`Remove all to ${host}`, () =>
                changeFlow(flow.filter((old) => !isFromHost(old))),
              ),
            ]
          : []),
      ),
    );
    element.dataset.entry = entry.id;
    return element;
  }

  /** Entries that the tester moved to a step go with it. */
  function joinWithPrevious(index: number) {
    const [from, to] = [scenario.steps[index]?.at, scenario.steps[index - 1]?.at];
    if (from !== undefined && to !== undefined && flow.some(({ step }) => step === from)) {
      changeFlow(flow.map((entry) => (entry.step === from ? { ...entry, step: to } : entry)));
    }
    return mergeWithPrevious(scenario.steps, index);
  }

  function useAsExpected({ id, text, actions }: FlowEntry & { kind: "change" }, step: number) {
    const { steps } = scenario;
    // After the results that the step already has.
    let index = steps.findIndex(({ kind, at }) => kind === "action" && at === step) + 1;
    while (steps[index]?.kind === "expected") index += 1;
    const expected: Step = { kind: "expected", text, ...(actions ? { actions } : {}) };
    changeFlow(flow.filter((entry) => entry.id !== id));
    change({ ...scenario, steps: steps.toSpliced(index, 0, expected) });
  }

  function createItem({ kind, text, at }: Step, index: number, number: number) {
    const isExpected = kind === "expected";
    const spoken = `${isExpected ? "expected result, " : ""}step ${number}`;
    const field = create("textarea", "field note");
    field.rows = 1;
    field.value = text;
    field.ariaLabel = capitalize(spoken);
    const { steps } = scenario;
    const button = (title: string, change: () => void) => {
      const element = ui.button(title, change, "quiet");
      element.ariaLabel = `${title}, ${spoken}`;
      return element;
    };
    const update = (next: Step[], focused: number) => {
      change({ ...scenario, steps: next });
      if (next.length > 0) focusStep(Math.max(0, Math.min(focused, next.length - 1)));
      else start.focus();
    };
    const previous = steps[index - 1];
    return create(
      "li",
      `step ${kind}`,
      create("span", "step-label", isExpected ? "Expected" : `${number}.`),
      field,
      create(
        "div",
        "buttons",
        ...(previous
          ? [
              button("Move up", () => {
                const next = [...scenario.steps];
                next.splice(index - 1, 0, ...next.splice(index, 1));
                update(next, index - 1);
              }),
            ]
          : []),
        ...(previous?.kind === kind
          ? [button("Join with previous", () => update(joinWithPrevious(index), index - 1))]
          : []),
        button("Remove", () => {
          // Its requests would look like those of the step before.
          const own = isExpected || at === undefined ? [] : entriesOf(at, steps, flow);
          if (own.length > 0) changeFlow(flow.filter((entry) => !own.includes(entry)));
          update(
            scenario.steps.filter((_, place) => place !== index),
            index,
          );
        }),
      ),
      ...(isExpected || at === undefined ? [] : [createFlow(at, number)]),
    );
  }

  return {
    element,
    insert,
    record,
    get: () => scenario,
    chooseExpected,
    cancelExpected,
    isChoosing: () => isChoosing,

    /** Shows what is stored, for example after the page was loaded again. */
    show(next: Scenario, nextFlow: FlowEntry[]) {
      const isSame = contentOf(next, nextFlow) === contentOf(scenario, flow);
      if (isSame) return;
      scenario = next;
      flow = nextFlow;
      render();
    },
    flow: () => flow,
    addEntry(entry: FlowEntry) {
      changeFlow(addEntry(flow, entry));
      renderProgress();
    },

    add(step: Step) {
      const { steps } = scenario;
      let at = step.at ?? Date.now();
      while (steps.some((other) => other.at === at)) at += 1;
      change({ ...scenario, steps: addStep(steps, { ...step, at }), changedAt: Date.now() });
    },

    showProblemCount(next: number) {
      problems = next;
      renderProgress();
    },

    focus: () => element.querySelector<HTMLElement>("button:not([hidden] *)")?.focus(),

    /** Returns true when the change was in this part. */
    onInput(field: Element | null): boolean {
      if (field === name) scenario = { ...scenario, name: name.value };
      else if (field instanceof HTMLTextAreaElement && list.contains(field)) {
        const index = [...list.querySelectorAll("textarea")].indexOf(field);
        const steps = scenario.steps.map((step, at) =>
          at === index ? { ...withoutField(step), text: field.value } : step,
        );
        scenario = { ...scenario, steps };
      } else if (field === withRequests.input || field === withContents.input) {
        const { requests: _, ...rest } = scenario;
        const requests = withContents.input.checked ? "contents" : "list";
        scenario = withRequests.input.checked ? { ...rest, requests } : rest;
        render();
      } else if (field === withVideo.input) {
        scenario = { ...scenario, hasVideo: withVideo.input.checked };
        render();
      } else {
        if (field === format) render();
        return field === format || field === withMocks.input;
      }
      actions.saveScenario(scenario);
      return true;
    },
  };
}

/** For comparing. Chrome's storage gives the same things back in another order. */
const contentOf = (scenario: Scenario, flow: FlowEntry[]) => {
  const { name, startPath, steps, isRecording, requests, hasVideo } = scenario;
  return JSON.stringify([
    [name, startPath, isRecording, requests, hasVideo],
    steps.map(({ kind, text }) => [kind, text]),
    flow.map((entry) => [entry.id, entry.step, describeEntry(entry)]),
  ]);
};

const FLOW_HINT =
  "Requests are matched to steps by time. Open them to check, and move the ones that are in the wrong place.";

const hostOf = (address: string) => URL.parse(address)?.host;

const countRequests = (number: number) => `${number} ${number === 1 ? "request" : "requests"}`;

/** JSON on several lines, unless a part of it is missing. */
const pretty = (body: Body) =>
  body.isJson && body.isWhole
    ? JSON.stringify(JSON.parse(body.text), undefined, 2)
    : textOfBody(body);

const count = (number: number) => `${number} ${number === 1 ? "step" : "steps"}`;
