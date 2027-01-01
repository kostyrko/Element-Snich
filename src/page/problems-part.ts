import { MAX_PROBLEMS } from "../watch/collect.ts";
import { create } from "./elements.ts";
import { factsOf, restOf, titleOfProblem } from "./problem-text.ts";
import { type Problem, type Watch, watchedNames } from "./problems.ts";
import type { Recorded } from "./report.ts";
import { currentAddress } from "./session.ts";
import { createCheckbox, createStepsChoice, type Ui } from "./ui.ts";

export interface ProblemActions {
  copyProblem: (problem: Problem, address?: string, recorded?: Recorded) => void;
  addProblem: (problem: Problem, address?: string, recorded?: Recorded) => void;
  reloadAndWatch: () => void;
}

/** The list of problems in the view for picking. */
export function createProblemsPart(ui: Ui, startWatching: () => void, actions: ProblemActions) {
  let problems: Problem[] = [];
  let showsWarnings = false;
  /** So that focus stays on the same button when the list is made again. */
  const items = new Map<string, HTMLElement>();

  const hint = create("p", "hint");
  const withAddress = createCheckbox();
  const withSteps = createStepsChoice();
  const chosenAddress = () => (withAddress.input.checked ? currentAddress() : undefined);
  const list = create("ul", "findings plain");
  const start = ui.button("Watch for problems", startWatching, "primary");
  const reload = ui.button("Reload and watch", actions.reloadAndWatch);
  const warnings = ui.button("", () => {
    showsWarnings = !showsWarnings;
    render();
  });
  const element = create(
    "div",
    "body",
    hint,
    create("div", "buttons", start, reload, warnings),
    withAddress.element,
    withSteps.element,
    list,
    ui.help("problems", "How Problems works"),
  );

  function render() {
    const count = problems.filter(({ kind }) => kind === "warning").length;
    warnings.hidden = count === 0;
    warnings.textContent = `${showsWarnings ? "Hide" : "Show"} ${count} ${count === 1 ? "warning" : "warnings"}`;
    const shown = problems.filter(({ kind }) => kind !== "warning" || showsWarnings);
    list.hidden = shown.length === 0;
    withAddress.element.hidden = shown.length === 0;
    withAddress.label.textContent = `Put the page address in the tickets. Without parameters: ${currentAddress()}`;
    for (const [id, item] of items) {
      if (shown.some((problem) => problem.id === id)) continue;
      item.remove();
      items.delete(id);
    }
    for (const problem of shown) {
      const known = items.get(problem.id);
      if (known) {
        const facts = known.querySelector(".facts");
        if (facts) facts.textContent = factsOf(problem);
      } else {
        const item = createItem(problem);
        items.set(problem.id, item);
        // The newest first, and warnings last.
        if (problem.kind === "warning") list.append(item);
        else list.prepend(item);
      }
    }
  }

  function createItem(problem: Problem) {
    const latest = () => problems.find(({ id }) => id === problem.id) ?? problem;
    return create(
      "li",
      "",
      create("strong", "", titleOfProblem(problem)),
      ...(restOf(problem) ? [create("p", "hint long", restOf(problem))] : []),
      create("p", "hint facts", factsOf(problem)),
      create(
        "div",
        "buttons",
        ui.button(
          "Copy ticket",
          () => actions.copyProblem(latest(), chosenAddress(), withSteps.chosen()),
          "quiet",
        ),
        ui.button(
          "Add to session",
          (clicks) => {
            if (clicks < 2) actions.addProblem(latest(), chosenAddress(), withSteps.chosen());
          },
          "quiet",
        ),
      ),
    );
  }

  return {
    element,
    offerSteps: withSteps.offer,
    show(next: Problem[], watch: Watch) {
      problems = next;
      const isWatching = watchedNames(watch).length > 0;
      start.hidden = isWatching;
      reload.hidden = !isWatching;
      const isFull = (["error", "warning", "request"] as const).some(
        (kind) => next.filter((problem) => problem.kind === kind).length >= MAX_PROBLEMS,
      );
      hint.textContent = isWatching
        ? [
            next.length === 0 ? "No problems so far." : "",
            isFull ? `Only the last ${MAX_PROBLEMS} of each kind are here.` : "",
            "Reload the page to see problems from its start.",
            document.querySelector("iframe") ? "Problems inside frames aren't listed." : "",
          ]
            .filter(Boolean)
            .join(" ")
        : "Element Snitch can list console errors and failed requests of this page, so you don't need to open the console. It doesn't read what requests send or receive.";
      render();
    },
  };
}
