// Runs the real inspector on this page. An extension has the "chrome" functions it needs, and a
// page doesn't, so this gives it small ones that keep everything in this tab until it closes.
// The page has its own instructions, so the panel doesn't start with them.
const stored = new Map([["introSeen", true]]);
const listeners = new Set();
// Later, as in Chrome. Until then the inspector can still be in the middle of its own changes.
const changed = () =>
  setTimeout(() => {
    for (const listener of listeners) listener({});
  });

const addScript = (src) =>
  new Promise((done, fail) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = done;
    script.onerror = fail;
    document.head.append(script);
    script.remove();
  });

globalThis.chrome = {
  dom: { openOrClosedShadowRoot: (element) => element.shadowRoot },
  runtime: {
    // Only the installed extension can take a picture of the page.
    sendMessage: async (message) => {
      if (message === "load-axe") await addScript("axe.js");
      if (message.type === "watch") {
        await Promise.all(message.names.map((name) => addScript(`watch-${name}.js`)));
      }
      if (message.type === "record" && message.isOn && message.requests) {
        if (message.requests === "contents") await addScript("watch-contents.js");
        await addScript("watch-flow.js");
      }
      if (message.type === "recording-tab") return { isHere: false, typed: [] };
      if (message.type === "open-docs") open(`docs.html#${message.topic}`, "_blank", "noopener");
      if (message.type === "reload") location.reload();
    },
  },
  storage: {
    local: {
      get: async () => structuredClone(Object.fromEntries(stored)),
      set: async (items) => {
        for (const [key, value] of Object.entries(items)) stored.set(key, structuredClone(value));
        changed();
      },
      remove: async (keys) => {
        for (const key of [keys].flat()) stored.delete(key);
        changed();
      },
      onChanged: {
        addListener: (listener) => listeners.add(listener),
        removeListener: (listener) => listeners.delete(listener),
      },
    },
  },
};

const message = document.querySelector("[data-message]");
document.querySelector("[data-start]").addEventListener("click", async () => {
  message.textContent = "";
  try {
    await addScript("inspector.js");
  } catch {
    message.textContent = "It didn’t load. Check your connection and try again.";
  }
});

const sample = document.querySelector("[data-sample]");
const fix = document.querySelector("[data-fix]");
fix.addEventListener("click", () => {
  const isFixed = sample.toggleAttribute("data-fixed");
  fix.textContent = isFixed ? "Break it again" : "Fix the page";
});
