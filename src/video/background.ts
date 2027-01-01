// The background script's part of a recording: it opens the hidden page that records, and says in
// Chrome's storage how far it is, because every open panel can read that.
import { deleteFile, listFiles, pictureOf, VIDEO, writeFile } from "./files.ts";
import type { RecorderMessage, Video } from "./state.ts";

const ACCESS = { permissions: ["offscreen" as const] };

const readVideo = async () => (await chrome.storage.local.get<{ video?: Video }>("video")).video;
const saveVideo = (video: Video) => chrome.storage.local.set({ video });
const EMPTY = { startedAt: 0, ms: 0, bytes: 0, type: "" };

/** One after another, because two panels can ask at the same time. */
function inOrder(work: () => Promise<unknown>): Promise<unknown> {
  const done = last.then(work);
  last = done.catch(() => {});
  return done;
}
let last: Promise<unknown> = Promise.resolve();

/** Chrome allows this access without a question, but only right after a click. */
async function askAndStart(tabId: number | undefined) {
  if (!(await chrome.permissions.request(ACCESS))) throw new Error("No access");
  await inOrder(() => start(tabId));
}

async function start(tabId: number | undefined) {
  const old = await readVideo();
  if (isGoingOn(old)) return;
  const previous = old?.state === "ready" ? old : undefined;
  await saveVideo({ ...EMPTY, state: "asking", tabId, previous });
  try {
    await closeRecorder();
    await chrome.offscreen.createDocument({
      url: "recorder.html",
      reasons: ["DISPLAY_MEDIA" as chrome.offscreen.Reason],
      justification: "Records the tab that the tester chooses.",
    });
    await tellRecorder("start");
  } catch {
    await goBack(true);
  }
}

const isGoingOn = (video: Video | undefined) =>
  video?.state === "asking" || video?.state === "recording";

async function stop() {
  const video = await readVideo();
  if (!isGoingOn(video)) return;
  if (!(await hasRecorder())) await goBack(true);
  else if (video?.state === "recording") await tellRecorder("stop");
  // Closing the page also closes Chrome's window for choosing a tab.
  else await goBack(false);
}

const tellRecorder = (type: "start" | "stop") =>
  chrome.runtime.sendMessage({ to: "recorder", type } satisfies RecorderMessage);

/** There is no new video. The one before is still there, if there was one. */
async function goBack(isFailed: boolean) {
  const previous = (await readVideo())?.previous;
  if (previous) await saveVideo({ ...previous, isOld: isFailed });
  else if (isFailed) await saveVideo({ ...EMPTY, state: "failed" });
  else await chrome.storage.local.remove("video");
  await finish();
}

async function remove() {
  await chrome.storage.local.remove("video");
  await deleteFile(VIDEO);
}

/** Gives the access back until the next recording. */
async function finish() {
  await closeRecorder();
  await chrome.permissions.remove(ACCESS);
}

/** Without the access this part of Chrome is missing, or it fails when it was there before. */
async function hasRecorder(): Promise<boolean> {
  try {
    return await chrome.offscreen.hasDocument();
  } catch {
    return false;
  }
}

async function closeRecorder() {
  if (await hasRecorder()) await chrome.offscreen.closeDocument();
}

/** A recording that was going on when Chrome or the extension was closed is lost. */
async function forgetUnfinished() {
  if (isGoingOn(await readVideo()) && !(await hasRecorder())) await goBack(true);
}
inOrder(forgetUnfinished).catch(() => {});

/** Pictures whose finding is gone. */
export async function tidyPictures() {
  const keys = Object.keys(await chrome.storage.local.get(null));
  const wanted = new Set(
    keys
      .filter((key) => key.startsWith(FINDING))
      .map((key) => pictureOf(key.slice(FINDING.length))),
  );
  for (const name of await listFiles()) {
    if (name !== VIDEO && !wanted.has(String(name))) await deleteFile(String(name));
  }
}
const FINDING = "finding:";

/** Not with fetch(), which the extension's own security policy blocks. */
async function keepPicture(id: string, url: string) {
  const text = atob(url.slice(url.indexOf(",") + 1));
  const bytes = Uint8Array.from(text, (letter) => letter.charCodeAt(0));
  await writeFile(pictureOf(id), new Blob([bytes], { type: "image/png" }));
}

/** Returns undefined when the message is about something else. */
export function onVideoMessage(
  message:
    | RecorderMessage
    | { type: "start-video" | "stop-video" | "delete-video" | "tidy-pictures" }
    | { type: "picture"; id: string; url: string },
  tabId: number | undefined,
): Promise<unknown> | undefined {
  switch (message.type) {
    case "start-video":
      return askAndStart(tabId);
    case "stop-video":
      return inOrder(stop);
    case "delete-video":
      return inOrder(remove);
    case "tidy-pictures":
      return inOrder(tidyPictures);
    case "picture":
      return inOrder(() => keepPicture(message.id, message.url));
    case "video-started":
      return inOrder(async () => {
        const { startedAt } = message;
        const video = await readVideo();
        if (video?.state === "asking") await saveVideo({ ...video, state: "recording", startedAt });
      });
    case "video-ready":
      return inOrder(async () => {
        const { startedAt, ms, bytes, mime } = message;
        const tab = (await readVideo())?.tabId;
        await saveVideo({ state: "ready", startedAt, ms, bytes, type: mime, tabId: tab });
        await finish();
      });
    case "video-failed":
      return inOrder(() => goBack(true));
    default:
      return undefined;
  }
}
