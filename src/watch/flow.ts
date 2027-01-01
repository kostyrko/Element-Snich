// Runs in the page's own world while a scenario is recorded with requests. It sees what the page's
// code sends with fetch and XMLHttpRequest, hides private data and tells the inspector.
import { quietly, shortAddress } from "./collect.ts";
import { CONTENTS, FLOW, FLOW_ASK, type FlowMode, type FlowRequest } from "./flow-events.ts";
import { type Body, hideInBody, hideInFields, hideInJson, hideInText } from "./private.ts";

const MAX_WAITING = 200;
const MAX_READ = 500_000;

const page = globalThis as unknown as Record<symbol, boolean>;
const key = Symbol.for("element-snitch:flow");
if (!page[key]) {
  page[key] = true;
  start(page[Symbol.for(CONTENTS)] ? "contents" : "list");
}

function start(firstMode: FlowMode) {
  let mode = firstMode;
  let count = 0;
  /** Until the inspector is there. */
  let waiting: Map<string, FlowRequest> | undefined = new Map();

  function tell(request: FlowRequest) {
    if (mode === "off") return;
    if (!waiting) {
      // Text, because objects don't get from one world to the other.
      window.dispatchEvent(new CustomEvent(FLOW, { detail: JSON.stringify(request) }));
      return;
    }
    waiting.set(request.id, request);
    const [first] = waiting.keys();
    if (waiting.size > MAX_WAITING && first) waiting.delete(first);
  }

  window.addEventListener(FLOW_ASK, (event) => {
    mode = String((event as CustomEvent).detail) as FlowMode;
    const requests = [...(waiting?.values() ?? [])];
    waiting = undefined;
    for (const request of requests) tell(request);
  });

  /** Undefined when nobody asked for it, or when it isn't a request to a server. */
  function open(method: string, address: string | URL): FlowRequest | undefined {
    const url = URL.parse(address, document.baseURI);
    if (mode === "off" || !url || !/^https?:$/.test(url.protocol)) return undefined;
    count += 1;
    const request: FlowRequest = {
      kind: "request",
      id: `${performance.timeOrigin}-${count}`,
      at: Date.now(),
      method: method.toUpperCase(),
      address: hideInText(shortAddress(url)),
    };
    if (mode === "contents" && url.search) request.parameters = hideInFields(url.searchParams);
    return request;
  }

  function finish(request: FlowRequest, result: Partial<FlowRequest>) {
    Object.assign(request, result, { ms: Date.now() - request.at });
    tell(request);
  }

  /** Adds a part that takes a moment to read. */
  function addLater(
    request: FlowRequest,
    part: "sent" | "received",
    body: Promise<Body | undefined>,
  ) {
    body.then(
      (value) => {
        if (!value || mode !== "contents") return;
        request[part] = value;
        tell(request);
      },
      // The page stopped the request, or its connection was lost.
      () => {},
    );
  }

  window.fetch = new Proxy(window.fetch, {
    apply(original, self, values: Parameters<typeof fetch>) {
      let request: FlowRequest | undefined;
      quietly(() => {
        const [input, init] = values;
        const given = input instanceof Request ? input : undefined;
        request = open(init?.method ?? given?.method ?? "GET", given?.url ?? String(input));
        if (!request) return;
        if (mode === "contents") {
          const type = readType(init?.headers ?? given?.headers);
          if (init?.body) setSent(request, init.body, type);
          else if (given?.body && !given.bodyUsed) {
            const isForm = type.startsWith("multipart/");
            if (isForm) addLater(request, "sent", readForm(given.clone()));
            else if (isText(type)) addLater(request, "sent", readStart(given.clone(), type));
            else request.sent = notShown(type);
          }
        }
        tell(request);
      });
      const answer: unknown = Reflect.apply(original, self, values);
      // A page can put something of its own in the place of fetch.
      if (!request || !isPromise(answer)) return answer;
      const sent = request;
      const next = answer.then(
        (response: Response) => {
          quietly(() => {
            // The page hasn't read it yet, so there can still be a copy.
            const type = response.headers.get("content-type") ?? "";
            if (mode === "contents" && response.body) {
              const isStream =
                !isText(type) || (!isJson(type) && !response.headers.has("content-length"));
              if (!isStream) addLater(sent, "received", readStart(response.clone(), type));
              else sent.received = notShown(type);
            }
            finish(sent, { status: response.status, ...redirect(response.redirected) });
          });
          return response;
        },
        (error: unknown) => {
          quietly(() => {
            const { name = "" } = error instanceof Error ? error : {};
            const isStopped = name === "AbortError";
            finish(sent, { problem: isStopped ? "stopped by the page" : "no answer" });
          });
          throw error;
        },
      );
      // Some pages give their promises more functions, such as "cancel".
      if (Object.keys(answer).length === 0) return next;
      next.catch(() => {});
      return answer;
    },
  });

  interface Opened {
    method: string;
    address: string;
    type: string;
    /** For a page that uses the same object again before we hear that it is done. */
    finish?: () => void;
  }
  const opened = new WeakMap<XMLHttpRequest, Opened>();
  const { prototype } = XMLHttpRequest;
  prototype.open = new Proxy(prototype.open, {
    apply(original, self: XMLHttpRequest, values: [string, string | URL]) {
      quietly(() => opened.get(self)?.finish?.());
      const result = Reflect.apply(original, self, values);
      quietly(() => {
        opened.set(self, { method: String(values[0]), address: String(values[1]), type: "" });
      });
      return result;
    },
  });
  prototype.setRequestHeader = new Proxy(prototype.setRequestHeader, {
    apply(original, self: XMLHttpRequest, values: [string, string]) {
      quietly(() => {
        const known = opened.get(self);
        if (known && String(values[0]).toLowerCase() === "content-type")
          known.type = String(values[1]);
      });
      return Reflect.apply(original, self, values);
    },
  });
  prototype.send = new Proxy(prototype.send, {
    apply(original, self: XMLHttpRequest, values: [XMLHttpRequestBodyInit | null | undefined]) {
      quietly(() => {
        const known = opened.get(self);
        const request = known && open(known.method, known.address);
        if (!request) return;
        if (mode === "contents" && values[0]) setSent(request, values[0], known.type);
        tell(request);
        known.finish = listen(self, request);
      });
      return Reflect.apply(original, self, values);
    },
  });

  /** Returns a function that says how it ended, if that is known by now. */
  function listen(from: XMLHttpRequest, request: FlowRequest) {
    let problem = "no answer";
    let size = 0;
    const listeners = new AbortController();
    const { signal } = listeners;
    const reasons = { abort: "stopped by the page", timeout: "no answer in time" };
    for (const [type, reason] of Object.entries(reasons)) {
      from.addEventListener(
        type,
        () => {
          problem = reason;
        },
        { signal },
      );
    }
    from.addEventListener(
      "progress",
      ({ loaded }) => {
        size = loaded;
      },
      { signal },
    );
    function end() {
      if (signal.aborted) return;
      listeners.abort();
      if (from.status === 0) return finish(request, { problem });
      if (mode === "contents") {
        const received = readAnswer(from, size);
        if (received) request.received = received;
      }
      const asked = URL.parse(opened.get(from)?.address ?? "", document.baseURI);
      if (asked) asked.hash = "";
      const isRedirected = !!from.responseURL && !!asked && from.responseURL !== asked.href;
      finish(request, { status: from.status, ...redirect(isRedirected) });
    }
    from.addEventListener(
      "loadend",
      () => {
        // When the page uses the object again in "load", this is still about the request before.
        if (from.readyState === XMLHttpRequest.DONE) quietly(end);
      },
      { signal },
    );
    return end;
  }
}

