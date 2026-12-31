// Chrome grants access to one tab when the person clicks the icon.
chrome.action.onClicked.addListener(async (tab) => {
  if (tab.id === undefined) return;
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
});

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
