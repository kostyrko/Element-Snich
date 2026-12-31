/** A picture made of paths, each with a colour or without one to follow the icon's style. */
export function createPicture(className: string, size: number, paths: [string, string?][]) {
  const names = "http://www.w3.org/2000/svg";
  const picture = document.createElementNS(names, "svg");
  picture.setAttribute("class", className);
  picture.setAttribute("viewBox", `0 0 ${size} ${size}`);
  picture.ariaHidden = "true";
  for (const [shape, colour] of paths) {
    const path = document.createElementNS(names, "path");
    path.setAttribute("d", shape);
    if (colour) path.setAttribute("fill", colour);
    picture.append(path);
  }
  return picture;
}

export function create<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}