const isPromise = (value: unknown): value is Promise<Response> =>
  // Some libraries replace Promise, so "instanceof" doesn't work.
  typeof (value as Promise<Response> | undefined)?.then === "function";

/** A page can stop a stream halfway, and with a copy of it the server wouldn't notice. */
const isJson = (type: string) => /[/+]json\b(?!-)/.test(type);
const isText = (type: string) => isJson(type) || /text\/plain|urlencoded/.test(type);

const redirect = (isRedirected: boolean) => (isRedirected ? { isRedirected } : {});

/** Not from things that can only be read once, because then the page couldn't send them. */
function readType(headers: HeadersInit | undefined): string {
  const isSafe =
    headers instanceof Headers ||
    Array.isArray(headers) ||
    (headers && Object.getPrototypeOf(headers) === Object.prototype);
  return (isSafe && new Headers(headers).get("content-type")) || "";
}

const notShown = (type: string): Body => ({
  text: `Not shown: ${type.split(";")[0] || "unknown type"}`,
  isJson: false,
  isWhole: false,
});

const readForm = async (from: Request) =>
  hideInFields((await from.formData()) as Iterable<[string, unknown]>);

/** Reads no more than needed. The rest still gets to the page. */
async function readStart(from: Request | Response, type: string): Promise<Body | undefined> {
  const reader = from.body?.getReader();
  if (!reader) return undefined;
  const decoder = new TextDecoder();
  let text = "";
  while (text.length < MAX_READ) {
    const { done, value } = await reader.read();
    if (done) return hideInBody(text + decoder.decode(), type);
    text += decoder.decode(value, { stream: true });
  }
  reader.cancel().catch(() => {});
  return hideInBody(text, type, true);
}

function setSent(request: FlowRequest, body: BodyInit | Document, type: string) {
  let sent: Body | undefined;
  if (typeof body === "string") sent = hideInBody(body, type, body.length > MAX_READ);
  else if (body instanceof URLSearchParams || body instanceof FormData) {
    sent = hideInFields(body as Iterable<[string, unknown]>);
  } else sent = notShown(type || "a file");
  if (sent) request.sent = sent;
}

function readAnswer(from: XMLHttpRequest, size: number): Body | undefined {
  const type = from.getResponseHeader("content-type") ?? "";
  if (size > MAX_READ && isText(type)) return hideInBody("…", type, true);
  if (from.responseType === "json") return hideInJson(from.response);
  if (from.responseType !== "" && from.responseType !== "text") return notShown(type);
  const { responseText } = from;
  return hideInBody(responseText, type, responseText.length > MAX_READ);
}
