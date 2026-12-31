const count = document.querySelector("#count");

document.querySelector("#buy").addEventListener("click", () => {
  count.textContent = String(Number(count.textContent) + 1);
});

function addShadowButton(host, mode) {
  const button = document.createElement("button");
  button.textContent = "In a shadow root";
  host.attachShadow({ mode }).append(button);
}
addShadowButton(document.querySelector("#open-host"), "open");
addShadowButton(document.querySelector("#closed-host"), "closed");
