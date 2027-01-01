console.error("Cart %s failed at https://shop.example/pay?token=SECRET", "sync");
console.warn("Old browser API");
fetch("/early.json?token=SECRET");

addEventListener("DOMContentLoaded", () => {
  document.querySelector("#again").addEventListener("click", () => {
    setTimeout(() => {
      throw new TypeError("total is undefined");
    });
  });
  document.querySelector("#calls").addEventListener("click", async () => {
    const request = new XMLHttpRequest();
    request.open("PUT", "/order.json?token=SECRET");
    request.send();
    await fetch("/pay.json?token=SECRET", { method: "POST", body: "card=SECRET" });
    const stopped = new AbortController();
    const answer = fetch("/index.html", { signal: stopped.signal });
    stopped.abort();
    await answer.catch(() => {});
    await fetch("http://127.0.0.1:9/down").catch(() => {});
    await fetch("/index.html");
    document.title = "Done";
  });
});
