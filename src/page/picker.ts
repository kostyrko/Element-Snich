import { checkAccessibility } from "./accessibility.ts";
import { copyText } from "./clipboard.ts";
import {
  coverageNotice,
  elementAt,
  isFrame,
  mountPointFor,
  parentOf,
  saveFile,
  textOf,
  uniqueTestId,
} from "./dom.ts";
import { type CheckName, createElementView, type Selection } from "./element-view.ts";
import { expectedChoices } from "./expected-results.ts";
import { createFlowRecorder } from "./flow-recorder.ts";
import { locate } from "./locator.ts";
import { targetToMeasure } from "./names.ts";
import { createOverlay } from "./overlay.ts";
import { createPickView } from "./pick-view.ts";
import { describeProblem } from "./problem-text.ts";
import { createProblemList, type Problem, reportProblem, watchedNames } from "./problems.ts";
import { type Recorded, type Report, sizeOf } from "./report.ts";
import { FORMATS } from "./report-formats.ts";
import { MAX_LENGTH, type NumberedItem, readRetestItems } from "./retest.ts";
import { findAgain, type RetestResult, retest, retestWarning } from "./retest-run.ts";
import { actionsOf, oneLine } from "./scenario.ts";
import { nextFrame, takeScreenshot, toBlob, WIDE_MARGIN } from "./screenshot.ts";
import {
  addFinding,
  clearSession,
  currentAddress,
  forgetProblems,
  type KeptProblem,
  readChoice,
  readFlow,
  readIntroSeen,
  readScenario,
  readSession,
  removeFinding,
  saveChoice,
  saveFinding,
  saveFlow,
  saveIntroSeen,
  saveScenario,
  saveSession,
} from "./session.ts";
import { compareWithSimilar } from "./similar.ts";
import { type Snapshot, settle, takeSnapshot, VALUE_NAMES, type ValueName } from "./snapshot.ts";
import { createStateRecorder, type StateRecorder } from "./states.ts";
import { createStepRecorder, isInFrame, stepForVisit } from "./step-recorder.ts";
import { remember, type Typed, withoutFieldValues, withoutTyped } from "./typed.ts";
import { createUi, type Topic } from "./ui.ts";

// "idle" from the spec is the closed inspector: no overlay and no listeners.
type State = Hover | Picked | Using;
interface Hover {
  name: "hover";
  target?: Element | undefined;
  /** The next click shows the inspector which element this result is about. */
  forRetest?: RetestResult;
  /** The next click says what the scenario expects. */
  forExpected?: boolean;
}
/** The page works as usual, because the tester is recording or editing a scenario. */
interface Using {
  name: "using";
}
interface Picked {
  name: "picked";
  target: Element;
  children: Element[];
  selection: Selection;
  recorder?: StateRecorder | undefined;
}

const PRESS_EVENTS = ["pointerdown", "mousedown", "pointerup", "mouseup", "click"];
const TOUCH_EVENTS = ["touchstart", "touchend"];

// Page shortcuts, focus traps and "click outside" handlers must not react to our panel.
const PRIVATE_EVENTS = [
  ...PRESS_EVENTS,
  ...["dblclick", "auxclick", "contextmenu", "wheel", "touchmove"],
  ...TOUCH_EVENTS,
  ...["keydown", "keypress", "keyup", "beforeinput", "input", "copy", "cut", "paste"],
  ...["compositionstart", "compositionupdate", "compositionend"],
  ...["focus", "blur", "focusin", "focusout"],
];

const LOST =
  "This element is no longer on the page. The page may have replaced it. " +
  "These values are from when you picked it.";
const CHANGED = "The page has changed since you picked this.";
const HOVERED = "Measured in its hover state.";
const PANEL_SPACE = 392;
const CHECK_EVERY_MS = 200;
const SAME_PLACE = 8;
// Kept from the page while states are recorded, along with presses.
const RECORDING_EVENTS = ["dblclick", "auxclick", "contextmenu", "keydown", "keypress", "keyup"];

