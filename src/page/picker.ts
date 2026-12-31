import { checkAccessibility } from "./accessibility.ts";
import {
  coverageNotice,
  elementAt,
  isFrame,
  mountPointFor,
  parentOf,
  textOf,
  uniqueTestId,
} from "./dom.ts";
import { type CheckName, createElementView, type Selection } from "./element-view.ts";
import { locate } from "./locator.ts";
import { createOverlay } from "./overlay.ts";
import { createPickView } from "./pick-view.ts";
import { sizeOf } from "./report.ts";
import { type NumberedItem, readRetestItems } from "./retest.ts";
import { findAgain, type RetestResult, retest, retestWarning } from "./retest-run.ts";
import { nextFrame, takeScreenshot, toBlob } from "./screenshot.ts";
import {
  addFinding,
  clearSession,
  currentAddress,
  readSession,
  removeFinding,
  saveFinding,
  saveSession,
} from "./session.ts";
import { compareWithSimilar } from "./similar.ts";
import { type Snapshot, settle, takeSnapshot, VALUE_NAMES, type ValueName } from "./snapshot.ts";
import { createStateRecorder, type StateRecorder } from "./states.ts";
import { createUi } from "./ui.ts";

// "idle" from the spec is the closed inspector: no overlay and no listeners.
type State = Hover | Picked;
interface Hover {
  name: "hover";
  target?: Element | undefined;
  /** The next click shows the inspector which element this result is about. */
  forRetest?: RetestResult;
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
const CHANGED =
  "The page has changed since you picked this element, or it looks different without the pointer " +
  "over it. Choose Refresh values to measure it again.";
const PANEL_SPACE = 412;
const CHECK_EVERY_MS = 200;
// Kept from the page while states are recorded, along with presses.
const RECORDING_EVENTS = ["dblclick", "auxclick", "contextmenu", "keydown", "keypress", "keyup"];

/** Opens the inspector and returns a function that removes every trace of it. */
export function openPicker(onClose: () => void): () => void {
  let state: State = { name: "hover" };
  // The kind of pointer whose press picked an element, until that press is over.
  let press: string | undefined;
  let checkedAt = 0;
  let frame = 0;
  let isPickingColour = false;
  let hasWarnedBeforeClosing = false;
  /** Done when the picked element is measured without the press that picked it. */
  let released = Promise.resolve();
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
  const ui = createUi();
  const elementView = createElementView(ui, root, {
    parent,
    child,
    refresh,
    pickAgain,
    close,
    addToSession,
    check,
    closeCheck,
    reopenCheck,
    showFocus,
    finishStates,
    pickColour,
    screenshot,
  });
  const pickView = createPickView(ui, root, currentAddress, {
    close,
    saveSession: (session) => store(saveSession(session)),
    saveFinding: (finding) => store(saveFinding(finding)),
    removeFinding: ({ id }) => store(removeFinding(id)),
    clearSession: () => store(clearSession()),
    startRetest,
    retestAgain,
    pickForRetest,
    showOnPage: (element) => element.scrollIntoView({ block: "center", behavior: "instant" }),
    partChanged: markRetest,
  });
  root.append(pickView.element, elementView.element, ui.live);

  const options = { capture: true, signal: listeners.signal };
  for (const type of PRIVATE_EVENTS) window.addEventListener(type, onEvent, options);
  // A frame only sends pointerover, when the pointer enters it.
  for (const type of ["pointermove", "pointerover"] as const) {
    window.addEventListener(type, onMove, { ...options, passive: true });
  }
  chrome.storage.local.onChanged.addListener(showSession);
  showSession();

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
    if (type === "keydown") onKey(event as KeyboardEvent, isOurs);
    if (type === "input" && isOurs) onInput();
    else if (press && TOUCH_EVENTS.includes(type)) event.stopImmediatePropagation();
    else if (PRESS_EVENTS.includes(type)) {
      if (type === "pointerdown") endPress();
      // The panel can appear under the finger that picks an element. That tap isn't meant for it.
      if (!isKeyboardClick(event) && (press || !isOurs)) onPress(event as PointerEvent);
      else if (type === "click" && isOurs && event.isTrusted) {
        ui.click(origin, (event as MouseEvent).detail);
      } else if (!isOurs) keepFromPageWhileRecording(event);
    } else if (RECORDING_EVENTS.includes(type)) keepFromPageWhileRecording(event);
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
    if (state.name !== "picked" || !state.recorder) return;
    if (event instanceof KeyboardEvent && event.key === "Tab") return;
    if (!event.composedPath().includes(state.target)) return;
    if (event.type !== "pointerdown") event.preventDefault();
    event.stopImmediatePropagation();
  }

  function onKey(event: KeyboardEvent, isOurs: boolean) {
    if (event.isComposing || !event.isTrusted) return;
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
    if (state.name === "picked" && state.recorder) {
      elementView.closeCheck("States");
      elementView.say("Recording cancelled");
      return;
    }
    if (state.name === "hover" && state.forRetest) {
      state = { name: "hover" };
      pickView.setHint();
      return;
    }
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
    const message = elementView.hasNote() ? "Expected result kept from the previous element" : "";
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
    else drawPicked(state, now);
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
    picked.selection = {
      ...selection,
      notice: selection.notice || CHANGED,
      hoverValues:
        hovered && !now.hovered
          ? VALUE_NAMES.filter((name) => now.values[name] !== values[name])
          : [],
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
    if (name === "States" && state.name === "picked") state.recorder = undefined;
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
        async () => {
          const link = document.createElement("a");
          link.href = URL.createObjectURL(await toBlob(canvas));
          link.download = `element-${selection.snapshot.element}.png`;
          link.click();
          URL.revokeObjectURL(link.href);
        },
      );
    } catch {
      elementView.say("Couldn't take a screenshot. Click the extension's icon and try again.");
    }
  }

  // ---- Session

  async function showSession() {
    try {
      const { session, findings } = await readSession();
      pickView.showSession(session, findings);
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
    if (!report) return;
    try {
      const { session, findings } = await readSession();
      const address = session.includeAddress ? currentAddress() : undefined;
      const time = new Date().toLocaleString("sv-SE", { dateStyle: "short", timeStyle: "short" });
      await addFinding({
        ...report,
        time,
        ...(address ? { address } : {}),
      });
      // Only now, so that nothing is lost when saving fails.
      elementView.clearNote();
      pickAgain();
      pickView.say(
        `Saved as finding ${findings.length + 1}${address ? ` with the address ${address}` : ""}. Pick the next element, or press Esc to use the page.`,
      );
    } catch {
      elementView.say("Couldn't save it. Copy the report instead.");
    }
  }

  // ---- Retest

  async function startRetest(report: string) {
    pickView.say("");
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
    listeners.abort();
    cancelAnimationFrame(frame);
    host.remove();
    onClose();
    try {
      chrome.storage.local.onChanged.removeListener(showSession);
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
