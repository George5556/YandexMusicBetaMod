import { ensureSettingsLoaded, getSettings } from "./settings";
import type { BackgroundFit, BackgroundSettings } from "./settings";
import { getBackgroundImage } from "./storage";

const STYLE_ID = "yandex-music-mod-background-style";
const IMAGE_LAYER_ID = "yandex-music-mod-background";
const DIM_LAYER_ID = "yandex-music-mod-background-dim";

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

let applyPromise: Promise<void> | null = null;
let applyAgain = false;
let initialized = false;
let imageLayerElement: HTMLDivElement | null = null;
let dimLayerElement: HTMLDivElement | null = null;

function createLayer(id: string): HTMLDivElement {
  const layer = document.createElement("div");
  layer.id = id;
  layer.setAttribute("aria-hidden", "true");
  layer.style.position = "fixed";
  layer.style.inset = "0";
  layer.style.zIndex = "-1";
  layer.style.pointerEvents = "none";

  return layer;
}

function ensureImageLayer(): HTMLDivElement {
  if (!imageLayerElement) {
    imageLayerElement = createLayer(IMAGE_LAYER_ID);
    imageLayerElement.style.backgroundPosition = "center center";
    imageLayerElement.style.transformOrigin = "center center";
  }

  // Слои живут в <html>: приложение перерисовывает <body> и стирает чужие узлы.
  if (!imageLayerElement.isConnected) {
    document.documentElement.prepend(imageLayerElement);
  }

  return imageLayerElement;
}

function ensureDimLayer(): HTMLDivElement {
  if (!dimLayerElement) {
    dimLayerElement = createLayer(DIM_LAYER_ID);
  }

  if (!dimLayerElement.isConnected) {
    ensureImageLayer().after(dimLayerElement);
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

function hideLayers(): void {
  ensureImageLayer().style.display = "none";
  ensureDimLayer().style.display = "none";
  ensureStyle().textContent = "";
}

function paint(settings: BackgroundSettings, dataUrl: string): void {
  const imageLayer = ensureImageLayer();
  const dimLayer = ensureDimLayer();
  const fit = FIT_STYLES[settings.fit];

  imageLayer.style.display = "block";
  imageLayer.style.backgroundImage = `url("${dataUrl.replace(/"/g, "%22")}")`;
  imageLayer.style.backgroundSize = fit.size;
  imageLayer.style.backgroundRepeat = fit.repeat;
  imageLayer.style.backgroundColor = settings.fit === "contain" ? "#0a0a0f" : "transparent";
  imageLayer.style.filter = settings.blur > 0 ? `blur(${settings.blur}px)` : "none";
  imageLayer.style.transform = settings.blur > 0 ? `scale(${1 + settings.blur / 200})` : "none";

  dimLayer.style.display = "block";
  dimLayer.style.background = `rgba(0, 0, 0, ${settings.dim / 100})`;

  ensureStyle().textContent = `
    html, body {
      background: transparent !important;
    }
    ${TRANSPARENT_SELECTORS.join(",\n    ")} {
      background: transparent !important;
    }
    /* Плеер красится в средний цвет обложки — делаем его стеклянным,
       чтобы пользовательский фон было видно и под плеером. */
    [data-test-id="PLAYERBAR_DESKTOP"] {
      --player-average-color-background: rgba(12, 12, 16, 0.55) !important;
    }
  `;
}

async function applyNow(): Promise<void> {
  await ensureSettingsLoaded();

  const settings = getSettings();
  if (!settings.enabled) {
    hideLayers();
    return;
  }

  const image = await getBackgroundImage();
  if (!image?.dataUrl) {
    hideLayers();
    return;
  }

  paint(settings, image.dataUrl);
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
    if (key.startsWith("backgrounds/")) void refreshBackground();
  });

  // Приложение пересобирает <body> и удаляет слои фона — возвращаем их на место.
  let restoreScheduled = false;
  const scheduleRestore = () => {
    if (restoreScheduled) return;
    restoreScheduled = true;

    requestAnimationFrame(() => {
      restoreScheduled = false;

      if (!getSettings()?.enabled) return;
      if (!imageLayerElement && !dimLayerElement) return;
      if (imageLayerElement?.style.display === "none") return;

      ensureImageLayer();
      ensureDimLayer();
    });
  };

  new MutationObserver(scheduleRestore).observe(document.documentElement, { childList: true });
  new MutationObserver(scheduleRestore).observe(document.body ?? document.documentElement, {
    childList: true,
  });
}
