import { ensureSettingsLoaded, getSettings } from "./settings";
import type { BackgroundFit, BackgroundSettings } from "./settings";
import { getBackgroundImage } from "./storage";
import { ensureVisualsLoaded, getVisualsSettings } from "../live-visuals/settings";
import type { LiveVisualsSettings } from "../live-visuals/settings";

const STYLE_ID = "yandex-music-mod-background-style";
// Перерисовка приложения идёт пачками узлов: чиним слои один раз после паузы,
// а не на каждую мутацию DOM.
const RESTORE_DEBOUNCE_MS = 250;
const IMAGE_LAYER_ID = "yandex-music-mod-background";
const DIM_LAYER_ID = "yandex-music-mod-background-dim";
const COVER_LAYER_IDS = ["yandex-music-mod-background-cover-a", "yandex-music-mod-background-cover-b"] as const;

// Порядок слоёв задаётся z-index: картинка → обложка → затемнение → текст (текст живёт в live-visuals).
const IMAGE_LAYER_Z = "-4";
const COVER_LAYER_Z = "-3";
const DIM_LAYER_Z = "-2";

const FALLBACK_BACKDROP =
  "radial-gradient(1200px 820px at 18% -10%, rgba(76, 62, 168, 0.35) 0%, rgba(0, 0, 0, 0) 62%), " +
  "radial-gradient(900px 700px at 92% 108%, rgba(30, 92, 138, 0.32) 0%, rgba(0, 0, 0, 0) 58%), " +
  "linear-gradient(160deg, #0d0d13 0%, #0f1018 55%, #0b0c11 100%)";

const FIT_STYLES: Record<BackgroundFit, { size: string; repeat: string }> = {
  cover: { size: "cover", repeat: "no-repeat" },
  contain: { size: "contain", repeat: "no-repeat" },
  stretch: { size: "100% 100%", repeat: "no-repeat" },
  tile: { size: "auto", repeat: "repeat" },
};

const TRANSPARENT_SELECTORS = [
  '[class*="CommonLayout_root"]',
  '[class*="WithTopBanner_root"]',
  '[class*="TitleBar_root"]',
  '[class*="Navbar_root"]',
  '[class*="Content_main"]',
  // Шапки страниц: фон закреплённой панели и градиенты рисуются
  // по среднему цвету обложки и перекрывают пользовательский фон.
  '[class*="StickyHeader_container"]',
  '[class*="StickyHeader_backdrop"]',
  '[class*="InnerHeader_backdrop"]',
  '[class*="averageColorBackground"]',
];

const AURORA_CSS = `
  [data-test-id="PLAYERBAR_DESKTOP"] {
    background-image: linear-gradient(
      115deg,
      hsla(calc(var(--mod-aurora-hue, 210) * 1deg), 92%, 63%, calc(0.5 * var(--mod-aurora-strength, 0.65))),
      hsla(calc((var(--mod-aurora-hue, 210) + 70) * 1deg), 86%, 58%, calc(0.26 * var(--mod-aurora-strength, 0.65))),
      hsla(calc((var(--mod-aurora-hue, 210) + 160) * 1deg), 92%, 64%, calc(0.44 * var(--mod-aurora-strength, 0.65)))
    ) !important;
    background-size: 240% 240% !important;
    background-position: 0% 50% !important;
    animation: yandex-music-mod-aurora 26s ease-in-out infinite alternate !important;
    box-shadow:
      inset 0 1px 0 rgba(255, 255, 255, 0.07),
      0 18px 52px -30px hsla(calc((var(--mod-aurora-hue, 210) + 40) * 1deg), 90%, 60%, 0.7) !important;
  }

  @keyframes yandex-music-mod-aurora {
    0% { background-position: 0% 45%; }
    50% { background-position: 55% 65%; }
    100% { background-position: 100% 30%; }
  }

  @media (prefers-reduced-motion: reduce) {
    [data-test-id="PLAYERBAR_DESKTOP"] {
      animation: none !important;
    }
  }

  html.mod-window-blurred [data-test-id="PLAYERBAR_DESKTOP"] {
    animation-play-state: paused !important;
  }
`;

const KENBURNS_CSS = `
  @keyframes yandex-music-mod-kenburns {
    from { transform: scale(1.1) translate3d(-1.4%, -1%, 0); }
    to { transform: scale(1.2) translate3d(1.4%, 1.2%, 0); }
  }

  @media (prefers-reduced-motion: reduce) {
    [id^="yandex-music-mod-background-cover"] {
      animation: none !important;
    }
  }

  html.mod-window-blurred [id^="yandex-music-mod-background-cover"] {
    animation-play-state: paused !important;
  }
`;

let applyPromise: Promise<void> | null = null;
let applyAgain = false;
let initialized = false;
let imageLayerElement: HTMLDivElement | null = null;
let dimLayerElement: HTMLDivElement | null = null;
const coverLayerElements: Array<HTMLDivElement | null> = [null, null];
let activeCoverSlot = 0;
let livingCoverUrl: string | null = null;

