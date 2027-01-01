// Writes a recorded scenario as a draft of a Playwright test.
import {
  delayAfter,
  entriesOf,
  type FlowEntry,
  type FlowRequest,
  isChangingPart,
  OPENING,
  operationOf,
  SOON_MS,
  stepOf,
} from "./flow.ts";
import {
  type Action,
  capitalize,
  oneLine,
  openStep,
  type Scenario,
  type Step,
  type Target,
} from "./scenario.ts";

/** Code can't get out of a comment or a text, whatever a page puts in them. */
export const onOneLine = (code: string) =>
  code.replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
export const quote = (text: string) => onOneLine(JSON.stringify(text));

/** What a person typed isn't recorded, so the test has a constant for it. */
export function constantFor(placeholder: string): string {
  const words = placeholder.split(/[^\p{L}\p{Nd}]+/u).filter(Boolean);
  const name = words.map((word, index) => (index === 0 ? word : capitalize(word))).join("");
  return /^\p{L}/u.test(name) ? `${name}Value` : `value${name}`;
}

export function locatorFor(target: Target): string {
  const { index } = target;
  return `${findBy(target)}${index === undefined ? "" : `.nth(${index})`}`;
}

function findBy(target: Target): string {
  const { by, value, name, isExact } = target;
  const exact = isExact ? "exact: true" : "";
  if (by === "role") {
    const options = [name ? `name: ${quote(name)}` : "", name ? exact : ""].filter(Boolean);
    return `page.getByRole(${quote(value)}${options.length > 0 ? `, { ${options.join(", ")} }` : ""})`;
  }
  const method = { label: "getByLabel", placeholder: "getByPlaceholder", text: "getByText" };
  if (by === "testId") return `page.getByTestId(${quote(value)})`;
  if (by === "css") return `page.locator(${quote(value)})`;
  return `page.${method[by]}(${quote(value)}${exact ? `, { ${exact} }` : ""})`;
}

/** The names of the constants that the steps use in place of what was typed. */
export const constantsIn = (actions: Action[] = []) =>
  actions.flatMap(({ type, value, expected }) => {
    const placeholder = type === "fill" ? value : value === "toHaveValue" ? expected : "";
    return placeholder ? [constantFor(String(placeholder))] : [];
  });

export const writeConstants = (names: Iterable<string>) => {
  const lines = [...new Set(names)].map((name) => `const ${name} = "fill in";`);
  return lines.length > 0 ? ["", "// What you type isn't recorded, so fill it in.", ...lines] : [];
};

export const lineFor = (action: Action) => `  ${writeAction(action)}`;

function writeAction({
  type,
  target,
  value = "",
  labels = [],
  expected,
  isAsSeen,
}: Action): string {
  const element = target ? locatorFor(target) : "page";
  switch (type) {
    case "click":
      return `await ${element}.click();`;
    case "fill":
      return `await ${element}.fill(${value ? constantFor(value) : '""'});`;
    case "choose":
      return `await ${element}.selectOption([${labels.map((label) => `{ label: ${quote(label)} }`).join(", ")}]);`;
    case "check":
      return `await ${element}.check();`;
    case "uncheck":
      return `await ${element}.uncheck();`;
    case "upload":
      return `await ${element}.setInputFiles("path/to/file");`;
    case "press":
      return target
        ? `await ${element}.press(${quote(value)});`
        : `await page.keyboard.press(${quote(value)});`;
    case "open":
      return `await page.goto(${quote(value)});`;
    case "reload":
      return "await page.reload();";
    case "back":
      return "await page.goBack();";
    case "see":
      return writeCheck(element, value, expected, isAsSeen);
  }
}

