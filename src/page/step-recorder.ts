// Turns what the tester does in the page into steps, named the way a person would name things.
import { EDITOR, isFrame } from "./dom.ts";
import {
  controlOf,
  describeElement,
  nameOf,
  placeholderFor,
  readField,
  shorten,
  TICKED,
  targetOf,
  typeOf,
} from "./names.ts";
import type { Action, Scenario, Step, Target } from "./scenario.ts";
import { remember, type Typed } from "./typed.ts";

/** People also click text for no reason. Only short ones can be a control without any sign of it. */
const MAX_PLAIN_TEXT = 30;
/** Enter in a text field can press the form's button, and that is not one more step. */
const SAME_PRESS_MS = 100;
/** Whatever happens sooner is probably the page's answer to the last step. */
const ANSWER_MS = 1000;

/** Returns a function that takes every event of the page. */
export function createStepRecorder(add: (step: Step) => void, onTyped: (typed: Typed) => void) {
  let enteredAt = Number.NEGATIVE_INFINITY;
  let addedAt = Number.NEGATIVE_INFINITY;
  let pressed: { target: Element; step: Step } | undefined;
  // Taken before anything is typed, because a page can repeat the text in the label.
  const fields = new WeakMap<Element, { id: string; name: string; target: Target }>();
  let count = 0;

  function knownField(field: Element) {
    const known = fields.get(field);
    if (known) return known;
    count += 1;
    const next = {
      id: `${performance.timeOrigin}-${count}`,
      name: nameOf(field),
      target: targetOf(field),
    };
    fields.set(field, next);
    return next;
  }

  function record(text: string, action: Action, field?: string) {
    addStep({ kind: "action", text, actions: [action], ...(field ? { field } : {}) });
  }

  function addStep(step: Step) {
    addedAt = performance.now();
    add(step);
  }

  function stepForClick(target: Element): Step | undefined {
    const control = controlOf(target);
    // A click on a label also clicks its field, and fields have their own events.
    if (control?.matches(`label, option, ${TICKED}`)) return undefined;
    if (control && ["field", "list"].includes(typeOf(control)) && !isCustomList(control)) {
      return undefined;
    }
    const text = target instanceof HTMLElement ? target.textContent.trim() : "";
    if (!control && (text === "" || text.length > MAX_PLAIN_TEXT)) return undefined;
    return {
      kind: "action",
      text: `Click ${describeElement(control ?? target)}`,
      actions: [{ type: "click", target: targetOf(control ?? target) }],
      // What the page does with the press comes after the step.
      at: Date.now(),
    };
  }
  const isCustomList = (control: Element) =>
    control.matches("[role=combobox]") && !control.matches("input, select");

  function onInput(target: Element) {
    const field = target.closest(EDITOR) ?? target;
    const { id, name, target: place } = knownField(field);
    const what = describeElement(field, name);
    if (field instanceof HTMLSelectElement) {
      const labels = [...field.selectedOptions].map(({ text }) => text);
      const chosen = labels.map((label) => `"${shorten(label)}"`).join(", ");
      const action: Action = { type: "choose", target: place, labels };
      record(`Choose ${chosen || "nothing"} in ${what}`, action, id);
      return;
    }
    if (field instanceof HTMLInputElement) {
      const special: Record<string, [string, Action["type"]]> = {
        radio: ["Choose", "check"],
        checkbox: field.checked ? ["Tick", "check"] : ["Untick", "uncheck"],
        file: ["Choose a file in", "upload"],
        range: ["Change", "fill"],
        color: ["Change", "fill"],
      };
      const [verb, type] = special[field.type] ?? [];
      if (verb && type) {
        const value = type === "fill" ? { value: placeholderFor(name) } : {};
        record(`${verb} ${what}`, { type, target: place, ...value }, id);
        return;
      }
    }
    if (typeOf(field) !== "field" && !field.matches("input, textarea")) return;
    const placeholder = placeholderFor(name);
    const typed = { value: readField(field), placeholder, field: id };
    remember([typed]);
    onTyped(typed);
    // What was typed can be private, so the step has a placeholder in its place.
    const isEmpty = readField(field) === "";
    record(
      isEmpty ? `Clear ${what}` : `Type <${placeholder}> in ${what}`,
      { type: "fill", target: place, value: isEmpty ? "" : placeholder },
      id,
    );
  }

  function onKey(event: KeyboardEvent, target: Element) {
    if (event.repeat || event.isComposing) return;
    if (event.key === "Escape") record("Press Escape", { type: "press", value: "Escape" });
    if (event.key !== "Enter") return;
    const field = target.closest(EDITOR) ?? target;
    const at = Date.now();
    const press = () => {
      const { name, target: place } = knownField(field);
      const actions: Action[] = [{ type: "press", target: place, value: "Enter" }];
      addStep({
        kind: "action",
        text: `Press Enter in ${describeElement(field, name)}`,
        actions,
        at,
      });
    };
    if (field instanceof HTMLInputElement && typeOf(field) === "field") {
      enteredAt = event.timeStamp;
      press();
    } else if (field.matches(`textarea, ${EDITOR}`) && readField(field) !== "") {
      // Enter is a new line there, except when it sends the text and empties the field.
      setTimeout(() => {
        if (readField(field) === "") press();
      }, 300);
    }
  }

  return (event: Event) => {
    if (!event.isTrusted) return;
    if (event.type === "popstate") {
      if (performance.now() - addedAt > ANSWER_MS) record("Go back", { type: "back" });
      return;
    }
    const [target] = event.composedPath();
    if (!(target instanceof Element)) return;
    if (event.type === "focusin" && target.matches(`input, textarea, select, ${EDITOR}`)) {
      knownField(target);
    }
    if (event.type === "pointerdown") {
      // The name can change with the click, and what is clicked can go away.
      const step = stepForClick(target);
      pressed = step && { target, step };
    }
    if (event.type === "pointerup" && pressed && !pressed.target.isConnected) {
      addStep(pressed.step);
      pressed = undefined;
    }
    if (event.type === "click") {
      const isKeyboard = (event as MouseEvent).detail === 0;
      if (isKeyboard && event.timeStamp - enteredAt < SAME_PRESS_MS) return;
      const step = !isKeyboard && pressed?.target === target ? pressed.step : stepForClick(target);
      pressed = undefined;
      if (step) addStep(step);
    }
    if (event.type === "input") onInput(target);
    if (event.type === "keydown") onKey(event as KeyboardEvent, target);
  };
}

/** A frame has its own page, so what happens in it can't be seen from here. */
export const isInFrame = () => document.activeElement !== null && isFrame(document.activeElement);

/** Says how the tester got to this page, when no recorded step explains it. */
export function stepForVisit({ steps, changedAt }: Scenario): Step | undefined {
  const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const waited = performance.timeOrigin - changedAt;
  // A page can load itself again, for example after a form was sent.
  if (!visit || waited < ANSWER_MS) return undefined;
  const step = (text: string, action: Action): Step => ({
    kind: "action",
    text,
    actions: [action],
    // Before everything that the new page asks for.
    at: Math.floor(performance.timeOrigin),
  });
  if (visit.type === "reload") return step("Reload the page", { type: "reload" });
  if (visit.type === "back_forward") return step("Go back", { type: "back" });
  const { pathname } = location;
  const isSlow = waited > 10_000 && steps.length > 0;
  return isSlow ? step(`Open the page ${pathname}`, { type: "open", value: pathname }) : undefined;
}
