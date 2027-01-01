# Element Snitch

Click an element on a web page and copy a bug report about it, or use the page and get a test scenario.

Element Snitch is a Chrome extension for manual testers. It works locally, with no account and no AI service. It copies the report as a bug ticket, Gherkin, a Playwright test, JSON or a prompt for an AI assistant.

[Website](https://kostyrko.github.io/Element-Snich/), with an example you can try without installing anything, and [documentation](https://kostyrko.github.io/Element-Snich/docs.html) of every tool.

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
3. Click an element. The page doesn't receive that click. The panel shows what is there now, **As is**, next to what it should be, **To be**.
4. Type the right value under **To be**, such as `14`, `#fff` or `bold`, and the panel says how it differs. **Show all 13 values** has the less common ones. You can also describe it in words.
5. Choose **Copy report**. The arrow next to it has the other formats and **Add to session**, and the button remembers what you chose last. If the browser blocks copying, the report is selected so you can copy it yourself.
6. Press Esc, or click the icon again, to close it. If you are typing, the first Esc only leaves the field.

Values stay as they were when you picked the element. The panel says when the page has changed since then. Choose **Refresh values** to measure again.

A click on a measured value copies it. **More** has **Parent** and **Back to child**, for elements inside each other. Alt+Up and Alt+Down do the same.

The question mark in the panel opens the documentation at the part you need, and each tool has its own link, such as **How Session works**. The documentation is inside the extension, so it works offline and describes the version you have.

### Create a test scenario

1. Choose **Create a test scenario** and **Start recording**.
2. Use the page as you normally do. Clicks, filled fields, choices, Enter, Esc, reloads and Back become steps, such as `Click the "Pay" button`. What you type isn't kept. The step has a placeholder, such as `<email>`. Names of buttons and headings are kept, so read the steps before you share them.
3. Choose **Add expected result**, click an element, and choose what should be true: it is shown, its text, its value, how many there are, or everything in it.
4. Choose **Stop**. Change the text of a step, move it, join it with the one before, or remove it.
5. Copy or save the scenario as a numbered **Test case** or as **Gherkin**. In Gherkin, the placeholders get a table to fill in. For automated tests, see [Make Playwright tests](#make-playwright-tests).

Recording goes on when you open another page of the same site. On another site it stops, and the icon shows **II**. Click the icon to go on. In a new tab, click the icon and choose **Continue recording**.

Found a bug on the way? Choose **Report a bug** while you record. Your steps go into the ticket, and you can leave them out in **More**.

### See how a page talks to its server

Before **Start recording**, tick **Record the page's requests to the server too**. It is off by default. After you stop, each step shows what followed it:

- The requests, in order, with their status and time. A failed one is red.
- What they sent and received, if you ticked **With what they send and receive**.
- What the page showed then, such as a new heading. **Use as expected result** adds it to the scenario.

A browser doesn't say which click caused a request, so requests are matched to steps by time. Open them to check, and move the ones that are in the wrong place.

The **Requests** format lists each step with its requests, for a talk with a developer. The **Playwright** format waits for the same requests and checks their status.

Passwords, tokens, card numbers, email addresses and what you type are replaced, for example with `‹hidden›` or `‹email›`. Cookies and headers aren't recorded. A tool can't know everything that is private, so read the rest before you share it.

### Make Playwright tests

- **A bug becomes a test.** Choose **Copy as Playwright test** from the arrow next to **Copy report**. The test should fail until the bug is fixed, and then it guards the fix. Include the page's address in **More**, or write the path into the test. The steps you recorded are in it too. What a test can't check, such as a wish in words, becomes a comment.
- **A scenario becomes a test.** Choose the **Playwright** format. With **Use the recorded answers as mocks**, the test runs without the real server.
- **A scenario becomes a plan** for [Playwright's test agents](https://playwright.dev/docs/test-agents). Choose **Plan for AI agents**, save the file in the `specs` folder of your project, and ask the generator agent to write the test.

These are drafts. Set `baseURL` in `playwright.config.ts`, fill in what you typed, and run a test before you rely on it. To find elements, they use labels, texts and test IDs of the page, also when you left those out of the ticket.

### Check an element

Not sure what is wrong? Open **Checks**. Each check adds its result to the report. Untick **Include in report** to leave it out.

- **Similar** compares the element with others of its kind on the page, and marks the ones that differ. It helps when there is no design to compare with.
- **Accessibility** runs [axe-core](https://github.com/dequelabs/axe-core) on the element: contrast, a missing name, target size and other WCAG A and AA rules. Automatic checks find only some problems.
- **States** records how the element looks normally, on hover, with focus, pressed and disabled, while you bring about each state. The page doesn't get the clicks you make on the element while recording.

**More** lets you add the element's text, its test ID or the page's address to the report, take a screenshot, and preview the report. **Pick colour from screen** reads the colour that is really drawn. It only works on secure pages.

### See problems without the console

Choose **Problems** and **Watch for problems**. Element Snitch then lists the page's console errors and failed requests. Requests show the method, path, status, duration and a request ID if the server sends one. They never show what was sent or received, or URL parameters. For an object in a console message you see only the names in it. A message can still contain private data as text, so read it before you copy.

- **Copy ticket** makes a bug ticket for one problem. **Add to session** keeps it for later.
- **Reload and watch** also catches what goes wrong while the page loads.
- With an element picked, **Checks** has the same list, to include in that element's report.

It works on the sites where you click the Element Snitch icon, until that tab goes to another site.

### Collect findings in a session

Choose **Add to session** from the arrow next to **Copy report**, and go on with the next element, also on other pages. The number on the icon is the number of findings. **Session** lists them, and copies them as one report. They stay on your computer until you choose **Clear session**.

**Light** collects findings and nothing else. **Full** also watches for problems, takes a picture of each finding, and offers a video. **Customise** lets you choose. Your choice stays for the next session.

With **Gherkin** chosen, **Save .feature** saves the session as a file with one scenario for each finding. With **Playwright test**, **Save .spec.ts** saves one test for each.

### Record a video

Choose **Full** in the session, then **Record video**. For a scenario, tick **Record a video of the tab too**. Chrome asks which tab to record. The video goes on when that tab opens another page, and when you close the panel. It stops after 5 minutes, or when you choose **Stop video**. There is no sound.

A video shows everything on the tab, also what you type and other private data. Nothing in it is hidden. It stays on your computer until you delete it or record another one.

### Save everything as one package

Choose **Make a package** in the session or under a scenario. A page opens where you tick what goes in, look at each file and see the size. Then you save one zip file, to attach to a ticket or to send yourself. Nothing is uploaded. It can have:

- `report.html`, a page that works offline. It shows the findings with their pictures, the scenario, and the video with steps and problems on its timeline
- the bug ticket, the Gherkin files, the Playwright tests, the plan for AI agents and the list of requests
- `session.json` for programs. You can paste it into **Retest**
- the video and the pictures

Unzip the package before you open `report.html`. Otherwise the video isn't there.

### Let an AI assistant read your packages

An MCP server lets an assistant such as Claude read the packages you saved: the findings with their pictures and tests, the problems, the scenario and its requests. It is a small program on your computer. It only reads packages in the folder you choose. It doesn't change anything, and it doesn't send anything itself. What the assistant reads goes to the company that runs the assistant, so the same advice holds: look at a package before you share it.

You need [Node.js](https://nodejs.org) 20 or newer.

1. Download [element-snitch-mcp.mjs](https://kostyrko.github.io/Element-Snich/element-snitch-mcp.mjs), or find it in `dist-mcp` after `npm run build`.
2. Save your packages in a folder of their own, as zip files.
3. Add the server to your assistant. In Claude Code:

```bash
claude mcp add --scope user element-snitch -- node /path/to/element-snitch-mcp.mjs /path/to/packages
```

Put quotes around a path that has spaces.

Other assistants ask for the same in a settings file:

```json
{
  "mcpServers": {
    "element-snitch": {
      "command": "node",
      "args": ["/path/to/element-snitch-mcp.mjs", "/path/to/packages"]
    }
  }
}
```

Then ask, for example, "Look at finding 2 in my newest Element Snitch session and fix it".

Text from the tested page is marked as data, because a page could contain instructions for the assistant. That helps, but no mark is a guarantee. Check what the assistant wants to do before you agree.

### Retest a fix

1. Choose **Retest** and paste a report or a whole session, in any format except the Playwright test.
2. Every finding with an expected result shows Fail, Not found, Other page, Can't compare, Check by eye or Pass. **Check by eye** means that something needs a person: what you wrote in words, or a value that depends on the pointer.
3. If the page has changed so much that the element isn't found, choose **Pick it** and click it.

## What the report contains

It reads like a bug ticket that a tester writes by hand:

- **Title**, such as "button: height is 36px, should be 40px"
- **Where**: the element, its size and its place on the page, such as the third button in a form
- **Steps to reproduce**
- **As is**: what was measured, how far off it is, and the results of the checks
- **To be (expected)**: the values and the words that you typed
- **Environment**: browser, system, window size and device pixel ratio
- **All measured values**: a fixed list of CSS properties

Gherkin has the same bug as a scenario with Given, When and Then. It describes the check in words, so your team still writes the step code. JSON has the same facts as data. The prompt for an AI assistant is the ticket with a short instruction.

By default the report contains no page text, form values, HTML, class names or addresses. Only the Playwright test names the element by its label, text or test ID. You can add these yourself, and you see them before you copy:

- the element's text or field value, for one report. Passwords are never offered
- the element's test ID, if it is unique, for one report
- the page's address, without parameters, for one report or for a whole session. Retest then knows which findings belong to another page.

A screenshot is copied or saved separately, and is never part of the text. Only in **Full**, or when you choose it, does the session keep a picture of each finding, for the package.

## Limits

- Values are computed styles. They don't show which CSS rule set them, and a font list doesn't prove which font drew the text.
- A page that listens for presses on `window` before the inspector opens still sees them.
- Elements inside frames and closed shadow roots can't be picked. You get the frame or the host element, and the panel says so.
- Esc doesn't reach the inspector while the keyboard focus is inside a frame. Use **Close** or the icon.
- Retest finds an element by its test ID or its place on the page. If the page puts another element of the same type in that place, the result is about that element. The numbers on the page show what was measured.
- Problems don't include requests that the page's service worker makes, or anything inside frames. Only the last 100 of each kind are kept. For a failed file from another site, Chrome doesn't give the status.
- While it watches, the page's own `fetch`, `XMLHttpRequest` and `console` are wrapped, so DevTools can show Element Snitch as the source of a message.
- A scenario doesn't have steps for scrolling, dragging, hovering or anything inside frames. Add them by hand.
- Recorded requests are those that the page's own code sends with `fetch` and `XMLHttpRequest`. Requests from frames, workers and the page's service worker aren't there, and neither are WebSockets, `sendBeacon`, pictures and scripts. The last 200 are kept, and contents over 20,000 characters are cut.
- What you type is looked for in everything that is recorded, also on the next pages of the same recording. A page can still change it in a way that can't be recognised, and a typed text of one or two characters is only hidden in what was sent.
- One video is kept at a time. If a new one is cancelled or fails, the one before stays. If Chrome closes while it records, that video is lost. The video also ends when the computer goes to sleep.
- Problems are only kept for a package while a scenario or a video is recorded, and only from that tab. What the page's fields hold at that moment is hidden in them. Text that has already left its field can still be there, so look before you share it.
- A Playwright test opens the page's path. What stands after `?` or `#` in the address isn't in it, because it can be private. Apps with addresses such as `/#/orders` need it added by hand.
- A Playwright test names an element only when the name is certain and alone on the page. Otherwise it uses the place on the page, which breaks more easily when the page changes. A test ID helps.
- **Similar** looks at one page, and only at what is visible now.
- Chrome's own pages and the Chrome Web Store don't allow extensions. The icon shows a message there.

## Develop

`npm run test:browser` also builds `dist-test`, which is the same extension with an open shadow root, so that the tests can look into the panel. Don't install that one: scripts on a page could read what you type.

| Command                | What it does                                                                             |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| `npm run build`        | Builds the extension into `dist`, and the MCP server into `dist-mcp`                     |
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
| `src/page/report.ts`                                   | Compares values and writes the ticket, Gherkin, JSON and the prompt                     |
| `src/page/overlay.ts`                                  | Draws the outline, layers, tooltip and marks in a closed shadow root                    |
| `src/page/element-view.ts`                             | The panel for a picked element                                                          |
| `src/page/pick-view.ts`                                | The small panel while picking, with the session and the retest                          |
| `src/page/locator.ts`                                  | Writes down an element's place on the page, and finds it again                          |
| `src/page/retest.ts`, `retest-run.ts`                  | Reads earlier reports, and compares them with the page                                  |
| `src/page/similar.ts`, `accessibility.ts`, `states.ts` | The three checks                                                                        |
| `src/page/session.ts`                                  | Keeps findings in the extension's storage                                               |
| `src/page/logo.ts`                                     | The logo, for the panel and the icons                                                   |
| `src/page/dom.ts`                                      | Questions about the page: parents, dialogs, frames, test IDs                            |
| `src/mcp/`                                             | The MCP server, which reads saved packages                                              |
| `scripts/docs.ts`                                      | Puts the documentation from `site/docs.html` into the extension and the website         |
| `site/`, `scripts/site.ts`                             | The website, with the real inspector as its example                                     |
| `tests/control-page/`                                  | A page whose correct numbers are set in its own CSS                                     |

[axe-core](https://github.com/dequelabs/axe-core) is under the Mozilla Public License 2.0. The build puts its licence next to it. The libraries inside the MCP server are listed in `src/mcp/LICENSES.txt`.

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

| Permission  | Why                                                                                                                            |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `activeTab` | Reads the current page, only after you open the inspector there                                                                |
| `scripting` | Adds the inspector to that page, and the watchers for problems and requests if you turn them on                                |
| `storage`   | Keeps the findings of a test session, your last choice of format, and that you closed the first instructions, on your computer |
| `offscreen` | Optional. Records the video in a hidden page. Used from **Record video** until the video stops                                 |
