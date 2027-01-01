import type { Typed } from "./page/typed.ts";
import { onVideoMessage, tidyPictures } from "./video/background.ts";
import { keepProblems } from "./video/problems.ts";
import type { WatcherName } from "./watch/collect.ts";

// Chrome grants access to one tab when the person clicks the icon.
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
  // Not after a reload that the tester cancelled. A slow one is still going.
  if (tab.status !== "loading") stopWaiting();
  try {
    // Only the main frame. Injecting it again closes the inspector. See src/page/main.ts.
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["inspector.js"] });
  } catch {
    await explainBlocked(tab.id);
  }
});

async function explainBlocked(tabId: number) {
  await chrome.action.setPopup({ tabId, popup: "blocked.html" });
  try {
    await chrome.action.openPopup();
  } catch {
    // The window lost focus. The badge and tooltip still say that something is wrong.
    await chrome.action.setBadgeText({ tabId, text: "!" });
    await chrome.action.setTitle({
      tabId,
      title: "Chrome doesn't let extensions run on this page",
    });
  } finally {
    await chrome.action.setPopup({ tabId, popup: "" });
  }
}

// What the inspector can't do from inside the page.
chrome.runtime.onMessage.addListener((message, { tab }, respond) => {
  // A page that is going away has no tab any more.
  if (message.type === "page-left") noticePause();
  const video = onVideoMessage(message, tab?.id);
  if (video) {
    video.then(
      () => respond(true),
      () => respond(false),
    );
    return true;
  }
  if (tab?.id === undefined) return;
  if (message === "load-axe") {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["axe.js"] }).then(
      () => respond(true),
      () => respond(false),
    );
    return true;
  }
  if (message === "capture") {
    capture(tab.id, tab.windowId).then(respond, () => respond(undefined));
    return true;
  }
  if (message.type === "watch") {
    const { id } = tab;
    // Two tabs can ask at the same time, and Chrome keeps one list for all of them.
    lastWatch = lastWatch
      .then(() => watch(id, message.names))
      .then(
        () => true,
        () => false,
      );
    lastWatch.then(respond);
    return true;
  }
  if (message.type === "problems") keepProblems(tab.id, message.problems);
  if (message.type === "open-package") {
    chrome.tabs.create({ url: "package.html", index: tab.index + 1, openerTabId: tab.id });
  }
  if (message.type === "open-docs") {
    const url = `docs/docs.html#${message.topic}`;
    chrome.tabs.create({ url, index: tab.index + 1, openerTabId: tab.id });
  }
  if (message.type === "reload") reloadAndOpen(tab.id);
  if (message.type === "record") {
    record(tab.id, message.isOn, message.requests).then(
      () => respond(true),
      () => respond(false),
    );
    return true;
  }
  if (message.type === "page-loaded") goOnRecording(tab.id);
  if (message.type === "typed") {
    lastTyped = lastTyped.then(() => keepTyped(message.typed)).catch(() => {});
  }
  if (message.type === "recording-tab") {
    const { id } = tab;
    lastTyped
      .then(() => chrome.storage.session.get(["recordingTab", "typed"]))
      .then(({ recordingTab, typed = [] }) => {
        const isHere = recordingTab === id;
        respond({ isHere, typed: isHere ? typed : [] });
      });
    return true;
  }
});

async function unregister(id: string) {
  const old = await chrome.scripting.getRegisteredContentScripts({ ids: [id] });
  if (old.length > 0) await chrome.scripting.unregisterContentScripts({ ids: [id] });
}

/** While a scenario is recorded, the inspector opens again on each new page in that tab. */
async function record(tabId: number, isOn: boolean, requests?: "list" | "contents") {
  stopNoticing();
  await chrome.action.setBadgeText({ tabId });
  await chrome.action.setTitle({ tabId, title: "Open Element Snitch" });
  await unregister("resume");
  await unregister("flow");
  const { recordingTab, recordingSince } = await chrome.storage.session.get([
    "recordingTab",
    "recordingSince",
  ]);
  await chrome.storage.session.set({
    recordingTab: isOn ? tabId : undefined,
    // It goes on when the tab opens another page.
    recordingSince: isOn && recordingTab === tabId ? recordingSince : Date.now(),
  });
  if (!isOn) {
    lastTyped = lastTyped.then(() => chrome.storage.session.remove("typed"));
    return;
  }
  await chrome.scripting.registerContentScripts([
    {
      id: "resume",
      matches: ["http://*/*", "https://*/*"],
      js: ["resume.js"],
      runAt: "document_start",
      persistAcrossSessions: false,
    },
  ]);
  if (!requests) return;
  const js = [...(requests === "contents" ? ["watch-contents.js"] : []), "watch-flow.js"];
  await runInPage("flow", tabId, js);
}

