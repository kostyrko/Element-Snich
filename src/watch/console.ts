import { createCollector, quietly, shortAddress } from "./collect.ts";

const add = createCollector("console");
if (add) {
  for (const [method, kind] of [
    ["error", "error"],
    ["warn", "warning"],
  ] as const) {
    console[method] = new Proxy(console[method], {
      apply(original, self, values: unknown[]) {
        const result = Reflect.apply(original, self, values);
        quietly(() => add(kind, writeMessage(values)));
        return result;
      },
    });
  }

  window.addEventListener("error", (event) => {
    // The page can send its own "error" events, with nothing in them.
    if (!(event instanceof ErrorEvent)) return;
    const { message, filename, lineno, colno } = event;
    const place = filename ? `${shortAddress(filename)}:${lineno}:${colno}` : "";
    quietly(() => add("error", message, place));
  });

  window.addEventListener("unhandledrejection", ({ reason }) => {
    add("error", `Uncaught (in promise) ${describe(reason)}`);
  });
}

/** Fills in %s and similar the way the console does, and leaves out the styles of %c. */
function writeMessage([first, ...rest]: unknown[]): string {
  if (typeof first !== "string") return [first, ...rest].map(describe).join(" ");
  const text = first.replace(/%([sdifoOc%])/g, (match, type: string) => {
    if (type === "%") return "%";
    if (rest.length === 0) return match;
    const value = rest.shift();
    return type === "c" ? "" : describe(value);
  });
  return [text, ...rest.map(describe)].join(" ");
}

/** Objects can hold passwords and whole answers of a server, so only the names in them are used. */
function describe(value: unknown): string {
  try {
    if (typeof value === "function") return "a function";
    if (typeof value !== "object" || value === null) return String(value);
    if (value instanceof Error) return `${value.name}: ${value.message}`;
    if (value instanceof Element) return `<${value.localName}>`;
    if (Array.isArray(value)) return `a list of ${value.length}`;
    return `{${Object.keys(value).slice(0, 10).join(", ")}}`;
  } catch {
    return "an object";
  }
}
