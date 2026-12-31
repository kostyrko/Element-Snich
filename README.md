# Element Snitch

Point at an element on a web page, click it, and copy its measurements as a bug report.

Element Snitch is a Chrome extension for manual testers. It works locally, with no account and no AI service. It copies the report as Markdown, JSON or a prompt for an AI assistant.

## Install

You need [Node.js](https://nodejs.org) 26 or newer and Chrome 128 or newer. In this folder, run:

```bash
npm install
npm run build
```

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Choose **Load unpacked** and select the `dist` folder.

After you change the code, run `npm run build` again and press the reload arrow on `chrome://extensions`.

## Use

1. Open a website and click the Element Snitch icon.
2. Move the pointer. An outline and a tooltip show the element, its size, font size and colours.
3. Click an element. The page doesn't receive that click. **Parent** and **Back to child** move between nested elements.
4. Say what is wrong. Write it in **Expected result**, or choose **Expect** next to a value and type the right one. You can type `14`, `#fff` or `bold`, and the panel says how it differs.
5. Choose a format and **Copy report**. If the browser blocks copying, the report is selected so you can copy it yourself.
6. Press Esc, or click the icon again, to close it. If you are typing, the first Esc only leaves the field.

Values stay as they were when you picked the element. The panel says when the page has changed since then. Choose **Refresh values** to measure again.

## What the report contains

The element type, its size, the window size, the device pixel ratio, a fixed list of CSS properties and what you typed. The element's test ID is added only if it is unique and you tick the box. The report never contains page text, form values, HTML or addresses.

## Limits

- Values are computed styles. They don't show which CSS rule set them, and a font list doesn't prove which font drew the text.
- A page that listens for presses on `window` before the inspector opens still sees them.
- Elements inside frames and closed shadow roots can't be picked. You get the frame or the host element, and the panel says so.
- Esc doesn't reach the inspector while the keyboard focus is inside a frame. Use **Close** or the icon.
- Scripts on the page could read what you type in the panel.
- Chrome's own pages and the Chrome Web Store don't allow extensions. The icon shows a message there.

## Develop

| Command                | What it does                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `npm run build`        | Builds the extension into `dist`                                                         |
| `npm test`             | Runs every check below                                                                   |
| `npm run check`        | Checks types, formatting and lint rules                                                  |
| `npm run test:unit`    | Tests the report texts and comparisons                                                   |
| `npm run test:browser` | Tests the built extension in Chromium. Run `npx playwright install chromium` once first. |
| `npm run format`       | Fixes formatting                                                                         |

| Part                   | What it does                                                 |
| ---------------------- | ------------------------------------------------------------ |
| `src/background.ts`    | Injects the inspector when you click the icon                |
| `src/page/picker.ts`   | Holds the state and handles all pointer and keyboard events  |
| `src/page/snapshot.ts` | Reads an element's size and styles once                      |
| `src/page/expected.ts` | Reads what the tester typed the way the browser would        |
| `src/page/report.ts`   | Compares values and writes the three formats                 |
| `src/page/overlay.ts`  | Draws the outline and tooltip in a shadow root               |
| `src/page/panel.ts`    | The panel                                                    |
| `src/page/dom.ts`      | Questions about the page: parents, dialogs, frames, test IDs |
| `tests/control-page/`  | A page whose correct numbers are set in its own CSS          |

The product name people see is set in `public/manifest.json`. `node scripts/icons.ts` draws the icons.

### How the tests click the icon

Playwright has no command for the toolbar icon. The tests use `Extensions.triggerAction` from the Chrome DevTools Protocol, which runs the real action and grants `activeTab`. That command is experimental, so a Chromium update may break it. Each test starts in a fresh profile.

### See a test catch a regression

This serves the control page with 16 px text instead of 14 px. I01 must fail:

```bash
CONTROL_FONT_SIZE=16px npm run test:browser
```

### Permissions

| Permission  | Why                                                             |
| ----------- | --------------------------------------------------------------- |
| `activeTab` | Reads the current page, only after you open the inspector there |
| `scripting` | Adds the inspector to that page                                 |
