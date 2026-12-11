import { getPlayerCoverUrl, getPlayerTrackId } from "~/mod/features/utils/player";
import { readCurrentTrack } from "~/mod/features/lyrics/current-track";
import { getSyncedLyricsText } from "~/mod/features/lyrics/lyrics";
import { parseLrcLines, type LrcLine } from "~/mod/features/lyrics/lrc";

import { refreshBackground, setLivingCover } from "~/mod/features/backgrounds/backgrounds";
import { ensureVisualsLoaded, getVisualsSettings } from "./settings";

const LAYER_ID = "yandex-music-mod-lyric";
const STYLE_ID = "yandex-music-mod-lyric-style";

// 450 мс: заливка строки анимируется 420 мс, и при более редком опросе она
// замирала бы между тиками. Чаще не нужно — позиция и так читается из DOM.
const POLL_MS = 450;
const TRACK_POLL_EVERY = 4;
const SWAP_DELAY_MS = 170;

const PLAYER_SELECTORS = [
  'section[data-test-id="PLAYERBAR_DESKTOP"]',
  'section[data-test-id="VIBE_PLAYERBAR"]',
] as const;

// На главной (My Vibe) нет entityMeta: запасной путь ищет id через React-props
// и может сходить в сеть, поэтому дёргаем его только при наличии этого плеера.
const VIBE_PLAYER_SELECTOR = PLAYER_SELECTORS[1];

const TEXT_STYLE = `
  @property --yandex-music-mod-lyric-progress {
    syntax: "<percentage>";
    inherits: true;
    initial-value: 0%;
  }

  #${LAYER_ID} {
    position: fixed;
    inset: 0;
    z-index: -1;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 14vh 7vw;
    pointer-events: none;
    text-align: center;
    opacity: 0;
    transition:
      --yandex-music-mod-lyric-progress 180ms linear,
      opacity 600ms ease;
    contain: layout style;
  }

  #${LAYER_ID} > span {
    max-width: 88vw;
    font-family: "Yandex Sans Display", "YS Text", "Inter", system-ui, -apple-system, "Segoe UI", sans-serif;
    font-size: clamp(2.2rem, 6vw, 6.5rem);
    font-weight: 800;
    line-height: 1.03;
    letter-spacing: -0.035em;
    text-wrap: balance;
    color: transparent;
    background-image: linear-gradient(
      90deg,
      hsl(calc(var(--mod-aurora-hue, 210) * 1deg) 95% 74%) var(--yandex-music-mod-lyric-progress),
      rgba(255, 255, 255, 0.94) var(--yandex-music-mod-lyric-progress)
    );
    -webkit-background-clip: text;
    background-clip: text;
    -webkit-text-fill-color: transparent;
    text-shadow: 0 0 24px hsla(calc(var(--mod-aurora-hue, 210) * 1deg), 90%, 62%, 0.18);
    opacity: 0;
    transform: translateY(0.16em);
    transition:
      opacity 260ms ease,
      transform 260ms ease;
  }

  @media (prefers-reduced-motion: reduce) {
    #${LAYER_ID},
    #${LAYER_ID} > span {
      transition: none;
    }
  }

  html.mod-window-blurred #${LAYER_ID},
  html.mod-window-blurred #${LAYER_ID} > span {
    transition: none;
  }
`;

let layer: HTMLDivElement | null = null;
let textNode: HTMLSpanElement | null = null;
let initialized = false;
let timer: number | null = null;
let ticking = false;
let ticks = 0;

let trackId: string | null = null;
let lyricsTrackId: string | null = null;
let lines: LrcLine[] = [];

let displayedLine: string | null = null;
let pendingLine: string | null = null;
let swapToken = 0;
let swapTimer: number | null = null;
let coverCache: { id: string; url: string } | null = null;

let lastAuroraHue: number | null = null;
let lastAuroraStrength: number | null = null;
let lastLayerOpacity: string | null = null;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;

  const style = document.createElement("style");
  style.id = STYLE_ID;
  style.textContent = TEXT_STYLE;
  document.head.appendChild(style);
}

function ensureLayer(): HTMLDivElement {
  if (!layer) {
    layer = document.createElement("div");
    layer.id = LAYER_ID;
    layer.setAttribute("aria-hidden", "true");

    textNode = document.createElement("span");
    layer.appendChild(textNode);
  }

  if (!layer.isConnected) {
    document.documentElement.prepend(layer);
  }

  ensureStyle();
  return layer;
}

