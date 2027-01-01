import { expect, test } from "@playwright/test";
import {
  addEntry,
  delayOf,
  entriesOf,
  type FlowEntry,
  type FlowRequest,
  MAX_ENTRIES,
  moveEntry,
  shortFlow,
  stepOf,
} from "../../src/page/flow.ts";
import { canMock, scenarioToPlaywright } from "../../src/page/playwright.ts";
import { addStep, NO_SCENARIO, type Scenario, type Step } from "../../src/page/scenario.ts";
import { placeholderOf, remember, withoutTyped } from "../../src/page/typed.ts";
import { type Body, hideInBody, hideInText } from "../../src/watch/private.ts";

const step = (at: number, text = `Step at ${at}`): Step => ({ kind: "action", text, at });
const request = (at: number, more: Partial<FlowRequest> = {}): FlowRequest => ({
  kind: "request",
  id: `${at}`,
  at,
  method: "GET",
  address: "/a",
  status: 200,
  ...more,
});
const json = (value: unknown): Body => ({
  text: JSON.stringify(value),
  isJson: true,
  isWhole: true,
});
const scenario = (...steps: Step[]): Scenario => ({ ...NO_SCENARIO, startPath: "/shop", steps });

test("private data is hidden by the name of its field", () => {
  const hide = (value: unknown) => JSON.parse(hideInBody(JSON.stringify(value), "")?.text ?? "");
  const hidden = "‹hidden›";
  expect(
    hide({
      password: "a",
      user: { accessToken: "b", Email: "c", id: 7, firstName: "d" },
      cards: [{ cvv: 123, card_number: "1" }],
      session: { a: ["x", 5, true, null] },
      isAuthenticated: true,
      apiKey: "",
      author: "e",
      passenger: "f",
    }),
  ).toEqual({
    password: hidden,
    user: { accessToken: hidden, Email: hidden, id: 7, firstName: hidden },
    cards: [{ cvv: hidden, card_number: hidden }],
    session: { a: [hidden, hidden, true, null] },
    isAuthenticated: true,
    apiKey: "",
    author: "e",
    passenger: "f",
  });
});

test("private data is hidden wherever it is", () => {
  for (const text of [
    "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc-DEF",
    "Bearer abc.def",
    "anna@example.com",
    "4111 1111 1111 1111",
    "4111111111111111",
    "sk_live_51H8abcdefghijk1234567",
  ]) {
    expect(hideInText(`a ${text} b`), text).toBe("a ‹hidden› b");
  }
  for (const text of [
    "/orders/6f1c0f1e-3f0a-4c8e-9a53-0a6d5a9f1b2c",
    "1767200000000",
    "a-long-name-of-an-article-without-numbers",
  ]) {
    expect(hideInText(text)).toBe(text);
  }
});

test("bodies that aren't JSON", () => {
  expect(hideInBody("a=1&password=x&a=2", "application/x-www-form-urlencoded")?.text).toBe(
    '{"a":["1","2"],"password":"‹hidden›"}',
  );
  expect(hideInBody("<p>Anna</p>", "text/html; charset=utf-8")?.text).toBe("Not shown: text/html");
  expect(hideInBody('{"password":"x', "application/json", true)?.text).toBe("Too long to show");
  expect(hideInBody('{"password":"x', "application/json")?.text).toBe(
    "Not shown: application/json",
  );
  expect(hideInBody("", "")).toBeUndefined();
  const long = hideInBody(JSON.stringify("a ".repeat(20_000)), "");
  expect([long?.text.length, long?.isWhole]).toEqual([20_000, false]);
});

test("a request belongs to the last step before it, until it is moved", () => {
  const steps = [step(100), { kind: "expected", text: "x" } as Step, step(200)];
  expect([50, 100, 199, 200, 9000].map((at) => stepOf(request(at), steps))).toEqual([
    0, 100, 100, 200, 200,
  ]);
  const moved = moveEntry(request(250), -1, steps);
  expect(stepOf(moved, steps)).toBe(100);
  expect(stepOf(moveEntry(moved, -1, steps), steps)).toBe(0);
  expect(moveEntry(request(250), 1, steps).step).toBeUndefined();
  expect(entriesOf(100, steps, [request(150), moved, request(120)]).map(({ at }) => at)).toEqual([
    120, 150, 250,
  ]);
  expect(delayOf(request(1000), steps)).toBe("");
  expect(delayOf(request(4400), steps)).toBe("4.2 s after the step, so it may have another cause");
});

test("later news about a request replaces it, and the list has an end", () => {
  let flow: FlowEntry[] = [];
  for (let at = 1; at <= MAX_ENTRIES + 5; at += 1) flow = addEntry(flow, request(at));
  expect(flow).toHaveLength(MAX_ENTRIES);
  flow = addEntry(flow, request(20, { status: 500 }));
  expect(flow).toHaveLength(MAX_ENTRIES);
  expect(flow.find(({ at }) => at === 20)).toMatchObject({ status: 500 });
  let big: FlowEntry[] = [];
  const received = { text: "x".repeat(20_000), isJson: false, isWhole: true };
  for (let at = 1; at <= 150; at += 1) big = addEntry(big, request(at, { received }));
  expect(JSON.stringify(big).length).toBeLessThan(2_100_000);
});

test("a step in a ticket says which requests failed", () => {
  const flow = [
    request(101),
    request(102, { address: "/b", status: 500 }),
    request(103, { address: "/c", method: "POST", status: undefined, problem: "no answer" }),
    request(104, { address: "/d" }),
  ] as FlowEntry[];
  expect(shortFlow(100, scenario(step(100)), flow)).toBe(
    "GET /b: status 500, POST /c: no answer, GET /a: status 200, 1 more",
  );
});

