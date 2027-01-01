const customer = new URLSearchParams(location.search).get("customer");
document.querySelector("#print").addEventListener("click", () => {
  if (customer) fetch("/api/receipt", { method: "POST", body: JSON.stringify({ customer }) });
});