function cancelSwap(): void {
  swapToken += 1;
  if (swapTimer !== null) {
    window.clearTimeout(swapTimer);
    swapTimer = null;
  }
}

function setProgress(ratio: number): void {
  if (!layer) return;
  const percent = Math.min(100, Math.max(0, ratio * 100));
  layer.style.setProperty("--yandex-music-mod-lyric-progress", `${percent.toFixed(1)}%`);
}

function showLine(text: string | null): void {
  if (text === null) {
    cancelSwap();
    displayedLine = null;
    pendingLine = null;
    if (textNode) textNode.style.opacity = "0";
    if (layer) layer.style.opacity = "0";
    lastLayerOpacity = "0";
    return;
  }

  const element = ensureLayer();
  if (!textNode) return;

  if (text === displayedLine || text === pendingLine) return;

  cancelSwap();
  pendingLine = text;
  const token = swapToken;

  textNode.style.opacity = "0";
  textNode.style.transform = "translateY(0.16em)";

  swapTimer = window.setTimeout(() => {
    swapTimer = null;
    if (token !== swapToken || !textNode || !layer) return;

    textNode.textContent = text;
    displayedLine = text;
    pendingLine = null;

    // Новая строка начинается с чистого листа, без обратной анимации заливки.
    layer.style.transition = "none";
    layer.style.setProperty("--yandex-music-mod-lyric-progress", "0%");
    void layer.offsetWidth;
    layer.style.transition = "";

    textNode.style.opacity = "1";
    textNode.style.transform = "translateY(0)";
  }, SWAP_DELAY_MS);
}

function parseTimecode(value: string | null): number | null {
  if (!value) return null;

  const match = /^(\d{1,3}):(\d{2})$/.exec(value.trim());
  if (!match) return null;

  return Number(match[1]) * 60 + Number(match[2]);
}

// Позиция трека берётся из ползунка плеера: он есть в DOM всегда и хранит
// точный процент в --seek-before-width. Таймкоды текстом — запасной вариант,
// потому что клиент иногда убирает их из DOM.
function readTiming(): { position: number; duration: number } | null {
  const slider = document.querySelector('[data-test-id="TIMECODE_SLIDER"]') as HTMLInputElement | null;

  if (slider) {
    const duration = Number(slider.max);

    if (Number.isFinite(duration) && duration > 0) {
      const ratio = Number.parseFloat(slider.style.getPropertyValue("--seek-before-width"));
      if (Number.isFinite(ratio)) return { position: (ratio / 100) * duration, duration };

      const position = Number(slider.value);
      if (Number.isFinite(position)) return { position, duration };
    }
  }

  const start = document.querySelector('[data-test-id="TIMECODE_TIME_START"]');
  const end = document.querySelector('[data-test-id="TIMECODE_TIME_END"]');

  const position = parseTimecode(start?.textContent ?? null);
  const duration = parseTimecode(end?.textContent ?? null);

  if (position === null || duration === null || duration <= 0) return null;

  return { position, duration };
}

function pickCoverFromDom(): string | null {
  let fallback: string | null = null;

  for (const selector of PLAYER_SELECTORS) {
    const root = document.querySelector(selector);
    if (!root) continue;

    let bestUrl: string | null = null;
    let bestArea = -1;

    for (const image of Array.from(root.querySelectorAll("img"))) {
      const url = image.currentSrc || image.src;
      if (!url || !/^(https?:|data:|blob:)/.test(url)) continue;

      const rect = image.getBoundingClientRect();
      const area = rect.width * rect.height;

      fallback ??= url;
      if (area > bestArea) {
        bestArea = area;
        bestUrl = url;
      }
    }

    if (bestUrl && bestArea > 400) return bestUrl;
  }

  return fallback;
}

// Обложка перечитывается только при смене трека: поиск по React-дереву дорогой.
function resolveCover(id: string | null): string | null {
  if (!id) return null;
  if (coverCache?.id === id) return coverCache.url;

  const url = getPlayerCoverUrl() ?? pickCoverFromDom();
  if (url) coverCache = { id, url };

  return url;
}

function findLine(positionMs: number): { line: LrcLine; ratio: number } | null {
  if (lines.length === 0) return null;

  let index = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const candidate = lines[i];
    if (!candidate) break;
    if (candidate.timeMs <= positionMs) index = i;
    else break;
  }

  const line = lines[index];
  if (!line) return null;

  const next = lines[index + 1];
  const start = line.timeMs;
  const end = next ? next.timeMs : start + 6000;
  const ratio = (positionMs - start) / Math.max(1, end - start);

  return { line, ratio };
}

