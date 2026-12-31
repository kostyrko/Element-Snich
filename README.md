# Element Snitch

Point at an element on a web page, click it, and copy its measurements as a bug report.

Element Snitch is a Chrome extension for manual testers. It works locally, with no account and no AI service. It copies the report as Markdown, JSON or a prompt for an AI assistant.

[Website](https://kostyrko.github.io/Element-Snich/), with an example you can try without installing anything.

## Install

The easiest way is the download on the [website](https://kostyrko.github.io/Element-Snich/#install). To build it yourself, you need [Node.js](https://nodejs.org) 26 or newer and Chrome 128 or newer. In this folder, run:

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

Alt+Up and Alt+Down do the same as **Parent** and **Back to child**.

### Check an element

Each check adds its result to the report. Untick **Include in report** to leave it out.

- **Similar** compares the element with others of its kind on the page, and marks the ones that differ. It helps when there is no design to compare with.
- **Accessibility** runs [axe-core](https://github.com/dequelabs/axe-core) on the element: contrast, a missing name, target size and other WCAG A and AA rules. Automatic checks find only some problems.
- **States** records how the element looks normally, on hover, with focus, pressed and disabled, while you bring about each state. The page doesn't get the clicks you make on the element while recording.

**Pick from screen**, under **Colour**, reads the colour that is really drawn. It only works on secure pages. **Add to report** offers the element's text, its test ID and a screenshot.

### Collect findings in a session

Choose **Add to session** instead of copying, and go on with the next element, also on other pages. The number on the icon is the number of findings. **Session** lists them, and copies them as one report. They stay on your computer until you choose **Clear session**.

### Retest a fix

1. Choose **Retest** and paste a report or a whole session, in any of the three formats.
2. Every finding with an expected result shows Fail, Not found, Other page, Can't compare, Check by eye or Pass. **Check by eye** means that something needs a person: what you wrote in words, or a value that depends on the pointer.
3. If the page has changed so much that the element isn't found, choose **Pick it** and click it.

## What the report contains

The element type, its size, the window size, the device pixel ratio, a fixed list of CSS properties and what you typed. It also has the element's place on the page, such as the third button in a form, so that it can be found again for a retest.

By default the report contains no page text, form values, HTML, class names or addresses. You can add these yourself, and you see them before you copy:

- the element's text or field value, for one report. Passwords are never offered
- the element's test ID, if it is unique, for one report
- page addresses, without parameters, for a whole session. Retest then knows which findings belong to another page.

A screenshot is copied or saved separately. It is never part of the text or the session.

## Limits

- Values are computed styles. They don't show which CSS rule set them, and a font list doesn't prove which font drew the text.
- A page that listens for presses on `window` before the inspector opens still sees them.
- Elements inside frames and closed shadow roots can't be picked. You get the frame or the host element, and the panel says so.
- Esc doesn't reach the inspector while the keyboard focus is inside a frame. Use **Close** or the icon.
- Retest finds an element by its test ID or its place on the page. If the page puts another element of the same type in that place, the result is about that element. The numbers on the page show what was measured.
- The consistency check looks at one page, and only at what is visible now.
- Chrome's own pages and the Chrome Web Store don't allow extensions. The icon shows a message there.

## Develop

`npm run test:browser` also builds `dist-test`, which is the same extension with an open shadow root, so that the tests can look into the panel. Don't install that one: scripts on a page could read what you type.

| Command                | What it does                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `npm run build`        | Builds the extension into `dist`                                                         |
| `npm run site`         | Builds the website into `_site`, with the extension as a download                        |
| `npm test`             | Runs every check below                                                                   |
| `npm run check`        | Checks types, formatting and lint rules                                                  |
| `npm run test:unit`    | Tests the report texts and comparisons                                                   |
| `npm run test:browser` | Tests the built extension in Chromium. Run `npx playwright install chromium` once first. |
| `npm run format`       | Fixes formatting                                                                         |

| Part                                                   | What it does                                                                            |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| `src/background.ts`                                    | Injects the inspector, loads axe-core, captures the tab and counts findings on the icon |
| `src/page/picker.ts`                                   | Holds the state and handles all pointer and keyboard events                             |
| `src/page/snapshot.ts`                                 | Reads an element's size and styles once                                                 |
| `src/page/expected.ts`                                 | Reads what the tester typed the way the browser would                                   |
| `src/page/report.ts`                                   | Compares values and writes the three formats                                            |
| `src/page/overlay.ts`                                  | Draws the outline, layers, tooltip and marks in a closed shadow root                    |
| `src/page/element-view.ts`                             | The panel for a picked element                                                          |
| `src/page/pick-view.ts`                                | The small panel while picking, with the session and the retest                          |
| `src/page/locator.ts`                                  | Writes down an element's place on the page, and finds it again                          |
| `src/page/retest.ts`, `retest-run.ts`                  | Reads earlier reports, and compares them with the page                                  |
| `src/page/similar.ts`, `accessibility.ts`, `states.ts` | The three checks                                                                        |
| `src/page/session.ts`                                  | Keeps findings in the extension's storage                                               |
| `src/page/logo.ts`                                     | The logo, for the panel and the icons                                                   |
| `src/page/dom.ts`                                      | Questions about the page: parents, dialogs, frames, test IDs                            |
| `site/`, `scripts/site.ts`                             | The website, with the real inspector as its example                                     |
| `tests/control-page/`                                  | A page whose correct numbers are set in its own CSS                                     |

[axe-core](https://github.com/dequelabs/axe-core) is under the Mozilla Public License 2.0. The build puts its licence next to it.

The product name people see is set in `public/manifest.json`. `node scripts/icons.ts` draws the icons, and `scripts/pictures.ts` takes the website's pictures.

Every push to `main` publishes the website, with the current extension as its download. GitHub Pages must be set to **GitHub Actions** in the repository's settings.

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
| `storage`   | Keeps the findings of a test session on your computer           |
