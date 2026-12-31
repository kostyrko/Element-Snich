import type { Check } from "./report.ts";
import { STYLE_NAMES } from "./snapshot.ts";

export const STATES = ["Normal", "Hover", "Focus", "Pressed", "Disabled"] as const;
export type StateName = (typeof STATES)[number];

// Focus rings and other effects are often made with these.
const PROPERTIES = [
  ...STYLE_NAMES,
  "outline-style",
  "outline-width",
  "outline-color",
  "outline-offset",
  "box-shadow",
  "text-decoration-line",
  "opacity",
  "transform",
  "cursor",
];
const STEADY_MS = 100;
const LIMIT_MS = 2000;

/** Records how an element looks in each state that the tester brings about. It never guesses. */
export function createStateRecorder(target: Element) {
  const recorded = new Map<StateName, Record<string, string>>();
  let current: StateName | undefined;
  let since = 0;

  return {
    target,
    recorded: () => [...recorded.keys()],

    /** Call this in every frame. Returns true when it has recorded another state. */
    update(now: number): boolean {
      const state = stateOf(target);
      if (state !== current) {
        current = state;
        since = now;
        return false;
      }
      if (!state || recorded.has(state) || now - since < STEADY_MS) return false;
      if (isMoving(target) && now - since < LIMIT_MS) return false;
      const computed = getComputedStyle(target);
      recorded.set(
        state,
        Object.fromEntries(PROPERTIES.map((name) => [name, computed.getPropertyValue(name)])),
      );
      return true;
    },

    toCheck(): Check {
      const normal = recorded.get("Normal");
      if (!normal) {
        return {
          title: "States",
          lines: ["The normal state wasn't recorded, so nothing was compared."],
        };
      }
      const lines = STATES.filter((name) => name !== "Normal").map((name) => {
        const values = recorded.get(name);
        if (!values) return `${name}: not recorded`;
        const changes = PROPERTIES.filter((property) => values[property] !== normal[property]).map(
          (property) => `${property} ${normal[property]} → ${values[property]}`,
        );
        return `${name}: ${changes.join("; ") || "same as normal in the measured properties"}`;
      });
      return { title: "States", lines };
    },
  };
}

export type StateRecorder = ReturnType<typeof createStateRecorder>;

/** Undefined for mixtures, such as hover with focus, which would blur the comparison. */
function stateOf(element: Element): StateName | undefined {
  if (element.matches(":disabled")) return "Disabled";
  if (element.matches(":active")) return "Pressed";
  const [hover, focus] = [element.matches(":hover"), element.matches(":focus")];
  if (hover && focus) return undefined;
  if (hover) return "Hover";
  if (focus) return element.matches(":focus-visible") ? "Focus" : undefined;
  return "Normal";
}

const isMoving = (element: Element) =>
  element.getAnimations().some(({ playState }) => playState === "running");
