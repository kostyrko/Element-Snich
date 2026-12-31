const count = document.querySelector("#frame-count");

document.querySelector("#frame-button").addEventListener("click", () => {
  count.textContent = String(Number(count.textContent) + 1);
});
