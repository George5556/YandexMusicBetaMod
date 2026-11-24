// Быстрый dev-цикл: собирает UI и копирует его в распакованную сборку dev/app.
// Запуск: bun run dev:ui
import { $ } from "bun";
import fs from "node:fs";
import path from "node:path";

await $`bun run ui:build`;

const target = path.resolve("dev/app/app/yandexMusicMod");
const source = path.resolve("src/mod/dist");

fs.mkdirSync(target, { recursive: true });

for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
  if (!entry.isFile()) continue;

  if (entry.name === "renderer.js") {
    // patcher.ts оборачивает renderer.js в IIFE при сборке релиза. Повторяем это
    // здесь, иначе в dev-режиме объявления верхнего уровня попадают в глобальную
    // область и перетирают глобалы клиента (например, `Ya` из Radix Select ломает
    // namespace `window.Ya`, и приложение падает в белый экран).
    const contents = fs.readFileSync(path.join(source, entry.name), "utf8");
    fs.writeFileSync(path.join(target, entry.name), `(function () {\n${contents}\n})()`);
    continue;
  }

  fs.copyFileSync(path.join(source, entry.name), path.join(target, entry.name));
}

console.log(`UI copied to ${path.relative(process.cwd(), target)}`);
console.log("Run: node_modules\\electron\\dist\\electron.exe dev\\app");
