import { create } from "./elements.ts";

/**
 * Buttons and messages for both views. Nothing here listens to events: picker.ts takes them before
 * the page can and passes them on.
 */
export function createUi() {
  const clicks = new WeakMap<Element, (clickCount: number) => void>();
  const live = create("p", "live");
  live.role = "status";

  return {
    live,

    /** For screen reader users only. What changed is already visible elsewhere. */
    announce(text: string) {
      live.textContent = text;
    },

    /** `onClick` gets 2 for the second click of a double click. */
    button(label: string, onClick: (clickCount: number) => void, className = "button") {
      const element = create("button", className, label);
      element.type = "button";
      clicks.set(element, onClick);
      return element;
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
export function createMoveButton(ui: Ui, getPanel: () => HTMLElement) {
  const button = ui.button("Move left", () => {
    const { dataset } = getPanel();
    dataset.side = dataset.side === "left" ? "right" : "left";
    update();
  });
  const update = () => {
    button.textContent = getPanel().dataset.side === "left" ? "Move right" : "Move left";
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
