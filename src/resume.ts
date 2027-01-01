// Runs at the start of each page while a scenario is recorded, so that recording goes on there.
chrome.runtime.sendMessage({ type: "page-loaded" });
