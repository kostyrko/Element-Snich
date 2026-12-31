import { create } from "./elements.ts";

/**
 * Buttons and messages for both views. Nothing here listens to events: picker.ts takes them before
 * the page can and passes them on.
 */
export function createUi() {
  const clicks = new WeakMap<Element, () => void>();
  const live = create("p", "live");
  live.role = "status";

  return {
    live,

    button(label: string, onClick: () => void, className = "button") {
      const element = create("button", className, label);
      element.type = "button";
      clicks.set(element, onClick);
      return element;
    },

    click(origin: Element) {
      const element = origin.closest("button");
      // Not "disabled", which would drop keyboard focus.
      if (element && element.ariaDisabled !== "true") clicks.get(element)?.();
    },

    /** Shows a message, and reads it or a longer version to screen reader users. */
    say(place: HTMLElement, text: string, spoken = text) {
      place.textContent = text;
      live.textContent = spoken;
    },
  };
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
