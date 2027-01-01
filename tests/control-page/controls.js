const find = (selector) => document.querySelector(selector);

find("#email").addEventListener("input", ({ target }) => {
  find("#mirror").textContent = `(${target.value.toUpperCase()})`;
  find("#continue").textContent = `Continue as ${target.value}`;
  if (!find("#error")) {
    const error = document.createElement("div");
    error.id = "error";
    find("#wrapper").before(error);
  }
});
find("#toggle").addEventListener("click", ({ target }) => {
  target.textContent = "Show less";
});
find("#suggestion").addEventListener("mousedown", ({ target }) => target.remove());
find("#open").addEventListener("click", () => find("#dialog").showModal());
find("#editor").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  find("#sent").textContent = event.target.textContent;
  event.target.textContent = "";
});
