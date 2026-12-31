import { create, createPicture } from "./elements.ts";

/** Drawn as lines in a square of 16. */
const ICONS = {
  close: "M4 4l8 8M12 4l-8 8",
  copy: "M6 6h7.5v7.5H6zM3.5 10h-1V2.5H10v1",
  move: "M5 5L2 8l3 3M11 5l3 3l-3 3M2.5 8h11",
};

/**
 * Buttons and messages for both views. Nothing here listens to events: picker.ts takes them before
 * the page can and passes them on.
 */
export function createUi() {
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
      setLabel(element, label);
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

function setLabel(element: HTMLElement, label: string) {
  element.ariaLabel = element.title = label;
}

/** Moves a panel to the other side, for when it covers the element. */
export function createMoveButton(ui: Ui, getPanel: () => HTMLElement) {
  const button = ui.iconButton("move", "Move left", () => {
    const { dataset } = getPanel();
    dataset.side = dataset.side === "left" ? "right" : "left";
    update();
  });
  const update = () => {
    setLabel(button, getPanel().dataset.side === "left" ? "Move right" : "Move left");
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

export function createSelect(name: string, options: string[]) {
  const select = create("select", "field");
  select.ariaLabel = name;
  select.append(...options.map((option) => new Option(option)));
  return select;
}
