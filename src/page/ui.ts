import { create, createPicture } from "./elements.ts";
import type { Recorded } from "./report.ts";

/** Drawn as lines in a square of 16. */
const ICONS = {
  close: "M4 4l8 8M12 4l-8 8",
  move: "M5 4.5L1.5 8L5 11.5M11 4.5L14.5 8L11 11.5M1.5 8h13",
  down: "M4 6.5l4 4 4-4",
  help: "M5.2 5.8a2.8 2.8 0 1 1 4.3 2.4C8.5 8.8 8 9.3 8 10.3M8 13v.1",
};

/** Parts of the documentation, by their ids in site/docs.html. */
export type Topic =
  | "start"
  | "expected-value"
  | "similar"
  | "accessibility"
  | "states"
  | "problems"
  | "more"
  | "scenario"
  | "expected"
  | "playwright"
  | "session"
  | "video"
  | "retest";

/**
 * Buttons and messages for both views. Nothing here listens to events: picker.ts takes them before
 * the page can and passes them on.
 */
export function createUi(openDocs: (topic: Topic) => void) {
  const clicks = new WeakMap<Element, (clickCount: number) => void>();
  const live = create("p", "live");
  live.role = "status";

  /** `onClick` gets 2 for the second click of a double click. */
  function button(label: string, onClick: (clickCount: number) => void, className = "") {
    const element = create("button", `button ${className}`, label);
    element.type = "button";
    clicks.set(element, onClick);
    return element;
  }

  return {
    live,
    button,

    /** For actions whose picture everybody knows. The label is a tooltip and the spoken name. */
    iconButton(icon: keyof typeof ICONS, label: string, onClick: () => void) {
      const element = button("", onClick, "icon-button quiet");
      element.append(createPicture("icon", 16, [[ICONS[icon]]]));
      element.ariaLabel = element.title = label;
      return element;
    },

    /** Opens the documentation in a new tab, at the part about one tool. */
    help(topic: Topic, label: string) {
      const element = button(label, () => openDocs(topic), "help");
      element.ariaDescription = "Opens the documentation in a new tab";
      return element;
    },

    /** For screen reader users only. What changed is already visible elsewhere. */
    announce(text: string) {
      live.textContent = text;
    },

    click(origin: Element, clickCount: number) {
      const element = origin.closest("button");
      // Not "disabled", which would drop keyboard focus.
      if (element && element.ariaDisabled !== "true") clicks.get(element)?.(clickCount);
    },

    /** Shows a message, and reads it or a longer version to screen reader users. */
    say(place: HTMLElement, text: string, spoken = text) {
      place.textContent = text;
      live.textContent = spoken;
    },
  };
}

/** Moves a panel to the other side, for when it covers the element. */
export function createMoveButton(ui: Ui, getPanel: () => HTMLElement, isIcon = false) {
  const onClick = () => {
    const { dataset } = getPanel();
    dataset.side = dataset.side === "left" ? "right" : "left";
    update();
  };
  const button = isIcon ? ui.iconButton("move", "", onClick) : ui.button("", onClick);
  const update = () => {
    const label = getPanel()?.dataset.side === "left" ? "Move panel right" : "Move panel left";
    if (isIcon) button.ariaLabel = button.title = label;
    else button.textContent = label;
  };
  return { button, update };
}

export type Ui = ReturnType<typeof createUi>;

export function createCheckbox(text = "") {
  const input = create("input");
  input.type = "checkbox";
  const label = create("span", "", text);
  return { input, label, element: create("label", "check", input, label) };
}

/** Lets the tester put the steps they recorded in a ticket. */
export function createStepsChoice() {
  const { input, label, element } = createCheckbox();
  let recorded: Recorded | undefined;
  element.hidden = true;
  return {
    element,
    offer(next: Recorded, isChosen: boolean) {
      const { steps } = next;
      recorded = steps.length > 0 ? next : undefined;
      element.hidden = steps.length === 0;
      if (isChosen || steps.length === 0) input.checked = isChosen;
      label.textContent = `Put the recorded steps (${steps.length}) in the ticket`;
    },
    chosen: () => (input.checked ? recorded : undefined),
  };
}

export function createSelect(name: string, options: string[]) {
  const select = create("select", "field");
  select.ariaLabel = name;
  select.append(...options.map((option) => new Option(option)));
  return select;
}
