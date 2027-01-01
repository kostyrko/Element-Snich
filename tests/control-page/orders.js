const find = (selector) => document.querySelector(selector);
const show = (tag, text) => {
  const element = document.createElement(tag);
  element.textContent = text;
  find("#result").replaceChildren(element);
};

find("#order").addEventListener("click", async () => {
  const order = {
    customer: find("#customer").value,
    amount: Number(find("#amount").value),
    delivery: find("#delivery").value,
    password: "SECRET-PASSWORD",
  };
  const response = await fetch("/api/orders?source=web&key=SECRET", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Bearer SECRET-HEADER" },
    body: JSON.stringify(order),
  });
  const { id } = await response.json();
  const request = new XMLHttpRequest();
  request.open("GET", `/api/orders/${id}`);
  request.addEventListener("load", () => {
    history.pushState({}, "", `/orders.html/${id}`);
    show("h2", `Order ${JSON.parse(request.responseText).id} confirmed`);
  });
  request.send();
});

find("#coupon").addEventListener("click", async () => {
  const body = new FormData();
  body.set("coupon", "WINTER");
  body.set("card_number", "4111 1111 1111 1111");
  const response = await fetch(new Request("/api/coupon", { method: "POST", body }));
  show("p", `The coupon doesn't work (${response.status})`);
});

find("#search").addEventListener("input", ({ target }) => {
  find("#count").textContent = `${target.value.length} letters`;
  fetch(`/api/search?term=${encodeURIComponent(target.value)}`);
});

// The next page gets the customer from the address.
find("a").addEventListener("click", () => {
  find("a").href = `/paid.html?customer=${encodeURIComponent(find("#customer").value)}`;
});

find("#again").addEventListener("click", () => {
  const request = new XMLHttpRequest();
  request.onload = () => {
    if (request.responseURL.endsWith("second")) return;
    request.open("GET", "/api/second");
    request.send();
  };
  request.open("GET", "/api/first");
  request.send();
});

find("#stream").addEventListener("click", async () => {
  const { body } = await fetch("/api/stream");
  const reader = body.getReader();
  await reader.read();
  await reader.cancel();
});

find("#library").addEventListener("click", () => {
  // As zone.js does in Angular.
  window.Promise = class extends Promise {};
  fetch("/api/angular");
});
