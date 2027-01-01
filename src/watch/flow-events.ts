// What the watcher in the page's own world and the inspector tell each other.
import type { Body } from "./private.ts";

/** A page can hear these events too. They only hold what the page itself did. */
export const FLOW = "element-snitch:flow";
/** Asks for what the watcher has so far, or turns it off. */
export const FLOW_ASK = "element-snitch:flow-ask";
export const CONTENTS = "element-snitch:contents";
/** `list` has no contents of requests. */
export type FlowMode = "off" | "list" | "contents";

export interface FlowRequest {
  kind: "request";
  id: string;
  /** When it was sent, in milliseconds since 1970. */
  at: number;
  method: string;
  /** Without parameters. The page's own server is left out. */
  address: string;
  status?: number;
  /** Why there is no status. */
  problem?: string;
  ms?: number;
  isRedirected?: boolean;
  parameters?: Body;
  sent?: Body;
  received?: Body;
}
