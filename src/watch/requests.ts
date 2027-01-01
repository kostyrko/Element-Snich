import { createCollector, isSameOrigin, quietly, shortAddress } from "./collect.ts";

// Headers that servers use to find a request in their logs.
const ID_HEADERS = ["x-request-id", "x-correlation-id", "x-trace-id", "traceparent", "cf-ray"];

const add = createCollector("requests");
if (add) {
  const startedAt = performance.now();

  /** Addresses that are in the list with their status. */
  const known = new Set<string>();

  const report = (method: string, address: string, result: string, start: number, more = "") => {
    const facts = [`${Math.round(performance.now() - start)} ms`, more].filter(Boolean);
    add("request", `${method.toUpperCase()} ${shortAddress(address)}: ${result}`, facts.join(", "));
  };
  const LATE = "no answer in time";
  const NO_ANSWER = "no answer";
  const REASON = "it may be blocked, or the server can't be reached";

  /** The request ID, for finding the request in the server's logs. */
  const idIn = (read: (name: string) => string | null) => {
    const id = ID_HEADERS.map(read).find(Boolean);
    return id ? `request ID ${id}` : "";
  };

  window.fetch = new Proxy(window.fetch, {
    apply(original, self, values: Parameters<typeof fetch>) {
      const start = performance.now();
      const answer: unknown = Reflect.apply(original, self, values);
      // A page can put something of its own in the place of fetch.
      if (typeof (answer as Promise<Response> | undefined)?.then !== "function") return answer;
      const [input, init] = values;
      const request = input instanceof Request ? input : undefined;
      const tell = (result: string, more: string) => {
        const method = init?.method ?? request?.method ?? "GET";
        report(method, request?.url ?? String(input), result, start, more);
      };

      // The page gets this promise, so a failure it doesn't handle is still unhandled.
      return (answer as Promise<Response>).then(
        (response: Response) => {
          quietly(() => {
            const { status, headers } = response;
            if (status >= 400)
              tell(
                `status ${status}`,
                idIn((name) => headers.get(name)),
              );
          });
          return response;
        },
        (error: unknown) => {
          quietly(() => {
            const { name = "", message = "" } = error instanceof Error ? error : {};
            if (name === "TimeoutError") return tell(LATE, "");
            // The page stopped it, or it was never sent because of a mistake in the page's code.
            const signal = init?.signal ?? request?.signal;
            if (signal?.aborted || name === "AbortError") return;
            if (!message.startsWith("Failed to execute")) tell(NO_ANSWER, REASON);
          });
          throw error;
        },
      );
    },
  });

  const opened = new WeakMap<XMLHttpRequest, { method: string; address: string }>();
  const { prototype } = XMLHttpRequest;
  prototype.open = new Proxy(prototype.open, {
    apply(original, self: XMLHttpRequest, values: [string, string | URL]) {
      const result = Reflect.apply(original, self, values);
      quietly(() => {
        opened.set(self, { method: String(values[0]), address: String(values[1]) });
      });
      return result;
    },
  });
  prototype.send = new Proxy(prototype.send, {
    apply(original, self: XMLHttpRequest, values) {
      quietly(() => {
        const request = opened.get(self);
        if (request) listen(self, request.method, request.address);
      });
      return Reflect.apply(original, self, values);
    },
  });

  function listen(request: XMLHttpRequest, method: string, address: string) {
    const start = performance.now();
    let result = NO_ANSWER;
    const listeners = new AbortController();
    const { signal } = listeners;
    request.addEventListener("abort", () => listeners.abort(), { signal });
    request.addEventListener(
      "timeout",
      () => {
        result = LATE;
      },
      { signal },
    );
    request.addEventListener(
      "loadend",
      () => {
        listeners.abort();
        const { status } = request;
        if (status === 0) report(method, address, result, start, result === LATE ? "" : REASON);
        if (status < 400) return;
        // Asking for a header of another site can write an error in the console.
        const id = isSameOrigin(address) ? idIn((name) => request.getResponseHeader(name)) : "";
        report(method, address, `status ${status}`, start, id);
      },
      { signal },
    );
  }

  // Pictures, scripts and styles, and everything from before the watcher started.
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceResourceTiming[]) {
      const { initiatorType, responseStatus, name, startTime, duration } = entry;
      const isCode = initiatorType === "fetch" || initiatorType === "xmlhttprequest";
      if (responseStatus < 400 || (isCode && startTime >= startedAt)) continue;
      // Chrome asks for it by itself, and many sites don't have it.
      if (shortAddress(name).endsWith("/favicon.ico")) continue;
      known.add(name);
      // Chrome doesn't say how an earlier request was sent.
      const method = isCode ? "Request to" : initiatorType === "beacon" ? "POST" : "GET";
      add(
        "request",
        `${method} ${shortAddress(name)}: status ${responseStatus}`,
        `${Math.round(duration)} ms`,
      );
    }
  }).observe({ type: "resource", buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as PerformanceNavigationTiming[]) {
      if (entry.responseStatus < 400) continue;
      add(
        "request",
        `GET ${shortAddress(entry.name)}: status ${entry.responseStatus}`,
        "the page itself",
      );
    }
  }).observe({ type: "navigation", buffered: true });

  // For files from other sites Chrome only says that they didn't load.
  window.addEventListener(
    "error",
    ({ target }) => {
      if (!(target instanceof HTMLElement)) return;
      const address = target.getAttribute("src") ?? target.getAttribute("href");
      const url = address && URL.parse(address, document.baseURI);
      if (!url || url.origin === location.origin) return;
      // Sometimes Chrome does give the status, a moment later.
      setTimeout(() => {
        if (known.has(url.href)) return;
        add("request", `GET ${shortAddress(url)}: the ${target.localName} didn't load`);
      }, 500);
    },
    true,
  );
}
