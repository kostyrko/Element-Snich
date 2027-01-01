import { expect, test } from "@playwright/test";
import {
  keepLast,
  MAX_PROBLEMS,
  type Problem,
  withoutPrivateParts,
} from "../../src/watch/collect.ts";

for (const [text, clean] of [
  ["failed https://a.example/pay?token=SECRET now", "failed https://a.example/pay now"],
  ["failed /pay?token=SECRET", "failed /pay"],
  ["failed pay.json?token=SECRET", "failed pay.json"],
  ["//cdn.example/a?key=SECRET", "//cdn.example/a"],
  ["https://user:SECRET@shop.example/a", "https://shop.example/a"],
  ["https://a.example/x;jsessionid=SECRET", "https://a.example/x"],
  ["https://a.example/#access_token=SECRET", "https://a.example/"],
  ["https://a.example/reset?SECRET", "https://a.example/reset"],
  ["data:text/html,SECRET is wrong", "data:… is wrong"],
  ["a is null; b=2 (is it?)", "a is null; b=2 (is it?)"],
] as const) {
  test(`without private parts: ${text}`, () => {
    expect(withoutPrivateParts(text)).toBe(clean);
  });
}

test("many warnings don't hide an error, and the oldest go first", () => {
  const problems = new Map<string, Problem>();
  const add = (kind: Problem["kind"], id: string) =>
    keepLast(problems, { id, kind, text: id, details: "", time: "", at: 0, count: 1 });
  for (let index = 0; index <= MAX_PROBLEMS; index += 1) add("warning", `warning ${index}`);
  add("error", "error");
  expect(problems.size).toBe(MAX_PROBLEMS + 1);
  expect(problems.has("error")).toBe(true);
  expect(problems.has("warning 0")).toBe(false);
});
