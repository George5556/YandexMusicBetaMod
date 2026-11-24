// Небольшой CDP-клиент для dev-проверок: node scripts/cdp-eval.js <file-with-expression>
// Требует запущенное приложение с --remote-debugging-port=9222
import fs from "node:fs";

const port = process.env.CDP_PORT || 9222;
const expressionFile = process.argv[2];

if (!expressionFile) {
  console.error("Usage: node cdp-eval.js <expression-file>");
  process.exit(1);
}

const expression = fs.readFileSync(expressionFile, "utf8");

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

const result = await send("Runtime.evaluate", {
  expression,
  awaitPromise: true,
  returnByValue: true,
  userGesture: true,
});

if (result.result?.exceptionDetails) {
  console.error("EXCEPTION:", JSON.stringify(result.result.exceptionDetails, null, 2));
  process.exitCode = 1;
} else {
  const value = result.result?.result?.value;
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

ws.close();