test("the Playwright draft", () => {
  const button = { by: "role", value: "button", name: 'Pay "now"', isExact: true } as const;
  const steps: Step[] = [
    {
      ...step(100, "Type <new email>\n*/ in x"),
      actions: [{ type: "fill", target: { by: "label", value: "Email" }, value: "new email" }],
    },
    { ...step(200, "Pay"), actions: [{ type: "click", target: button }] },
    { kind: "expected", text: "It is nice" },
    step(300, "Do something by hand"),
  ];
  const query = (operationName: string) => json({ operationName, query: "{}" });
  const flow: FlowEntry[] = [
    request(210, { method: "POST", address: "/graphql", sent: query("Pay"), received: json({}) }),
    request(220, { address: "https://api.example.com/orders/12", received: json([1]) }),
    request(230, { address: "https://api.example.com/orders/13", received: json([2]) }),
    request(240, { address: "/lost", status: undefined }),
    request(3400, { address: "/polling", received: { ...json({}), isWhole: false } }),
  ] as FlowEntry[];
  const draft = scenarioToPlaywright(scenario(...steps), flow, true);
  expect(draft).toContain('const newEmailValue = "fill in";');
  expect(draft).toContain("  // 2. Type <new email> */ in x\n");
  expect(draft).toContain('page.getByLabel("Email").fill(newEmailValue)');
  expect(draft).toContain(
    'page.getByRole("button", { name: "Pay \\"now\\"", exact: true }).click()',
  );
  expect(draft).toContain('answerTo(page, "POST", "/graphql", "Pay")');
  expect(draft.match(/ = answerTo\(/g)).toHaveLength(2);
  expect(draft).toContain("[{ status: 200, json: [1] }, { status: 200, json: [2] }]");
  expect(draft).toContain("  // Expected: It is nice\n  // Write this check by hand.");
  expect(draft).toContain("  // 4. Do something by hand\n  // Write this step by hand.");
  expect(draft).toContain('goes to the real server: "GET", "/polling"');
  expect(canMock(flow)).toBe(true);
  expect(canMock([request(1)])).toBe(false);
});

test("a page can't put code in the Playwright draft", () => {
  const code = "X\u2028throw 1;//";
  const sent = json({ operationName: code, query: "{}" });
  const flow = [
    request(10, { method: "POST", address: "/graphql", sent, status: undefined }),
    request(20, { received: json({ a: code }) }),
  ] as FlowEntry[];
  const draft = scenarioToPlaywright(scenario(step(5, code)), flow, true);
  expect(draft).toContain("Not complete");
  expect(draft).not.toMatch(/[\u2028\u2029]/);
});

test("the draft doesn't expect a status that it can't be sure of", () => {
  const flow = [
    request(110, { address: "/moved", isRedirected: true }),
    request(120, { address: "/two", status: 200 }),
    request(130, { address: "/two", status: 202 }),
    request(140, { address: "/one" }),
  ];
  const draft = scenarioToPlaywright(scenario(step(100)), flow);
  expect(draft.match(/^ {2}(await answer|expect\().*/gm)).toEqual([
    "  await answer1;",
    "  await answer2;",
    "  expect((await answer3).status()).toBe(200);",
  ]);
});

test("an answer that wasn't kept isn't a mock", () => {
  let flow: FlowEntry[] = [];
  const received = json("x".repeat(19_000));
  for (let at = 1; at <= 120; at += 1) {
    flow = addEntry(flow, request(at, { address: `/r${at}x`, received }));
  }
  const draft = scenarioToPlaywright(scenario(), flow, true);
  expect(draft).not.toContain("[{ status: 200 }]");
  expect(draft).toContain("// Not complete");
});

test("a request that starts during slow typing isn't late", () => {
  const typing = { ...step(100), field: "a" };
  const steps = addStep([typing], { ...typing, at: 9000 });
  expect(steps).toEqual([{ ...typing, until: 9000 }]);
  expect(delayOf(request(8000), steps)).toBe("");
  expect(delayOf(request(12_500), steps)).toContain("3.5 s");
});

test("private data in other shapes", () => {
  const hide = (value: unknown) => hideInBody(JSON.stringify(value), "")?.text;
  expect(hide({ user_ssn: 1, mfaCode: 2, sid: "a", pw: "b", user_pin: 3, spinner: 4 })).toBe(
    '{"user_ssn":"‹hidden›","mfaCode":"‹hidden›","sid":"‹hidden›","pw":"‹hidden›","user_pin":"‹hidden›","spinner":4}',
  );
  expect(hide({ payload: JSON.stringify({ password: "x" }) })).not.toContain('\\"x');
  expect(hide({ query: 'login(user: "zed", password: "x y") { ok }' })).toBe(
    '{"query":"login(user: \\"zed\\", password: ‹hidden›) { ok }"}',
  );
  expect(hideInBody("user=zed&password=x", "text/plain;charset=UTF-8")?.text).toBe(
    '{"user":"zed","password":"‹hidden›"}',
  );
});

test("typed text is found in every spelling", () => {
  const type = (field: string, ...texts: string[]) =>
    remember(texts.map((value) => ({ value, placeholder: field, field })));
  type("name", "M", "Ma", "Mar", "Marg", "Margaret Ż.");
  type("price", "1234.50");
  type("age", "4", "42");
  expect(withoutTyped("Mar, Market, margaret ż., Margaret%20%C5%BB., Margaret  Ż.")).toBe(
    "‹name›, Market, ‹name›, ‹name›, ‹name›",
  );
  expect(withoutTyped("1234.5 123450 42")).toBe("‹price› ‹price› 42");
  expect([placeholderOf("42"), placeholderOf("4"), placeholderOf("")]).toEqual([
    "‹age›",
    undefined,
    undefined,
  ]);
});