function writeCheck(
  element: string,
  check: string,
  expected?: string | number,
  isAsSeen = false,
): string {
  const text = String(expected ?? "");
  switch (check) {
    case "toHaveValue":
      return `await expect(${element}).toHaveValue(${text ? constantFor(text) : '""'});`;
    case "toHaveChosen":
      return `await expect(${element}.locator("option:checked")).toHaveText(${quote(text)});`;
    case "toHaveText":
    case "toContainText":
      return `await expect(${element}).${check}(${quote(text)}${isAsSeen ? ", { useInnerText: true }" : ""});`;
    case "toMatchAriaSnapshot": {
      const lines = onOneLine(text)
        .replace(/[`\\]|\$\{/g, "\\$&")
        .split("\n");
      return [
        `await expect(${element}).toMatchAriaSnapshot(\``,
        ...lines.map((line) => `    ${line}`),
        "  `);",
      ].join("\n");
    }
    default:
      return `await expect(${element}).${check}(${expected ?? ""});`;
  }
}

/** Without what is different each time, such as the number in /orders/123. */
const patternFor = (address: string) =>
  address
    .split("/")
    .map((part) => (isChangingPart(decode(part)) ? "*" : part))
    .join("/");
function decode(part: string): string {
  try {
    return decodeURIComponent(part);
  } catch {
    return part;
  }
}

const keyOf = (request: FlowRequest) =>
  [request.method, patternFor(request.address), operationOf(request) ?? ""]
    .filter(Boolean)
    .map(quote)
    .join(", ");

/** Requests that the test can wait for: they had an answer, and the step probably caused them. */
function awaited(entries: FlowEntry[], step: number, steps: Step[]) {
  const requests = new Map<string, { status?: number }>();
  for (const entry of entries) {
    if (entry.kind !== "request" || !entry.status) continue;
    if (entry.step === undefined && delayAfter(entry, step, steps) >= SOON_MS) continue;
    const key = keyOf(entry);
    const known = requests.get(key);
    // The first answer that comes can be a redirect, or one of several with another status.
    const isSure = !entry.isRedirected && (!known || known.status === entry.status);
    requests.set(key, isSure ? { status: entry.status } : {});
  }
  return requests;
}

const hasWholeAnswer = (entry: FlowEntry): entry is FlowRequest =>
  entry.kind === "request" && !!entry.status && entry.received?.isWhole !== false;

export const canMock = (flow: FlowEntry[]) =>
  flow.some((entry) => hasWholeAnswer(entry) && entry.received);

export function scenarioToPlaywright(
  scenario: Scenario,
  flow: FlowEntry[],
  withMocks = false,
): string {
  const { steps } = scenario;
  const constants: string[] = [];
  const body: string[] = [];
  let number = 1;
  let answers = 0;
  let usesAddress = false;

  function writeStep(title: string, actions: Action[] | undefined, at: number | undefined) {
    const entries = at === undefined ? [] : entriesOf(at, steps, flow);
    const waits = [...awaited(entries, at ?? OPENING, steps)].map(([key, { status }]) => {
      answers += 1;
      return { key, status, name: `answer${answers}` };
    });
    constants.push(...constantsIn(actions));
    body.push("", `  // ${title}`);
    for (const { key, name } of waits) body.push(`  const ${name} = answerTo(page, ${key});`);
    if (!actions?.length) body.push("  // Write this step by hand.");
    for (const action of actions ?? []) {
      body.push(lineFor(action));
    }
    for (const { name, status } of waits) {
      body.push(
        status ? `  expect((await ${name}).status()).toBe(${status});` : `  await ${name};`,
      );
    }
    const opened = entries.filter((entry) => entry.kind === "change" && entry.path).at(-1);
    if (opened?.kind === "change" && opened.path && at !== OPENING) {
      usesAddress = true;
      body.push(
        `  await expect(page).toHaveURL((url) => isAddress(url, ${quote(patternFor(opened.path))}));`,
      );
    }
  }

  const start: Action = { type: "open", value: scenario.startPath };
  writeStep(`1. ${capitalize(openStep(scenario))}`, [start], OPENING);
  for (const { kind, text, actions, at } of steps) {
    if (oneLine(text) === "") continue;
    if (kind === "action") writeStep(`${++number}. ${oneLine(text)}`, actions, at);
    else {
      body.push(`  // Expected: ${oneLine(text)}`);
      if (!actions?.length) body.push("  // Write this check by hand.");
      constants.push(...constantsIn(actions));
      body.push(...(actions ?? []).map(lineFor));
    }
  }

  const mocks = withMocks ? writeMocks(scenario, flow) : [];
  const usesOperation = flow.some((entry) => entry.kind === "request" && operationOf(entry));
  return [
    `import { expect, ${answers > 0 || mocks.length > 0 ? "type Page, " : ""}test } from "@playwright/test";`,
    "",
    "// A draft from Element Snitch. Run it, and correct it before you rely on it.",
    "// Set baseURL in playwright.config.ts to the site that you test.",
    ...writeConstants(constants),
    "",
    `test(${quote(oneLine(scenario.name) || "Recorded scenario")}, async ({ page }) => {`,
    ...mocks,
    ...(mocks.length > 0 ? body : body.slice(1)),
    "});",
    ...(answers > 0 ? writeAnswerTo(usesOperation) : []),
    ...(mocks.length > 0 ? writeAnswerWith(usesOperation) : []),
    ...(usesAddress || answers > 0 || mocks.length > 0 ? IS_ADDRESS : []),
    "",
  ].join("\n");
}

/** Gives the recorded answers in the order in which they came. */
function writeMocks({ steps }: Scenario, flow: FlowEntry[]): string[] {
  const all = new Map<string, FlowRequest[]>();
  // An endpoint with one answer missing would answer wrongly.
  const incomplete = new Set<string>();
  const inOrder = [...flow].sort((a, b) => stepOf(a, steps) - stepOf(b, steps) || a.at - b.at);
  for (const entry of inOrder) {
    if (entry.kind !== "request") continue;
    const key = keyOf(entry);
    if (hasWholeAnswer(entry)) all.set(key, [...(all.get(key) ?? []), entry]);
    else incomplete.add(key);
  }
  const usable = [...all].filter(([key]) => !incomplete.has(key));
  if (usable.length === 0) return [];
  return [
    "  // The recorded answers, in place of the real server. Hidden parts say ‹hidden›.",
    ...usable.flatMap(([key, requests]) => [
      `  await answerWith(page, [${requests.map(writeAnswer).join(", ")}], ${key});`,
    ]),
    ...[...incomplete].map((key) => `  // Not complete, so it goes to the real server: ${key}`),
  ];
}

function writeAnswer({ status, received }: FlowRequest): string {
  if (!received) return `{ status: ${status} }`;
  return `{ status: ${status}, ${received.isJson ? `json: ${onOneLine(received.text)}` : `body: ${quote(received.text)}`} }`;
}

const OPERATION = "(!operation || request.postDataJSON()?.operationName === operation)";

const writeAnswerTo = (usesOperation: boolean) => [
  "",
  "// Waits for the server's answer to a request.",
  `const answerTo = (page: Page, method: string, address: string${usesOperation ? ", operation?: string" : ""}) =>`,
  "  page.waitForResponse((response) => {",
  "    const request = response.request();",
  `    return request.method() === method && isAddress(request.url(), address)${usesOperation ? ` && ${OPERATION}` : ""};`,
  "  });",
];

const writeAnswerWith = (usesOperation: boolean) => [
  "",
  "// Answers in place of the server. After the last answer, it gives that one again.",
  "async function answerWith(",
  "  page: Page,",
  "  answers: { status: number; json?: unknown; body?: string }[],",
  "  method: string,",
  "  address: string,",
  ...(usesOperation ? ["  operation?: string,"] : []),
  ") {",
  "  let count = 0;",
  "  await page.route((url) => isAddress(url, address), async (route) => {",
  "    const request = route.request();",
  `    const isWanted = request.method() === method${usesOperation ? ` && ${OPERATION}` : ""};`,
  "    if (!isWanted) return route.fallback();",
  "    const answer = answers[Math.min(count, answers.length - 1)];",
  "    count += 1;",
  "    await route.fulfill(answer);",
  "  });",
  "}",
];

const IS_ADDRESS = [
  "",
  "// A star is a part that is different each time, such as the number of an order.",
  "function isAddress(url: string | URL, address: string) {",
  "  const { origin, pathname } = new URL(url);",
  '  const parts = (address.startsWith("/") ? pathname : origin + pathname).split("/");',
  '  const wanted = address.split("/");',
  "  return (",
  "    parts.length === wanted.length &&",
  '    wanted.every((part, index) => part === "*" || part === parts[index])',
  "  );",
  "}",
];
