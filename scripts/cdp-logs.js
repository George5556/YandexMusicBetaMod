// Сбор ошибок renderer'а через CDP с перезагрузкой страницы:
// node scripts/cdp-logs.js
const port = process.env.CDP_PORT || 9222;

const targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
const page = targets.find((target) => target.type === "page" && target.url.includes("music-application"));

if (!page) {
  console.error("No page target found:", targets.map((t) => `${t.type} ${t.url}`));
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
  ws.onopen = resolve;
  ws.onerror = reject;
});

let nextId = 1;
const messages = [];

ws.addEventListener("message", (event) => {
  const message = JSON.parse(event.data);
  if (message.method) messages.push(message);
});

function send(method, params) {
  return new Promise((resolve) => {
    const id = nextId++;
    const onMessage = (event) => {
      const message = JSON.parse(event.data);
      if (message.id !== id) return;
      ws.removeEventListener("message", onMessage);
      resolve(message);
    };
    ws.addEventListener("message", onMessage);
    ws.send(JSON.stringify({ id, method, params }));
  });
}

await send("Runtime.enable");
await send("Log.enable");
await send("Network.enable");
await send("Page.enable");
await send("Page.reload", { ignoreCache: false });

await new Promise((resolve) => setTimeout(resolve, 10000));

const exceptions = messages
  .filter((m) => m.method === "Runtime.exceptionThrown")
  .map((m) => m.params.exceptionDetails?.exception?.description || m.params.exceptionDetails?.text);

const consoleErrors = messages
  .filter((m) => m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
  .map((m) => m.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" "));

const logEntries = messages
  .filter((m) => m.method === "Log.entryAdded")
  .map((m) => `${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url || ""}`);

const failed = messages
  .filter((m) => m.method === "Network.loadingFailed")
  .map((m) => `${m.params.errorText} ${m.params.blockedReason || ""} ${m.params.requestId}`);

console.log(
  JSON.stringify(
    {
      exceptions: [...new Set(exceptions)].slice(0, 30),
      consoleErrors: [...new Set(consoleErrors)].slice(0, 30),
      logEntries: [...new Set(logEntries)].slice(0, 30),
      failed: [...new Set(failed)].slice(0, 30),
    },
    null,
    2,
  ),
);

ws.close();
