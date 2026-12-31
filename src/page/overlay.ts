import { create } from "./elements.ts";
import { sizeOf, withAlpha } from "./report.ts";
import type { Snapshot } from "./snapshot.ts";
import css from "./style.css?inline";

/** Closed, so that scripts on the page can't read notes, sessions or screenshots. Tests open it. */
declare const SHADOW_MODE: ShadowRootMode;

export interface Mark {
  element: Element;
  label: string;
}

const LABEL_HEIGHT = 24;
const SIDES = ["top", "right", "bottom", "left"] as const;

/** What the inspector draws on the page. It lives in a shadow root, away from the page's styles. */
export function createOverlay() {
  const host = document.createElement("element-snitch");
  // A manual popover is drawn above the page's own dialogs.
  host.popover = "manual";
  const root = host.attachShadow({ mode: SHADOW_MODE });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(css);
  root.adoptedStyleSheets = [sheet];

  const layers = {
    margin: create("div", "layer margin"),
    border: create("div", "layer border"),
    padding: create("div", "layer padding"),
  };
  const outline = create("div", "outline", ...Object.values(layers));
  const tooltip = create("div", "tooltip");
  const marks = create("div");
  let marked: Mark[] = [];
  outline.hidden = tooltip.hidden = true;
  root.append(marks, outline, tooltip);
  mount(document.documentElement);

  function mount(parent: Element) {
    host.style.setProperty("--unzoom", String(1 / parent.currentCSSZoom));
    if (host.parentNode === parent && host.checkVisibility()) return;
    parent.append(host);
    host.showPopover();
  }

  function drawOutline(element: Element) {
    outline.hidden = false;
    return place(outline, element);
  }

  /** Margin, border and padding, each in its own colour, as in developer tools. */
  function drawLayers(element: Element, isTransformed: boolean) {
    for (const layer of Object.values(layers)) layer.hidden = isTransformed;
    if (isTransformed) return;
    const computed = getComputedStyle(element);
    const zoom = element.currentCSSZoom;
    const read = (name: string) =>
      Math.max(0, Number.parseFloat(computed.getPropertyValue(name)) || 0) * zoom;
    for (const side of SIDES) {
      const [margin, border] = [read(`margin-${side}`), read(`border-${side}-width`)];
      layers.margin.style.setProperty(side, `${-margin}px`);
      layers.margin.style.setProperty(`border-${side}-width`, `${margin}px`);
      layers.border.style.setProperty(`border-${side}-width`, `${border}px`);
      layers.padding.style.setProperty(side, `${border}px`);
      layers.padding.style.setProperty(`border-${side}-width`, `${read(`padding-${side}`)}px`);
    }
  }

  function showHover(element: Element, snapshot: Snapshot) {
    const rect = drawOutline(element);
    drawLayers(element, snapshot.transformed);
    const { values } = snapshot;
    tooltip.hidden = false;
    tooltip.textContent = [
      `${snapshot.element}  ${sizeOf(snapshot)}`,
      `font ${values["font-size"]}`,
      `text ${withAlpha(values.color)}`,
      `background ${withAlpha(values["background-color"])}`,
    ].join("\n");
    const { offsetWidth, offsetHeight } = tooltip;
    const below = rect.bottom + 8;
    const top = below + offsetHeight > innerHeight ? rect.top - offsetHeight - 8 : below;
    const left = Math.min(rect.left, innerWidth - offsetWidth - 8);
    tooltip.style.translate = `${Math.max(8, left)}px ${Math.max(8, top)}px`;
  }

  return {
    host,
    root,
    outline,
    mount,
    drawOutline,
    showHover,

    /** Only the outline stays once an element is picked, so that no tint changes its colours. */
    hideHover() {
      tooltip.hidden = true;
      for (const layer of Object.values(layers)) layer.hidden = true;
    },

    hideOutline() {
      outline.hidden = tooltip.hidden = true;
    },

    /** A frame keeps pointer events to itself, so the outline has to lie on top and take them. */
    coverFrame(covered: boolean) {
      outline.classList.toggle("cover", covered);
    },

    setMarks(next: Mark[]) {
      marked = next;
      marks.replaceChildren(
        ...next.map(({ label }) => create("div", "mark", create("span", "", label))),
      );
    },

    drawMarks() {
      for (const [index, { element }] of marked.entries()) {
        const mark = marks.children[index] as HTMLElement;
        mark.hidden = !element.isConnected;
        const { top } = place(mark, element);
        mark.classList.toggle("label-below", top < LABEL_HEIGHT);
      }
    },
  };
}

function place(box: HTMLElement, element: Element) {
  const rect = element.getBoundingClientRect();
  box.style.translate = `${rect.left}px ${rect.top}px`;
  box.style.width = `${rect.width}px`;
  box.style.height = `${rect.height}px`;
  return rect;
}
