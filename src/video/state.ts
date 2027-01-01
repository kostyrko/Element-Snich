/** The video of the tab, as the panel and the package see it. The file itself is in files.ts. */
export interface Video {
  /** "asking" while Chrome's window for choosing a tab is open. */
  state: "asking" | "recording" | "ready" | "failed";
  /** In milliseconds since 1970. */
  startedAt: number;
  /** How long it is, when it is ready. */
  ms: number;
  bytes: number;
  type: string;
  /** The tab where it was started. Problems of other tabs don't belong to it. */
  tabId?: number | undefined;
  /** The one before. It comes back when this one fails. */
  previous?: Video | undefined;
  /** The new one failed, and this is the one before. */
  isOld?: boolean;
}

export const MAX_MINUTES = 5;
export const MAX_MS = MAX_MINUTES * 60_000;

/** Between the background script and the page that records. */
export type RecorderMessage =
  | { to: "recorder"; type: "start" | "stop" }
  | { type: "video-started"; startedAt: number }
  | { type: "video-ready"; startedAt: number; ms: number; bytes: number; mime: string }
  | { type: "video-failed" };

/** Longer than this without a tick, and the computer was asleep. */
export const ASLEEP_MS = 90_000;

/** Such as 1:05. */
export function formatTime(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export const formatBytes = (bytes: number) =>
  bytes < 1000
    ? `${bytes} bytes`
    : bytes < 1_000_000
      ? `${Math.round(bytes / 1000)} KB`
      : `${(bytes / 1_000_000).toFixed(1)} MB`;

export const extensionOf = (mime: string) => (mime.startsWith("video/mp4") ? "mp4" : "webm");
