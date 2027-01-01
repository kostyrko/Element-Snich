import { formatBytes, formatTime, MAX_MINUTES, MAX_MS, type Video } from "../video/state.ts";
import { create } from "./elements.ts";
import type { Ui } from "./ui.ts";

export interface VideoActions {
  startVideo: () => void;
  stopVideo: () => void;
  deleteVideo: () => void;
  openPackage: () => void;
}

export const VIDEO_HINT = `Chrome asks which tab to record. A video shows everything on that tab, private data too. It stays on this computer. Up to ${MAX_MINUTES} minutes.`;

const NOT_RECORDED = "The video wasn't recorded.";

/** One row that says how far the video is. It is there for bug reports and for scenarios. */
export function createVideoPart(ui: Ui, actions: VideoActions) {
  let video: Video | undefined;
  let isOffered = false;
  let isDeleting = false;
  /** The scenario's own Stop button ends the video too. */
  let isWithScenario = false;
  let timer: ReturnType<typeof setInterval> | undefined;

  const text = create("p", "");
  // The second click of a double click would start what the first one stopped.
  const once = (work: () => void) => (clicks: number) => {
    if (clicks < 2) work();
    hadFocus = clicks === 0;
  };
  /** With the keyboard, the next button takes the focus of the one that goes away. */
  let hadFocus = false;
  const start = ui.button("Record video", once(actions.startVideo));
  const stop = ui.button("Stop video", once(actions.stopVideo));
  const watch = ui.button("Watch", once(actions.openPackage), "quiet");
  const remove = ui.button(
    "Delete video",
    (clicks) => {
      // The second click of a double click must not confirm.
      if (isDeleting && clicks > 1) return;
      if (isDeleting) actions.deleteVideo();
      isDeleting = !isDeleting;
      hadFocus = clicks === 0;
      render();
    },
    "quiet",
  );
  const buttons = create("div", "buttons", start, stop, watch, remove);
  const usePage = create("p", "hint", "Press Esc to use the page. The video goes on.");
  const help = ui.help("video", "How Video works");
  const element = create("div", "video", text, buttons, usePage, help);
  render();

  function render() {
    const state = video?.state;
    const isOn = state === "asking" || state === "recording";
    element.hidden = !video && !isOffered;
    // A long hint needs the whole width. How far the video is doesn't.
    element.classList.toggle("is-short", isOn || (state === "ready" && !video?.isOld));
    start.hidden = isOn || state === "ready";
    start.textContent = state === "failed" ? "Try again" : "Record video";
    // Only before it starts, so that the row stays small.
    help.hidden = video !== undefined;
    stop.hidden = !isOn || (state === "recording" && isWithScenario);
    stop.textContent = state === "asking" ? "Cancel video" : "Stop video";
    usePage.hidden = state !== "recording" || isWithScenario;
    watch.hidden = remove.hidden = state !== "ready";
    if (state !== "ready") isDeleting = false;
    remove.textContent = isDeleting ? "Really delete the video?" : "Delete video";
    text.className = state === "recording" ? "recording" : "hint";
    text.textContent = describe();
  }

  function describe(): string {
    if (!video) return VIDEO_HINT;
    const length = `${formatTime(video.ms)}, ${formatBytes(video.bytes)}`;
    switch (video.state) {
      case "asking":
        return "Choose the tab in Chrome's window.";
      case "failed":
        return NOT_RECORDED;
      case "ready":
        return video.isOld
          ? `${NOT_RECORDED} The one before is still here: ${length}`
          : `Video: ${length}`;
      case "recording":
        return `Video: ${formatTime(Date.now() - video.startedAt)} of ${formatTime(MAX_MS)}`;
    }
  }

  function close() {
    clearInterval(timer);
    timer = undefined;
  }

  return {
    element,
    close,
    /** `offered` is true when the tester chose video for this session. */
    show(next: Video | undefined, offered: boolean, withScenario: boolean) {
      const hasChanged = next?.state !== video?.state;
      video = next;
      isWithScenario = withScenario;
      isOffered = offered;
      close();
      if (video?.state === "recording") timer = setInterval(render, 1000);
      render();
      if (!hasChanged) return;
      if (video) ui.announce(video.state === "recording" ? "Recording the video" : describe());
      if (hadFocus) [start, stop, watch].find(({ hidden }) => !hidden)?.focus();
    },
  };
}