function createLayer(id: string, zIndex: string): HTMLDivElement {
  const layer = document.createElement("div");
  layer.id = id;
  layer.setAttribute("aria-hidden", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.zIndex = zIndex;
  layer.style.pointerEvents = "none";

  return layer;
}

function ensureImageLayer(): HTMLDivElement {
  if (!imageLayerElement) {
    imageLayerElement = createLayer(IMAGE_LAYER_ID, IMAGE_LAYER_Z);
    imageLayerElement.style.backgroundPosition = "center center";
    imageLayerElement.style.transformOrigin = "center center";
  }

  // Слои живут в <html>: приложение перерисовывает <body> и стирает чужие узлы.
  if (!imageLayerElement.isConnected) {
    document.documentElement.prepend(imageLayerElement);
  }

  return imageLayerElement;
}

function ensureCoverLayer(index: 0 | 1): HTMLDivElement {
  const existing = coverLayerElements[index];
  if (!existing) {
    const layer = createLayer(COVER_LAYER_IDS[index], COVER_LAYER_Z);
    layer.style.backgroundSize = "cover";
    layer.style.backgroundPosition = "center center";
    layer.style.backgroundRepeat = "no-repeat";
    layer.style.filter = "blur(56px) saturate(1.22) brightness(0.62)";
    layer.style.opacity = "0";
    layer.style.transition = "opacity 900ms ease";
    layer.style.willChange = "transform, opacity";
    layer.style.animation = "yandex-music-mod-kenburns 64s ease-in-out infinite alternate";
    coverLayerElements[index] = layer;
  }

  const layer = coverLayerElements[index] as HTMLDivElement;
  if (!layer.isConnected) {
    ensureImageLayer().after(layer);
    const other = coverLayerElements[index === 0 ? 1 : 0];
    if (other?.isConnected) other.after(layer);
  }

  return layer;
}

function ensureDimLayer(): HTMLDivElement {
  if (!dimLayerElement) {
    dimLayerElement = createLayer(DIM_LAYER_ID, DIM_LAYER_Z);
  }

  if (!dimLayerElement.isConnected) {
    const lastCover = coverLayerElements[1] ?? coverLayerElements[0];
    if (lastCover?.isConnected) {
      lastCover.after(dimLayerElement);
    } else {
      ensureImageLayer().after(dimLayerElement);
    }
  }

  return dimLayerElement;
}

function ensureStyle(): HTMLStyleElement {
  let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (style) return style;

  style = document.createElement("style");
  style.id = STYLE_ID;
  document.head.appendChild(style);

  return style;
}

function paintImage(settings: BackgroundSettings, dataUrl: string): void {
  const imageLayer = ensureImageLayer();
  const fit = FIT_STYLES[settings.fit];

  imageLayer.style.display = "block";
  imageLayer.style.backgroundImage = `url("${dataUrl.replace(/"/g, "%22")}")`;
  imageLayer.style.backgroundSize = fit.size;
  imageLayer.style.backgroundRepeat = fit.repeat;
  imageLayer.style.backgroundColor = settings.fit === "contain" ? "#0a0a0f" : "transparent";
  imageLayer.style.filter = settings.blur > 0 ? `blur(${settings.blur}px)` : "none";
  imageLayer.style.transform = settings.blur > 0 ? `scale(${1 + settings.blur / 200})` : "none";
}

function paintFallbackBackdrop(): void {
  const imageLayer = ensureImageLayer();

  imageLayer.style.display = "block";
  imageLayer.style.backgroundImage = FALLBACK_BACKDROP;
  imageLayer.style.backgroundSize = "cover";
  imageLayer.style.backgroundRepeat = "no-repeat";
  imageLayer.style.backgroundColor = "transparent";
  imageLayer.style.filter = "none";
  imageLayer.style.transform = "none";
}

function preloadImage(url: string): Promise<void> {
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve();
    image.onerror = () => resolve();
    image.src = url;
  });
}

