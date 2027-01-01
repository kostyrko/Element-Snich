// Collects requests and page changes while a scenario is recorded.
import { FLOW, FLOW_ASK, type FlowMode } from "../watch/flow-events.ts";
import type { Body } from "../watch/private.ts";
import { createChangeWatcher } from "./changes.ts";
import { expectationFor } from "./expected-results.ts";
import type { FlowChange, FlowEntry, FlowRequest } from "./flow.ts";
import { placeholderOf, withoutTyped } from "./typed.ts";

const MAX_TEXT = 500;

export function createFlowRecorder(add: (entry: FlowEntry) => void) {
  let mode: FlowMode = "off";
  const changes = createChangeWatcher(add, expectationFor);
  let path = location.pathname;

  function onRequest(event: Event) {
    const request = readRequest((event as CustomEvent).detail, mode === "contents");
    if (request && mode !== "off") add(request);
  }

  /** Many pages change their address without loading again. */
  function onAddress() {
    if (path === location.pathname) return;
    path = location.pathname;
    add(openedPage(`address-${Date.now()}`, Date.now(), `The address is now ${path}`));
  }

  return {
    set(next: FlowMode) {
      if (next === mode) return;
      const wasOff = mode === "off";
      mode = next;
      if (mode === "off") {
        window.removeEventListener(FLOW, onRequest);
        window.navigation.removeEventListener("currententrychange", onAddress);
        changes.stop();
      } else if (wasOff) {
        path = location.pathname;
        window.addEventListener(FLOW, onRequest);
        window.navigation.addEventListener("currententrychange", onAddress);
        changes.start();
      }
      window.dispatchEvent(new CustomEvent(FLOW_ASK, { detail: mode }));
    },
    onStep: changes.onStep,
    /** The tester came to this page while recording. */
    addVisit() {
      const [visit] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
      const status = visit?.responseStatus ? `: status ${visit.responseStatus}` : "";
      const at = Math.ceil(performance.timeOrigin) + 1;
      add(openedPage(`visit-${at}`, at, `The page ${location.pathname} opened${status}`));
    },
  };
}

const openedPage = (id: string, at: number, text: string): FlowChange => ({
  kind: "change",
  id,
  at,
  text: withoutTyped(text),
  path: withoutTyped(location.pathname),
});

/** The page could send events like ours, so nothing in them is taken for granted. */
function readRequest(detail: unknown, withContents: boolean): FlowRequest | undefined {
  try {
    const { kind, id, at, method, address, ...rest } = JSON.parse(String(detail));
    if (kind !== "request" || !Number.isFinite(at) || !/^[A-Z]{1,20}$/.test(method)) return;
    const text = (value: unknown) => withoutTyped(String(value).slice(0, MAX_TEXT));
    const parts = Object.fromEntries(
      (["parameters", "sent", "received"] as const).flatMap((name) => {
        const body = withContents && readBody(rest[name], name !== "received");
        return body ? [[name, body]] : [];
      }),
    );
    return {
      kind,
      id: String(id).slice(0, MAX_TEXT),
      at,
      method,
      address: text(address),
      ...(Number.isInteger(rest.status) ? { status: rest.status } : {}),
      ...(Number.isFinite(rest.ms) ? { ms: rest.ms } : {}),
      ...(rest.isRedirected === true ? { isRedirected: true } : {}),
      ...(rest.problem ? { problem: text(rest.problem) } : {}),
      ...parts,
    };
  } catch {
    return undefined;
  }
}

function readBody(value: unknown, isSent: boolean): Body | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { text, isJson, isWhole } = value as Partial<Body>;
  if (typeof text !== "string") return undefined;
  const body = { text: text.slice(0, 20_000), isJson: isJson === true, isWhole: isWhole === true };
  if (!body.isJson || !body.isWhole) return { ...body, text: withoutTyped(body.text) };
  return { ...body, text: JSON.stringify(hideTyped(JSON.parse(body.text), isSent)) };
}

/**
 * Says which field a value came from, in place of the value. Short ones, such as an age, are only
 * looked for in what was sent, because any number in an answer could be the same.
 */
function hideTyped(value: unknown, isSent: boolean): unknown {
  if (typeof value === "string" || typeof value === "number") {
    const text = String(value);
    const clean = (isSent && placeholderOf(text)) || withoutTyped(text);
    return clean === text ? value : clean;
  }
  if (Array.isArray(value)) return value.map((item) => hideTyped(item, isSent));
  if (typeof value !== "object" || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([name, item]) => [withoutTyped(name), hideTyped(item, isSent)]),
  );
}
