// Снимок экрана dev-приложения через CDP: node scripts/cdp-screenshot.js <out.png>
import fs from "node:fs";

const port = process.env.CDP_PORT || 9222;
const outFile = process.argv[2] || "screenshot.png";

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

const result = await send("Page.captureScreenshot", { format: "png" });

if (!result.result?.data) {
  console.error("Failed to capture screenshot:", JSON.stringify(result, null, 2));
  process.exit(1);
}

fs.writeFileSync(outFile, Buffer.from(result.result.data, "base64"));
console.log("saved", outFile);
ws.close();