/**
 * What the tester types, so that the next pages of the recording can hide it too. This storage is
 * only in memory, and it is emptied when the recording stops.
 */
async function keepTyped(next: Typed) {
  const { typed = [] } = await chrome.storage.session.get<{ typed?: Typed[] }>("typed");
  await chrome.storage.session.set({ typed: [...typed, next].slice(-1000) });
}
let lastTyped: Promise<unknown> = Promise.resolve();

const readRecordingTab = async () =>
  (await chrome.storage.session.get("recordingTab")).recordingTab as number | undefined;

async function goOnRecording(tabId: number) {
  if ((await readRecordingTab()) !== tabId) return;
  wentOnAt = Date.now();
  stopNoticing();
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["inspector.js"],
    // A slow page can be used before all of it is there.
    injectImmediately: true,
  });
}

/** On another site Chrome wants a new click on the icon, so the icon has to say so. */
async function noticePause() {
  const tabId = await readRecordingTab();
  // The page that was left can say so after the next one has already gone on.
  if (tabId === undefined || Date.now() - wentOnAt < 500) return;
  stopNoticing();
  const notice = async (updatedId: number, { status }: { status?: string }) => {
    if (updatedId !== tabId || status !== "complete") return;
    stopNoticing();
    await chrome.action.setBadgeText({ tabId, text: "II" });
    await chrome.action.setTitle({ tabId, title: "Recording paused. Click to go on" });
  };
  let isNoticing = true;
  stopNoticing = () => {
    isNoticing = false;
    chrome.tabs.onUpdated.removeListener(notice);
  };
  chrome.tabs.onUpdated.addListener(notice);
  // The next page can be there already. Chrome clears the sign when a page comes, so wait a moment.
  setTimeout(async () => {
    if (isNoticing) await notice(tabId, await chrome.tabs.get(tabId));
  }, 500);
}
let stopNoticing = () => {};
let wentOnAt = 0;

let lastWatch: Promise<unknown> = Promise.resolve();

/**
 * Starts the watchers in this page, and at the very start of the next ones. Chrome only runs them
 * in a tab where the person clicked the icon, and until that tab goes to another site.
 */
async function watch(tabId: number, names: WatcherName[]) {
  await unregister("watch");
  const js = names.map((name) => `watch-${name}.js`);
  if (js.length > 0) await runInPage("watch", tabId, js);
}

/** Runs scripts in the page's own world, now and at the very start of the next pages. */
async function runInPage(id: string, tabId: number, js: string[]) {
  await chrome.scripting.registerContentScripts([
    {
      id,
      matches: ["http://*/*", "https://*/*"],
      js,
      world: "MAIN",
      runAt: "document_start",
      persistAcrossSessions: false,
    },
  ]);
  await chrome.scripting.executeScript({
    target: { tabId },
    files: js,
    world: "MAIN",
    injectImmediately: true,
  });
}

/** Opens the inspector again after the reload, with what happened in the meantime. */
async function reloadAndOpen(tabId: number) {
  stopWaiting();
  const open = (updatedId: number, { status }: { status?: string }) => {
    if (updatedId !== tabId || status !== "loading") return;
    stopWaiting();
    chrome.scripting.executeScript({ target: { tabId }, files: ["inspector.js"] }).catch(() => {});
  };
  // The page can ask "Leave site?", and the tester can say no.
  const timer = setTimeout(() => stopWaiting(), 20_000);
  stopWaiting = () => {
    clearTimeout(timer);
    chrome.tabs.onUpdated.removeListener(open);
  };
  chrome.tabs.onUpdated.addListener(open);
  await chrome.tabs.reload(tabId);
}
let stopWaiting = () => {};

/** Chrome captures whatever tab is in front, so make sure that it is still the one that asked. */
async function capture(tabId: number, windowId: number): Promise<string | undefined> {
  const isInFront = async () => (await chrome.tabs.get(tabId)).active;
  if (!(await isInFront())) return undefined;
  const picture = await chrome.tabs.captureVisibleTab(windowId, { format: "png" });
  return (await isInFront()) ? picture : undefined;
}

// The number of findings in the test session.
async function updateBadge() {
  const keys = Object.keys(await chrome.storage.local.get(null));
  const count = keys.filter((key) => key.startsWith("finding:")).length;
  await chrome.action.setBadgeText({ text: count > 0 ? String(count) : "" });
}
chrome.storage.local.onChanged.addListener(updateBadge);
chrome.runtime.onStartup.addListener(updateBadge);
chrome.runtime.onInstalled.addListener(updateBadge);
chrome.runtime.onStartup.addListener(tidyPictures);
