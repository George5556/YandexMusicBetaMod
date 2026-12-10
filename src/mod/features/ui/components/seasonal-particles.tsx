import { useEffect, useState } from "react";

import Snowfall from "react-snowfall";

import { SEASON_KEYS, currentSeason, type SeasonMode } from "~/mod/features/seasons/secret";

type ResolvedSeason = Exclude<SeasonMode, "auto">;

interface SeasonConfig {
  color?: string;
  image?: string;
  count: number;
  radius: [number, number];
  speed: [number, number];
  wind: [number, number];
  opacity: [number, number];
  rotationSpeed?: [number, number];
  enable3DRotation?: boolean;
}

const svgUrl = (inner: string) =>
  `data:image/svg+xml;charset=utf-8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24">${inner}</svg>`,
  )}`;

const PETAL = svgUrl(
  '<ellipse cx="12" cy="12" rx="8" ry="4" fill="#ff9ec7" transform="rotate(-25 12 12)"/><ellipse cx="12" cy="12" rx="4" ry="2" fill="#ffc4dd" opacity="0.7"/>',
);
const LEAF = svgUrl(
  '<path d="M12 2c6 4 6 14 0 20-6-6-6-16 0-20Z" fill="#e07a2f"/><path d="M12 5v14" stroke="#a34d12" stroke-width="1" opacity="0.8"/>',
);
const FIREFLY = svgUrl(
  '<circle cx="12" cy="12" r="9" fill="#ffe37a" opacity="0.22"/><circle cx="12" cy="12" r="4" fill="#ffef9f"/>',
);

const CONFIG: Record<ResolvedSeason, SeasonConfig> = {
  winter: {
    color: "#ffffff",
    count: 55,
    radius: [1, 2.5],
    speed: [0.6, 2],
    wind: [-0.4, 1.2],
    opacity: [0.25, 0.6],
  },
  spring: {
    image: PETAL,
    count: 26,
    radius: [4, 8],
    speed: [0.4, 1.4],
    wind: [0.4, 2],
    opacity: [0.5, 0.9],
    rotationSpeed: [-2, 2],
    enable3DRotation: true,
  },
  summer: {
    image: FIREFLY,
    count: 20,
    radius: [3, 6],
    speed: [0.05, 0.4],
    wind: [-0.5, 0.5],
    opacity: [0.35, 0.85],
  },
  autumn: {
    image: LEAF,
    count: 24,
    radius: [4, 9],
    speed: [0.5, 1.6],
    wind: [-1.4, 0.6],
    opacity: [0.5, 0.95],
    rotationSpeed: [-3, 3],
    enable3DRotation: true,
  },
};

export function SeasonalParticles() {
  const [unlocked, setUnlocked] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<SeasonMode>("auto");
  const [images, setImages] = useState<HTMLImageElement[] | undefined>(undefined);

  useEffect(() => {
    (async () => {
      const [savedUnlocked, savedEnabled, savedMode] = await Promise.all([
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.unlocked),
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.enabled),
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.mode),
      ]);

      setUnlocked(savedUnlocked === true);
      setEnabled(savedEnabled === true);
      if (savedMode === "auto" || savedMode === "spring" || savedMode === "summer" || savedMode === "autumn" || savedMode === "winter") {
        setMode(savedMode);
      }
    })();

    window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
      if (key === SEASON_KEYS.unlocked) setUnlocked(value === true);
      if (key === SEASON_KEYS.enabled) setEnabled(value === true);
      if (key === SEASON_KEYS.mode && typeof value === "string") setMode(value as SeasonMode);
    });
  }, []);

  const season: ResolvedSeason = mode === "auto" ? currentSeason() : mode;
  const config = CONFIG[season];

  useEffect(() => {
    if (!config.image) {
      setImages(undefined);
      return;
    }

    let cancelled = false;
    const image = new Image();
    image.onload = () => {
      if (!cancelled) setImages([image]);
    };
    image.src = config.image;

    return () => {
      cancelled = true;
    };
  }, [config.image]);

  if (!unlocked || !enabled) return null;

  return (
    <Snowfall
      key={season}
      color={config.color ?? "#ffffff"}
      images={images}
      snowflakeCount={config.count}
      radius={config.radius}
      speed={config.speed}
      wind={config.wind}
      opacity={config.opacity}
      rotationSpeed={config.rotationSpeed}
      enable3DRotation={config.enable3DRotation}
      style={{
        position: "fixed",
        left: 0,
        top: 0,
        width: "100vw",
        height: "100vh",
        zIndex: 20,
        pointerEvents: "none",
      }}
    />
  );
}
