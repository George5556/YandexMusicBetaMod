export interface LiveVisualsSettings {
  aurora: boolean;
  auroraIntensity: number;
  wallpaper: boolean;
  wallpaperOpacity: number;
  livingCover: boolean;
}

export const LIVE_VISUALS_KEYS = {
  aurora: "visuals/aurora",
  auroraIntensity: "visuals/auroraIntensity",
  wallpaper: "visuals/wallpaper",
  wallpaperOpacity: "visuals/wallpaperOpacity",
  livingCover: "visuals/livingCover",
} as const;

export const LIVE_VISUALS_LIMITS = {
  auroraIntensity: { min: 20, max: 100, fallback: 65 },
  wallpaperOpacity: { min: 5, max: 60, fallback: 20 },
} as const;

const DEFAULT_SETTINGS: LiveVisualsSettings = {
  aurora: true,
  auroraIntensity: LIVE_VISUALS_LIMITS.auroraIntensity.fallback,
  wallpaper: true,
  wallpaperOpacity: LIVE_VISUALS_LIMITS.wallpaperOpacity.fallback,
  livingCover: true,
};

let currentSettings: LiveVisualsSettings = { ...DEFAULT_SETTINGS };
let settingsLoadingPromise: Promise<void> | null = null;

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

function readNumber(value: unknown, fallback: number, min: number, max: number): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.round(value)));
}

async function loadSettings(): Promise<void> {
  const [aurora, auroraIntensity, wallpaper, wallpaperOpacity, livingCover] = await Promise.all([
    window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.aurora),
    window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.auroraIntensity),
    window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.wallpaper),
    window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.wallpaperOpacity),
    window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.livingCover),
  ]);

  currentSettings = {
    aurora: readBoolean(aurora, DEFAULT_SETTINGS.aurora),
    auroraIntensity: readNumber(
      auroraIntensity,
      DEFAULT_SETTINGS.auroraIntensity,
      LIVE_VISUALS_LIMITS.auroraIntensity.min,
      LIVE_VISUALS_LIMITS.auroraIntensity.max,
    ),
    wallpaper: readBoolean(wallpaper, DEFAULT_SETTINGS.wallpaper),
    wallpaperOpacity: readNumber(
      wallpaperOpacity,
      DEFAULT_SETTINGS.wallpaperOpacity,
      LIVE_VISUALS_LIMITS.wallpaperOpacity.min,
      LIVE_VISUALS_LIMITS.wallpaperOpacity.max,
    ),
    livingCover: readBoolean(livingCover, DEFAULT_SETTINGS.livingCover),
  };
}

export function ensureVisualsLoaded(): Promise<void> {
  if (!settingsLoadingPromise) {
    settingsLoadingPromise = loadSettings().catch((error) => {
      console.error("[LiveVisuals] Failed to load settings:", error);
    });
  }

  return settingsLoadingPromise;
}

export function getVisualsSettings(): LiveVisualsSettings {
  return currentSettings;
}

export function initVisualSettings(): void {
  void ensureVisualsLoaded();

  window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
    switch (key) {
      case LIVE_VISUALS_KEYS.aurora:
        currentSettings = { ...currentSettings, aurora: readBoolean(value, DEFAULT_SETTINGS.aurora) };
        break;
      case LIVE_VISUALS_KEYS.auroraIntensity:
        currentSettings = {
          ...currentSettings,
          auroraIntensity: readNumber(
            value,
            DEFAULT_SETTINGS.auroraIntensity,
            LIVE_VISUALS_LIMITS.auroraIntensity.min,
            LIVE_VISUALS_LIMITS.auroraIntensity.max,
          ),
        };
        break;
      case LIVE_VISUALS_KEYS.wallpaper:
        currentSettings = { ...currentSettings, wallpaper: readBoolean(value, DEFAULT_SETTINGS.wallpaper) };
        break;
      case LIVE_VISUALS_KEYS.wallpaperOpacity:
        currentSettings = {
          ...currentSettings,
          wallpaperOpacity: readNumber(
            value,
            DEFAULT_SETTINGS.wallpaperOpacity,
            LIVE_VISUALS_LIMITS.wallpaperOpacity.min,
            LIVE_VISUALS_LIMITS.wallpaperOpacity.max,
          ),
        };
        break;
      case LIVE_VISUALS_KEYS.livingCover:
        currentSettings = {
          ...currentSettings,
          livingCover: readBoolean(value, DEFAULT_SETTINGS.livingCover),
        };
        break;
    }
  });
}
