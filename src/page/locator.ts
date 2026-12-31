import { parentOf } from "./dom.ts";

/**
 * The way from the document to an element: tag name, position among its siblings with that tag,
 * and how many there are. The count shows when siblings were added or removed, because then the
 * same position can be another element. SHADOW is the step into a shadow root.
 */
export type Step = [tag: string, position: number, count: number];

const SHADOW = ">>>";

export function locate(element: Element): Step[] {
  const steps: Step[] = [];
  for (let node: Element | undefined = element; node; node = parentOf(node)) {
    const siblings = sameTagIn(node.parentNode, node.localName);
    steps.unshift([node.localName, siblings.indexOf(node) + 1, siblings.length]);
    if (node.parentNode instanceof ShadowRoot) steps.unshift([SHADOW, 1, 1]);
  }
  return steps;
}

/** The element at the same place, or undefined if the way there no longer looks the same. */
export function follow(steps: Step[]): Element | undefined {
  let parent: ParentNode | null = document;
  let element: Element | undefined;
  for (const [tag, position, count] of steps) {
    if (tag === SHADOW) {
      parent = element?.shadowRoot ?? null;
      continue;
    }
    const siblings = sameTagIn(parent, tag);
    element = siblings.length === count ? siblings[position - 1] : undefined;
    if (!element) return undefined;
    parent = element;
  }
  return element;
}

const sameTagIn = (parent: Node | null, tag: string) =>
  [...((parent as ParentNode | null)?.children ?? [])].filter(({ localName }) => localName === tag);

/** For people, developer tools and AI assistants. */
export const toSelector = (steps: Step[]) =>
  steps
    .map(([tag, position, count]) => (count > 1 ? `${tag}:nth-of-type(${position})` : tag))
    .join(" > ")
    .replaceAll(` > ${SHADOW} > `, ` ${SHADOW} `);