async function paintCover(url: string | null): Promise<void> {
  const layers: [HTMLDivElement, HTMLDivElement] = [ensureCoverLayer(0), ensureCoverLayer(1)];

  if (!url) {
    for (const layer of layers) layer.style.opacity = "0";
    return;
  }

  const nextIndex: 0 | 1 = activeCoverSlot === 0 ? 1 : 0;
  const next = layers[nextIndex];
  const previous = layers[nextIndex === 0 ? 1 : 0];

  if (next.style.backgroundImage.includes(url.replace(/"/g, "%22"))) {
    next.style.opacity = "1";
    previous.style.opacity = "0";
    activeCoverSlot = nextIndex;
    return;
  }

  await preloadImage(url);

  next.style.backgroundImage = `url("${url.replace(/"/g, "%22")}")`;
  next.style.opacity = "1";
  previous.style.opacity = "0";
  activeCoverSlot = nextIndex;
}

function applyStyles(backdrop: boolean, visuals: LiveVisualsSettings): void {
  const style = ensureStyle();

  if (!backdrop && !visuals.aurora) {
    style.textContent = "";
    return;
  }

  const parts: string[] = [];

  if (backdrop) {
    parts.push(`
      html, body {
        background: transparent !important;
      }
      ${TRANSPARENT_SELECTORS.join(",\n      ")} {
        background: transparent !important;
      }
    `);
  }

  if (backdrop || visuals.aurora) {
    parts.push(`
      /* Плеер красится в средний цвет обложки — делаем его стеклянным,
         чтобы фон было видно и под плеером. */
      [data-test-id="PLAYERBAR_DESKTOP"] {
        --player-average-color-background: rgba(12, 12, 16, ${backdrop ? 0.58 : 0.72}) !important;
      }
    `);
  }

  if (visuals.aurora) parts.push(AURORA_CSS);
  if (backdrop) parts.push(KENBURNS_CSS);

  style.textContent = parts.join("\n");
}

async function applyNow(): Promise<void> {
  await Promise.all([ensureSettingsLoaded(), ensureVisualsLoaded()]);

  const settings = getSettings();
  const visuals = getVisualsSettings();
  const image = settings.enabled ? await getBackgroundImage() : null;
  const customUrl = image?.dataUrl ?? null;
  const coverUrl = visuals.livingCover ? livingCoverUrl : null;
  const backdrop = Boolean(customUrl || coverUrl || visuals.wallpaper);

  await paintCover(coverUrl);

  if (coverUrl) {
    ensureImageLayer().style.display = "none";
  } else if (customUrl) {
    paintImage(settings, customUrl);
  } else if (backdrop) {
    paintFallbackBackdrop();
  } else {
    ensureImageLayer().style.display = "none";
  }

  const dimLayer = ensureDimLayer();
  if (backdrop) {
    dimLayer.style.display = "block";
    dimLayer.style.background = `rgba(0, 0, 0, ${settings.dim / 100})`;
  } else {
    dimLayer.style.display = "none";
  }

  applyStyles(backdrop, visuals);
}

export function setLivingCover(url: string | null): void {
  if (livingCoverUrl === url) return;
  livingCoverUrl = url;
  void refreshBackground();
}

export function refreshBackground(): Promise<void> {
  if (applyPromise) {
    applyAgain = true;
    return applyPromise;
  }

  applyPromise = applyNow()
    .catch((error) => {
      console.error("[Backgrounds] Failed to apply background:", error);
    })
    .finally(() => {
      applyPromise = null;

      if (applyAgain) {
        applyAgain = false;
        void refreshBackground();
      }
    });

  return applyPromise;
}

export function initBackgrounds(): void {
  if (initialized) return;
  initialized = true;

  const start = () => void refreshBackground();

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start, { once: true });
  } else {
    start();
  }

  window.yandexMusicMod.onStorageChanged((key: string) => {
    if (key.startsWith("backgrounds/") || key.startsWith("visuals/")) void refreshBackground();
  });

  // Приложение пересобирает <body> и удаляет слои фона — возвращаем их на место.
  let restoreTimer: number | null = null;

  const needsRestore = (): boolean => {
    if (imageLayerElement && imageLayerElement.style.display !== "none" && !imageLayerElement.isConnected) {
      return true;
    }

    if (dimLayerElement && dimLayerElement.style.display !== "none" && !dimLayerElement.isConnected) {
      return true;
    }

    return coverLayerElements.some(
      (coverLayer) => coverLayer !== null && coverLayer.style.opacity !== "0" && !coverLayer.isConnected,
    );
  };

  const restoreLayers = () => {
    restoreTimer = null;

    if (imageLayerElement && imageLayerElement.style.display !== "none" && !imageLayerElement.isConnected) {
      ensureImageLayer();
    }

    if (dimLayerElement && dimLayerElement.style.display !== "none" && !dimLayerElement.isConnected) {
      ensureDimLayer();
    }

    coverLayerElements.forEach((coverLayer, index) => {
      if (coverLayer && coverLayer.style.opacity !== "0" && !coverLayer.isConnected) {
        ensureCoverLayer(index as 0 | 1);
      }
    });
  };

  // <body> за время жизни приложения может быть заменён: следим за актуальным.
  let observedBody: HTMLElement | null = null;
  let bodyObserver: MutationObserver | null = null;

  const observeBody = () => {
    const body = document.body;
    if (!body || body === observedBody) return;

    observedBody = body;
    bodyObserver?.disconnect();
    bodyObserver = new MutationObserver(scheduleRestore);
    bodyObserver.observe(body, { childList: true });
  };

  const scheduleRestore = () => {
    observeBody();

    // Слой на месте — работать нечего: мутации DOM сами по себе нам не нужны.
    if (restoreTimer !== null || !needsRestore()) return;

    restoreTimer = window.setTimeout(restoreLayers, RESTORE_DEBOUNCE_MS);
  };

  new MutationObserver(scheduleRestore).observe(document.documentElement, { childList: true });
  observeBody();
}