async function loadLyrics(id: string): Promise<void> {
  lyricsTrackId = id;

  try {
    const text = await getSyncedLyricsText(id);
    if (lyricsTrackId !== id) return;

    lines = parseLrcLines(text);
    if (lines.length === 0) showLine(null);
  } catch (error) {
    if (lyricsTrackId === id) lines = [];
    console.warn("[LiveVisuals] Failed to load lyrics:", error);
  }
}

async function syncTrack(wantsCover: boolean): Promise<void> {
  let id = getPlayerTrackId();

  if (!id && document.querySelector(VIBE_PLAYER_SELECTOR)) {
    id = (await readCurrentTrack())?.id ?? null;
  }

  if (id !== trackId) {
    trackId = id;
    lyricsTrackId = null;
    lines = [];
    showLine(null);

    if (id) void loadLyrics(id);
  }

  if (wantsCover) setLivingCover(resolveCover(id));
}

async function tick(): Promise<void> {
  if (ticking) return;
  // В скрытом или неактивном окне караоке и переливу нечего обновлять —
  // не читаем DOM и не перерисовываем огромный текст зря.
  if (document.hidden || !document.hasFocus()) return;

  ticking = true;

  try {
    const settings = getVisualsSettings();
    const wantsAurora = settings.aurora;
    const wantsWallpaper = settings.wallpaper;
    const wantsCover = settings.livingCover;

    if (!wantsAurora && !wantsWallpaper && !wantsCover) return;

    ticks += 1;

    // Ползунок нужен только караоке и переливу плеера: без них позиция трека
    // ни на что не влияет, и лишние querySelector'ы каждый тик не нужны.
    const wantsTiming = wantsAurora || (wantsWallpaper && lines.length > 0);
    const timing = wantsTiming ? readTiming() : null;
    const positionSec = timing?.position ?? null;
    const durationSec = timing?.duration ?? null;

    if (ticks % TRACK_POLL_EVERY === 1) {
      await syncTrack(wantsCover);
    }

    if (wantsAurora) {
      const ratio = positionSec !== null && durationSec ? positionSec / durationSec : 0;
      const hue = Math.round((205 + Math.min(1, Math.max(0, ratio)) * 260) % 360);
      const strength = settings.auroraIntensity / 100;

      if (hue !== lastAuroraHue) {
        lastAuroraHue = hue;
        document.documentElement.style.setProperty("--mod-aurora-hue", String(hue));
      }

      if (strength !== lastAuroraStrength) {
        lastAuroraStrength = strength;
        document.documentElement.style.setProperty("--mod-aurora-strength", String(strength));
      }
    }

    if (!wantsCover) {
      setLivingCover(null);
    }

    // Без обоев текстовая прослойка не нужна: не создаём её и не трогаем DOM,
    // если она уже погашена.
    if (!wantsWallpaper) {
      if (lastLayerOpacity !== "0") {
        if (layer && layer.isConnected) layer.style.opacity = "0";
        lastLayerOpacity = "0";
      }

      if (displayedLine !== null || pendingLine !== null || textNode?.style.opacity === "1") {
        showLine(null);
      }

      return;
    }

    const element = ensureLayer();
    const opacity = String(settings.wallpaperOpacity / 100);

    if (opacity !== lastLayerOpacity) {
      element.style.opacity = opacity;
      lastLayerOpacity = opacity;
    }

    if (positionSec !== null && lines.length > 0) {
      const found = findLine(positionSec * 1000);

      if (found) {
        if (found.line.text !== displayedLine) {
          showLine(found.line.text);
        } else {
          setProgress(found.ratio);
        }
      }
    }
  } catch (error) {
    console.warn("[LiveVisuals] Tick failed:", error);
  } finally {
    ticking = false;
  }
}

function start(): void {
  if (timer !== null) return;

  void tick();
  timer = window.setInterval(() => void tick(), POLL_MS);
}

export function initLiveVisuals(): void {
  if (initialized) return;
  initialized = true;

  const boot = () => {
    ensureStyle();
    ensureLayer();
    void ensureVisualsLoaded().then(start);
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }

  window.yandexMusicMod.onStorageChanged((key: string) => {
    if (!key.startsWith("visuals/")) return;

    // Живой фон и свечение пересобираются мгновенно, не дожидаясь опроса.
    void refreshBackground();
    void tick();
  });

  // После возврата из фона догоняем позицию сразу, а не ждём следующий тик.
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void tick();
  });
}