/** Opens the inspector and returns a function that removes every trace of it. */
export function openPicker(onClose: () => void): () => void {
  let state: State = { name: "hover" };
  // The kind of pointer whose press picked an element, until that press is over.
  let press: string | undefined;
  /** The last press in our panel. */
  let pressed: { origin: Element; event: PointerEvent } | undefined;
  let checkedAt = 0;
  let frame = 0;
  let isPickingColour = false;
  let hasWarnedBeforeClosing = false;
  let isSaving = false;
  let isWatching = false;
  /** Done when the picked element is measured without the press that picked it. */
  let released = Promise.resolve();
  /** Tells problems of this page from the same ones on another page. */
  const pageId = crypto.randomUUID();
  /** Problems on their way to the background script. */
  const waiting = new Map<string, KeptProblem>();
  let outliers: Element[] = [];
  // Grows when a check starts or is closed, so that a late result can be ignored.
  let checkRun = 0;
  let retestRun = 0;
  let retestItems: NumberedItem[] = [];
  let retestSkipped = 0;
  /** Elements that the tester picked for a finding, by its number. */
  let retestPicks = new Map<number, Element>();
  let retestResults: RetestResult[] = [];
  const typedFor = new WeakMap<Element, Map<ValueName, string>>();
  const listeners = new AbortController();

  const overlay = createOverlay();
  const { host, root } = overlay;
  const openDocs = (topic: Topic) =>
    chrome.runtime.sendMessage({ type: "open-docs", topic }).catch(() => {});
  const ui = createUi(openDocs);
  const elementView = createElementView(ui, root, {
    parent,
    child,
    refresh,
    pickAgain,
    close,
    addToSession,
    // If it can't be saved, the button only forgets it.
    saveChoice: (choice) => saveChoice(choice).catch(() => {}),
    check,
    closeCheck,
    reopenCheck,
    showFocus,
    finishStates,
    pickColour,
    screenshot,
    openDocs,
  });
  const pickView = createPickView(ui, root, currentAddress, {
    close,
    saveSession: (session) => store(saveSession(session)),
    saveFinding: (finding) => store(saveFinding(finding)),
    removeFinding: ({ id }) => store(removeFinding(id)),
    clearSession: () => store(clearSession().then(tidyPictures)),
    forgetProblems: () => store(forgetProblems()),
    startVideo: () => askForVideo("start-video"),
    stopVideo: () => askForVideo("stop-video"),
    deleteVideo: () => askForVideo("delete-video"),
    openDocs,
    hideIntro: () => saveIntroSeen().catch(() => {}),
    openPackage: () => chrome.runtime.sendMessage({ type: "open-package" }).catch(() => {}),
    startRetest,
    retestAgain,
    pickForRetest,
    showOnPage: (element) => element.scrollIntoView({ block: "center", behavior: "instant" }),
    partChanged: markRetest,
    copyProblem,
    addProblem,
    reloadAndWatch,
    chooseScenario,
    record,
    pickExpected,
    saveScenario: (scenario) => store(saveScenario(scenario)),
    saveFlow: (flow) => store(saveFlow(flow)),
  });
  const { scenario } = pickView;
  const flowRecorder = createFlowRecorder(scenario.addEntry);
  const recordStep = createStepRecorder((step) => {
    flowRecorder.onStep(step);
    scenario.add(step);
  }, keepTyped);
  const problemList = createProblemList(showProblems, keepProblem);
  root.append(pickView.element, elementView.element, ui.live);

  const options = { capture: true, signal: listeners.signal };
  for (const type of PRIVATE_EVENTS) window.addEventListener(type, onEvent, options);
  // A frame only sends pointerover, when the pointer enters it.
  for (const type of ["pointermove", "pointerover"] as const) {
    window.addEventListener(type, onMove, { ...options, passive: true });
  }
  chrome.storage.local.onChanged.addListener(showSession);
  chrome.storage.local.onChanged.addListener(syncScenario);
  window.addEventListener("popstate", (event) => isRecording() && recordStep(event), options);
  window.addEventListener("pagehide", onPageHide, { signal: listeners.signal });
  window.addEventListener("pageshow", onPageShow, { signal: listeners.signal });
  pickView.showPurpose(false);
  showSession();
  showScenario().catch(() => {});
  readChoice().then(elementView.setChoice, () => {});
  readIntroSeen().then(pickView.showIntro, () => {});

  // Keys pressed in a focused frame never get here, so Esc wouldn't work.
  const focused = document.activeElement;
  if (focused instanceof HTMLElement && isFrame(focused)) focused.blur();
  draw();

  // ---- Events

  /** Events in our panel are handled here and stop here. The rest is either picking or the page's. */
  function onEvent(event: Event) {
    const origin = originInOverlay(event);
    const isOurs = origin !== undefined && origin !== overlay.outline;
    const movesFocusToUs =
      (event.type === "blur" || event.type === "focusout") &&
      (event as FocusEvent).relatedTarget === host;
    if (isOurs || movesFocusToUs) event.stopImmediatePropagation();

    const { type } = event;
    // The press that picked the expected result isn't a step.
    if (!isOurs && !press && isRecording() && !scenario.isChoosing()) {
      recordStep(event);
      if (type === "blur") setTimeout(noticeFrame);
    }
    if (type === "keydown") onKey(event as KeyboardEvent, isOurs);
    if (type === "input" && isOurs) onInput();
    else if (press && TOUCH_EVENTS.includes(type)) event.stopImmediatePropagation();
    else if (PRESS_EVENTS.includes(type)) {
      if (type === "pointerdown") {
        endPress();
        pressed = isOurs ? { origin, event: event as PointerEvent } : undefined;
      }
      // The panel can appear under the finger that picks an element. That tap isn't meant for it.
      if (!isKeyboardClick(event) && (press || !isOurs)) onPress(event as PointerEvent);
      else if (type === "click" && isOurs && event.isTrusted) {
        ui.click(pressedOrigin(event as MouseEvent, origin), (event as MouseEvent).detail);
      } else if (!isOurs) keepFromPageWhileRecording(event);
    } else if (RECORDING_EVENTS.includes(type)) keepFromPageWhileRecording(event);
  }

  /** Focus can move things in the panel between press and release. The press says what was meant. */
  function pressedOrigin({ detail, clientX, clientY }: MouseEvent, origin: Element): Element {
    if (detail === 0 || !pressed) return origin;
    const { event } = pressed;
    const isStill = Math.hypot(event.clientX - clientX, event.clientY - clientY) < SAME_PLACE;
    return isStill && pressed.origin.isConnected ? pressed.origin : origin;
  }

  /**
   * The element of ours that an event is about. The shadow root is closed, so the event itself only
   * names the host.
   */
  function originInOverlay(event: Event): Element | undefined {
    if (!event.composedPath().includes(host)) return undefined;
    const isPointer = event instanceof MouseEvent && !isKeyboardClick(event);
    const found = isPointer
      ? root.elementFromPoint(event.clientX, event.clientY)
      : root.activeElement;
    return found ?? host;
  }

  function onInput() {
    hasWarnedBeforeClosing = false;
    if (state.name === "picked") elementView.update();
    else pickView.onInput();
  }

  function onMove(event: PointerEvent) {
    if (state.name !== "hover") return;
    const target = targetOf(event);
    if (target !== state.target) overlay.coverFrame(false);
    state.target = target;
  }

  // The element is picked on pointerdown, because a disabled button never gets a click.
  // The rest of that one press is then kept from the page. Later presses work as usual.
  function onPress(event: PointerEvent) {
    if (event.button !== 0 || !event.isTrusted) {
      keepFromPageWhileRecording(event);
      return;
    }
    if (event.type === "pointerdown" && state.name === "hover") {
      const target = targetOf(event);
      if (target) {
        press = event.pointerType;
        if (state.forRetest) finishPickForRetest(state.forRetest, target);
        else if (state.forExpected) finishPickExpected(target);
        else pick(target);
        overlay.coverFrame(isFrame(target));
      }
    }
    if (!press) {
      keepFromPageWhileRecording(event);
      return;
    }
    // Cancelling pointerdown would drop mousedown, which is the event that moves focus.
    if (event.type !== "pointerdown") event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === "click") endPress();
    // With a mouse, a click comes right after pointerup or not at all. With touch it comes later.
    if (event.type === "pointerup" && press === "mouse") setTimeout(endPress);
  }

  function endPress() {
    const wasPressed = press !== undefined;
    press = undefined;
    if (state.name !== "picked") return;
    overlay.coverFrame(false);
    if (wasPressed) released = measureReleased(state);
  }

  /** The press that picked the element can change how it looks, so its values are read again. */
  async function measureReleased({ target, selection: { snapshot } }: Picked) {
    await settle(target);
    if (state.name !== "picked" || state.selection.snapshot !== snapshot || isLost()) return;
    const released = takeSnapshot(target);
    // When the pointer has already left, the element can be on its way back to its normal look.
    if (released.hovered !== snapshot.hovered || isSame(released, snapshot)) return;
    state.selection = { ...state.selection, snapshot: released, notice: coverageNotice(target) };
    elementView.show(state.selection);
  }

  /** The tester presses the element to see its pressed state. It must not send or delete anything. */
  function keepFromPageWhileRecording(event: Event) {
    // The tester says what is true of the page as it is now. This also stops a second click.
    if (scenario.isChoosing() && !event.composedPath().includes(host)) {
      if (event.type !== "pointerdown") event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (state.name !== "picked" || !state.recorder) return;
    if (event instanceof KeyboardEvent && event.key === "Tab") return;
    if (!event.composedPath().includes(state.target)) return;
    if (event.type !== "pointerdown") event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKey(event: KeyboardEvent, isOurs: boolean) {
    if (event.isComposing || !event.isTrusted) return;
    // Esc belongs to the page now.
    if (!isOurs && state.name === "using" && !scenario.isChoosing()) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopImmediatePropagation();
      // A key that is held down counts once. Closing during a press would let its click through.
      if (!event.repeat && press !== "mouse" && !isPickingColour) onEscape();
      return;
    }
    const isInField = isOurs && isTextField(root.activeElement);
    if (state.name !== "picked" || !event.altKey || isInField) return;
    const move = { ArrowUp: parent, ArrowDown: child }[event.key];
    if (!move) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    move();
  }

  /** Cancels a step first, then leaves a field, then closes. */
  function onEscape() {
    if (scenario.cancelExpected()) return;
    if (state.name === "picked" && state.recorder) {
      elementView.closeCheck("States");
      return;
    }
    if (state.name === "hover" && state.forRetest) {
      state = { name: "hover" };
      pickView.setHint();
      return;
    }
    if (state.name === "hover" && state.forExpected) {
      usePage();
      return;
    }
    if (isRecording()) {
      (root.activeElement as HTMLElement | null)?.blur();
      return;
    }
    if (state.name === "picked" && elementView.closeMenu()) return;
    const field = root.activeElement;
    const isTyping = isTextField(field) && field.value !== "";
    const view = state.name === "picked" ? elementView : pickView;
    const isUnsaved = view.hasUnsavedText();
    if (isTyping || (isUnsaved && !hasWarnedBeforeClosing)) {
      if (isTyping) field.blur();
      hasWarnedBeforeClosing = true;
      view.say(`Press Esc again to close.${isUnsaved ? " Your text will be lost." : ""}`);
      return;
    }
    keepEscapeFromPageUntilReleased();
    close();
  }

  // ---- Picking

  function pick(target: Element) {
    overlay.mount(mountPointFor(target));
    overlay.hideHover();
    overlay.setMarks([]);
    const { left, right } = target.getBoundingClientRect();
    const isUnderRight = right > innerWidth - PANEL_SPACE;
    elementView.element.dataset.side = isUnderRight && left > PANEL_SPACE ? "left" : "right";
    const message = [
      elementView.hasNote() ? "Expected result kept from the previous element." : "",
      elementView.hasSteps()
        ? "The ticket has your recorded steps. You can leave them out in More."
        : "",
    ]
      .filter(Boolean)
      .join(" ");
    elementView.reset();
    select(target, [], message);
    pickView.closeParts();
    pickView.element.hidden = true;
    elementView.element.hidden = false;
  }

  /** Measures an element and shows it in the panel. `children` is the way back down. */
  function select(target: Element, children: Element[], message = "") {
    const typed = typedFor.get(target) ?? new Map<ValueName, string>();
    typedFor.set(target, typed);
    const snapshot = takeSnapshot(target);
    const selection: Selection = {
      snapshot,
      locator: locate(target),
      typed,
      testId: uniqueTestId(target),
      target: targetToMeasure(target),
      text: textOf(target),
      notice: coverageNotice(target),
      hoverValues: [],
      lost: false,
      hasParent: parentOf(target) !== undefined,
      hasChild: children.length > 0,
    };
    state = { name: "picked", target, children, selection };
    hasWarnedBeforeClosing = false;
    overlay.drawOutline(target);
    elementView.show(selection);
    elementView.say(message, `${snapshot.element} picked, ${sizeOf(snapshot)}. ${message}`);
    checkedAt = performance.now();
  }

  function parent() {
    if (state.name !== "picked" || isLost()) return;
    const next = parentOf(state.target);
    if (next) select(next, [state.target, ...state.children]);
  }

  function child() {
    if (state.name !== "picked" || isLost()) return;
    const [next, ...rest] = state.children;
    if (next?.isConnected) select(next, rest);
    else if (next) select(state.target, [], "The child is no longer on the page");
  }

  function refresh() {
    if (state.name !== "picked" || isLost()) return;
    select(state.target, state.children, "Values refreshed");
  }

  function pickAgain() {
    state = { name: "hover" };
    overlay.hideOutline();
    overlay.setMarks([]);
    elementView.element.hidden = true;
    pickView.element.hidden = false;
    pickView.setHint();
    pickView.say("");
    pickView.focus();
    elementView.clearCopiedNote();
  }

  // ---- Drawing

  /** Runs in every frame while the inspector is open. */
  function draw(now = performance.now()) {
    frame = requestAnimationFrame(draw);
    if (state.name === "hover") drawHover(state.target);
    if (state.name === "picked") drawPicked(state, now);
    keepPanelUsable();
    overlay.drawMarks();
  }

  function drawHover(target: Element | undefined) {
    if (!target?.isConnected) {
      overlay.hideOutline();
      return;
    }
    overlay.mount(mountPointFor(target));
    overlay.showHover(target, takeSnapshot(target));
    overlay.coverFrame(isFrame(target));
  }

  /** Keeps the outline on the element and notices when something changes. */
  function drawPicked(picked: Picked, now: number) {
    if (isLost()) return;
    overlay.drawOutline(picked.target);
    if (picked.recorder) {
      if (!picked.recorder.update(now)) return;
      const recorded = picked.recorder.recorded();
      elementView.showRecording(recorded);
      // Otherwise the focus ring would also be in the states that follow.
      if (recorded.at(-1) === "Focus") (picked.target as HTMLElement).blur();
    } else if (now - checkedAt > CHECK_EVERY_MS) {
      checkedAt = now;
      noticeChange(picked);
    }
  }

  function keepPanelUsable() {
    // A closed dialog takes everything in it along, including the panel.
    if (!host.checkVisibility()) overlay.mount(document.documentElement);
    // A modal dialog that opens later makes the panel inert, so the point under it hits the dialog.
    const panel = state.name === "picked" ? elementView.element : pickView.element;
    const { x, y, width, height } = panel.getBoundingClientRect();
    const top = elementAt(x + width / 2, y + height / 2);
    const mountPoint = top && top !== host ? mountPointFor(top) : undefined;
    if (mountPoint?.matches(":modal")) overlay.mount(mountPoint);
  }

  /** Says that the values are old, but leaves it to the tester to read them again. */
  function noticeChange(picked: Picked) {
    const { selection, target } = picked;
    const { hovered, values } = selection.snapshot;
    if (selection.hoverValues.length > 0 || selection.notice === CHANGED) return;
    const now = takeSnapshot(target);
    if (isSame(now, selection.snapshot)) return;
    const isHover = hovered && !now.hovered;
    picked.selection = {
      ...selection,
      notice: selection.notice || (isHover ? HOVERED : CHANGED),
      hoverValues: isHover ? VALUE_NAMES.filter((name) => now.values[name] !== values[name]) : [],
    };
    elementView.show(picked.selection);
  }

  /** A copy that the app puts in place is never measured on its own. That is up to the tester. */
  function isLost(): boolean {
    if (state.name !== "picked") return false;
    if (state.selection.lost) return true;
    if (state.target.isConnected) return false;
    state.selection = { ...state.selection, lost: true, notice: LOST };
    overlay.hideOutline();
    if (state.recorder) elementView.closeCheck("States");
    elementView.show(state.selection);
    elementView.say("", LOST);
    return true;
  }

  /** The element under the pointer, or undefined over the inspector's own interface. */
  function targetOf(event: PointerEvent): Element | undefined {
    const path = event.composedPath();
    if (!path.includes(host)) return path.find((item) => item instanceof Element);
    // The outline only takes the pointer when it covers a frame.
    return originInOverlay(event) === overlay.outline
      ? elementAt(event.clientX, event.clientY, host)
      : undefined;
  }

  // ---- Checks

  async function check(name: CheckName) {
    await released;
    if (state.name !== "picked") return;
    if (isLost()) {
      elementView.showFailure(name, "This element is no longer on the page.");
      return;
    }
    const { target, selection } = state;
    if (name === "States") {
      state.recorder = createStateRecorder(target);
      elementView.showRecording([]);
      return;
    }
    if (name === "Problems") {
      const problems = problemList.all().filter(isSerious);
      const lines = problems.length > 0 ? problems.map(describeProblem) : ["None so far."];
      elementView.showResult(name, { title: "Problems on the page", lines }, `${problems.length}`);
      return;
    }
    elementView.showWaiting(name);
    checkRun += 1;
    const run = checkRun;
    const isStillPicked = () =>
      run === checkRun &&
      state.name === "picked" &&
      state.selection.snapshot === selection.snapshot;
    try {
      if (name === "Similar") {
        const { check: result, differences, ...others } = await compareWithSimilar(target);
        if (!isStillPicked()) return;
        outliers = others.outliers;
        const count = differences.length;
        elementView.showResult(
          name,
          result,
          `${count} ${count === 1 ? "difference" : "differences"}`,
          differences,
        );
      } else {
        const { check: result, summary } = await checkAccessibility(target, host);
        if (isStillPicked()) elementView.showResult(name, result, summary);
      }
    } catch {
      if (isStillPicked()) elementView.showFailure(name, "The check didn't work on this page.");
    }
  }

  function closeCheck(name: CheckName) {
    checkRun += 1;
    if (name === "Similar") overlay.setMarks([]);
    if (name === "States" && state.name === "picked" && state.recorder) {
      state.recorder = undefined;
      elementView.say("Recording cancelled");
    }
  }

  function reopenCheck(name: CheckName) {
    if (name === "Similar") {
      overlay.setMarks(outliers.map((element) => ({ element, label: "differs" })));
    }
  }

  function showFocus() {
    if (state.name !== "picked") return;
    const { target } = state;
    if (target instanceof HTMLElement) {
      target.focus({ focusVisible: true, preventScroll: true } as FocusOptions);
    }
    if (!target.matches(":focus")) elementView.say("This element can't take keyboard focus");
  }

  function finishStates() {
    if (state.name !== "picked" || !state.recorder) return;
    const { recorder } = state;
    state.recorder = undefined;
    // Leaves the element as it was found.
    if (document.activeElement === recorder.target) (recorder.target as HTMLElement).blur();
    elementView.showResult("States", recorder.toCheck(), `${recorder.recorded().length} recorded`);
  }

  async function pickColour() {
    if (state.name !== "picked") return;
    const { snapshot } = state.selection;
    isPickingColour = true;
    // The panel and the outline would cover colours.
    host.toggleAttribute("data-hidden", true);
    try {
      const { sRGBHex } = await new EyeDropper().open();
      if (state.name === "picked" && state.selection.snapshot === snapshot) {
        elementView.showColour(sRGBHex);
      }
    } catch {
      elementView.say("No colour was picked");
    } finally {
      host.removeAttribute("data-hidden");
      isPickingColour = false;
    }
  }

  async function screenshot() {
    if (state.name !== "picked" || isLost()) return;
    const { target, selection } = state;
    try {
      const canvas = await takeScreenshot(target, host);
      if (state.name !== "picked" || state.selection.snapshot !== selection.snapshot) return;
      elementView.showPicture(
        canvas,
        async () => {
          try {
            const image = new ClipboardItem({ "image/png": toBlob(canvas) });
            await navigator.clipboard.write([image]);
            elementView.say("Copied the image");
          } catch {
            elementView.say("Couldn't copy the image. Save it instead.");
          }
        },
        async () => saveFile(await toBlob(canvas), `element-${selection.snapshot.element}.png`),
      );
    } catch {
      elementView.say("Couldn't take a screenshot. Click the extension's icon and try again.");
    }
  }

  // ---- Session

  async function showSession() {
    try {
      const { session, findings, video } = await readSession();
      isWatching = watchedNames(session.watch).length > 0;
      pickView.showSession(session, findings, video);
      if (!(await problemList.watch(session.watch))) {
        pickView.say("Chrome didn't allow watching here. Click the Element Snitch icon again.");
      }
      showProblems(problemList.all());
    } catch {
      pickView.say("Couldn't read the session. Reload the page and try again.");
    }
  }

  async function store(change: Promise<unknown>) {
    try {
      await change;
    } catch {
      pickView.say("Couldn't save the change. Reload the page and try again.");
    }
  }

  async function addToSession() {
    const report = elementView.toReport();
    // A double click, or a key that is held down, must not save it twice.
    if (!report || isSaving) return;
    const target = state.name === "picked" && !isLost() ? state.target : undefined;
    const message = await addReport(report, target);
    if (!message) {
      elementView.say("Couldn't save it. Copy the report instead.");
      return;
    }
    // Only now, so that nothing is lost when saving fails.
    elementView.clearNote();
    pickAgain();
    pickView.say(`${message} Pick the next element, or press Esc to use the page.`);
  }

  /** Returns what to tell the tester, or undefined if it wasn't saved. */
  async function addReport(report: Report, target?: Element): Promise<string | undefined> {
    isSaving = true;
    try {
      const { session, findings } = await readSession();
      const address = session.includeAddress ? currentAddress() : report.address;
      const time = new Date().toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
      const { id } = await addFinding({
        ...report,
        time,
        ...(address ? { address } : {}),
        ...(report.address ? { keepAddress: true } : {}),
      });
      const isSaved = `Saved as finding ${findings.length + 1}${address ? ` with the address ${address}` : ""}.`;
      const isMissing = session.watch.pictures && target && !(await keepPicture(id, target));
      return isMissing ? `${isSaved} Chrome didn't allow a picture.` : isSaved;
    } catch {
      return undefined;
    } finally {
      isSaving = false;
    }
  }

  async function keepPicture(id: string, target: Element): Promise<boolean> {
    try {
      const url = (await takeScreenshot(target, host, WIDE_MARGIN)).toDataURL("image/png");
      return (await chrome.runtime.sendMessage({ type: "picture", id, url })) === true;
    } catch {
      return false;
    }
  }

  // ---- Video

  async function askForVideo(type: "start-video" | "stop-video" | "delete-video") {
    try {
      const isDone = await chrome.runtime.sendMessage({ type });
      if (isDone === false) pickView.say("The video didn't work. Try again.");
    } catch {
      pickView.say("Element Snitch was updated. Reload the page and click its icon again.");
    }
  }

  const tidyPictures = () => chrome.runtime.sendMessage({ type: "tidy-pictures" });

  // ---- Problems

  function showProblems(problems: Problem[]) {
    pickView.showProblems(problems);
    const { length } = problems.filter(isSerious);
    elementView.setProblemCount(isWatching ? length : undefined);
  }

  /** For the package. The background script knows whether this tab is recorded. */
  function keepProblem(problem: Problem) {
    if (!isSerious(problem)) return;
    const clean = (text: string) => withoutFieldValues(withoutTyped(text));
    const text = clean(problem.text);
    const id = `${pageId} ${problem.kind} ${text}`;
    const details = clean(problem.details);
    // A page can have hundreds of them in a second.
    if (waiting.size === 0) setTimeout(sendProblems, 200);
    waiting.set(id, { ...problem, id, text, details, path: clean(location.pathname) });
  }

  function sendProblems() {
    const problems = [...waiting.values()];
    waiting.clear();
    if (problems.length > 0) {
      chrome.runtime.sendMessage({ type: "problems", problems }).catch(() => {});
    }
  }

  async function addProblem(problem: Problem, address?: string, recorded?: Recorded) {
    if (isSaving) return;
    pickView.say(
      (await addReport(reportProblem(problem, address, recorded))) ??
        "Couldn't save it. Copy the ticket instead.",
    );
  }

  async function reloadAndWatch() {
    try {
      await chrome.runtime.sendMessage({ type: "reload" });
    } catch {
      pickView.say("Element Snitch was updated. Reload the page and click its icon again.");
    }
  }

  async function copyProblem(problem: Problem, address?: string, recorded?: Recorded) {
    const isCopied = await copyText(
      FORMATS["Bug ticket"]([reportProblem(problem, address, recorded)]),
      root,
    );
    pickView.say(isCopied ? "Copied the ticket" : "Couldn't copy. This page doesn't allow it.");
  }

  // ---- Scenario

  const isRecording = () => state.name === "using" && scenario.get().isRecording;

  /** For the next pages of this recording. */
  function keepTyped(typed: Typed) {
    chrome.runtime.sendMessage({ type: "typed", typed }).catch(() => {});
  }

  function noticeFrame() {
    if (isRecording() && isInFrame()) {
      pickView.say("This part is a frame. Steps inside it aren't recorded, so add them by hand.");
    }
  }

  function usePage() {
    state = { name: "using" };
    overlay.hideHover();
    overlay.hideOutline();
    overlay.coverFrame(false);
    pickView.setHint(scenario.get().isRecording ? "Use the page" : "Test scenario");
  }

  function chooseScenario(isScenario: boolean) {
    scenario.cancelExpected();
    pickView.say("");
    pickView.showPurpose(isScenario);
    if (isScenario) {
      usePage();
      return;
    }
    // The tester found a bug on the way, so the steps so far belong to it.
    const wasRecording = scenario.get().isRecording;
    if (wasRecording) scenario.record(false);
    state = { name: "hover" };
    pickView.setHint();
    offerSteps(wasRecording);
  }

  function offerSteps(isChosen = false) {
    const { startPath, steps } = scenario.get();
    const recorded = {
      steps: actionsOf(scenario.get(), scenario.flow()),
      recording: {
        startPath,
        steps: steps.filter(({ kind, text }) => kind === "action" && oneLine(text) !== ""),
      },
    };
    elementView.offerSteps(recorded, isChosen);
    pickView.offerSteps(recorded, isChosen);
  }

  function record(isOn: boolean) {
    pickView.say("");
    usePage();
    const { requests } = scenario.get();
    if (!isOn) flowRecorder.set("off");
    // While they still belong to the recording.
    sendProblems();
    chrome.runtime.sendMessage({ type: "record", isOn, requests }).then(
      (isDone) => {
        if (!scenario.get().isRecording || !requests) return;
        flowRecorder.set(requests);
        if (isDone === false) pickView.say("Chrome didn't allow recording requests here.");
      },
      () => {},
    );
  }

  /** The tester clicks an element, and then says what is expected of it. */
  function pickExpected() {
    pickView.say("");
    state = { name: "hover", forExpected: true };
    pickView.setHint("Click what you expect to see. Esc cancels.");
  }

  function finishPickExpected(target: Element) {
    usePage();
    // While the element is still as the tester saw it.
    const { name, choices } = expectedChoices(target);
    scenario.chooseExpected(name, choices, (step) => {
      if (scenario.get().isRecording) scenario.add(step);
      else scenario.insert(step);
      pickView.say("Added the expected result");
    });
  }

  /** Goes on with a recording from the page before, or from another tab. */
  async function showScenario() {
    const [stored, flow] = await Promise.all([readScenario(), readFlow()]);
    scenario.show(stored, flow);
    offerSteps();
    if (!stored.isRecording) return;
    const { isHere, typed } = await chrome.runtime.sendMessage({ type: "recording-tab" });
    if (!isHere) {
      // It goes on in another tab, or that tab was closed.
      scenario.show({ ...stored, isRecording: false }, flow);
      return;
    }
    // Before anything of this page is kept.
    remember(typed);
    pickView.showPurpose(true);
    record(true);
    const step = stepForVisit(stored);
    if (step) scenario.add(step);
    if (stored.requests) flowRecorder.addVisit();
  }

  async function syncScenario() {
    const [stored, flow] = await Promise.all([readScenario(), readFlow()]).catch(() => []);
    if (!stored || !flow || isTextField(root.activeElement)) return;
    const { isRecording, startedBy } = stored;
    // Another tab may have stopped the recording, or gone on with it instead of this one.
    if (isRecording && startedBy === scenario.get().startedBy) return;
    scenario.show({ ...stored, isRecording: false }, flow);
    if (state.name === "using") usePage();
  }

  function onPageHide() {
    sendProblems();
    if (isRecording()) chrome.runtime.sendMessage({ type: "page-left" }).catch(() => {});
  }

  /** Coming back with the browser's Back button can bring back a page just as it was. */
  async function onPageShow({ persisted }: PageTransitionEvent) {
    if (!persisted) return;
    await showScenario();
    if (isRecording())
      scenario.add({ kind: "action", text: "Go back", actions: [{ type: "back" }] });
  }

  // ---- Retest

  async function startRetest(report: string) {
    pickView.say("");
    if (report.length > MAX_LENGTH) {
      pickView.say("This text is too long to check. Paste the report of one session.");
      return;
    }
    const { items, skipped } = readRetestItems(report);
    retestItems = items;
    retestSkipped = skipped;
    retestPicks = new Map();
    await retestAgain();
    if (retestItems.length === 0) {
      pickView.say(
        "There is nothing to retest in this text. Paste a whole report with an expected result.",
      );
    }
  }

  async function retestAgain() {
    retestRun += 1;
    const run = retestRun;
    const results = await Promise.all(
      retestItems.map((item) => {
        const picked = retestPicks.get(item.number);
        return retest(item, picked?.isConnected ? picked : findAgain(item));
      }),
    );
    // Another report may have been pasted since.
    if (run !== retestRun) return;
    retestResults = results;
    pickView.showResults(retestResults, retestSkipped, retestWarning(retestItems));
    markRetest();
  }

  function markRetest() {
    const isOpen = state.name === "hover" && pickView.part() === "retest";
    overlay.setMarks(
      isOpen
        ? retestResults.flatMap(({ element, item }) =>
            element ? [{ element, label: String(item.number) }] : [],
          )
        : [],
    );
  }

  function pickForRetest(result: RetestResult) {
    state = { name: "hover", forRetest: result };
    pickView.setHint(`Click the element for finding ${result.item.number}. Esc cancels.`);
  }

  async function finishPickForRetest({ item }: RetestResult, target: Element) {
    state = { name: "hover" };
    pickView.setHint();
    // A click often lands on something inside the element that the report is about.
    let same: Element | undefined = target;
    while (same && same.localName !== item.element) same = parentOf(same);
    retestPicks.set(item.number, same ?? target);
    // Let the page react to the pointer before measuring.
    await nextFrame();
    await settle(target);
    await retestAgain();
  }

  function close() {
    try {
      if (scenario.get().isRecording) scenario.record(false);
    } catch {
      // The extension was updated or removed.
    }
    flowRecorder.set("off");
    sendProblems();
    pickView.closeVideo();
    listeners.abort();
    cancelAnimationFrame(frame);
    problemList.close();
    host.remove();
    onClose();
    try {
      chrome.storage.local.onChanged.removeListener(showSession);
      chrome.storage.local.onChanged.removeListener(syncScenario);
    } catch {
      // The extension was updated or removed while the inspector was open.
    }
  }

  return close;
}

/** Enter on a button and element.click() have no click count. They aren't part of a press. */
const isKeyboardClick = (event: Event) =>
  event.type === "click" && (event as MouseEvent).detail === 0;

const isSame = (one: Snapshot, other: Snapshot) =>
  VALUE_NAMES.every((name) => one.values[name] === other.values[name]);

const isSerious = ({ kind }: Problem) => kind !== "warning";

const isTextField = (element: Element | null): element is HTMLTextAreaElement | HTMLInputElement =>
  element instanceof HTMLTextAreaElement ||
  (element instanceof HTMLInputElement && element.type === "text");

/** The page's own dialog must not close from the same key press, not even while the key is held. */
function keepEscapeFromPageUntilReleased() {
  const types = ["keydown", "keyup"] as const;
  for (const type of types) window.addEventListener(type, onKey, { capture: true });

  function onKey(event: KeyboardEvent) {
    if (event.key !== "Escape") return;
    const isSamePress = event.type === "keyup" || event.repeat;
    if (isSamePress) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
    if (!event.repeat) {
      for (const type of types) window.removeEventListener(type, onKey, { capture: true });
    }
  }
}
