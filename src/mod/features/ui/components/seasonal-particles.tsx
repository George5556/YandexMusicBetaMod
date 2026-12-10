import { useEffect, useMemo, useState } from "react";

import Snowfall from "react-snowfall";

import { SEASON_KEYS, currentSeason, type SeasonMode } from "~/mod/features/seasons/secret";

type ResolvedSeason = Exclude<SeasonMode, "auto">;

interface SeasonConfig {
  color?: string;
  particle?: "petal" | "leaf" | "firefly";
  count: number;
  radius: [number, number];
  speed: [number, number];
  wind: [number, number];
  opacity: [number, number];
  rotationSpeed?: [number, number];
  enable3DRotation?: boolean;
}

function makePetal(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.translate(16, 16);
  ctx.rotate(-0.45);
  const gradient = ctx.createLinearGradient(-12, 0, 12, 0);
  gradient.addColorStop(0, "#ff9ec7");
  gradient.addColorStop(1, "#ffd3e6");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.ellipse(0, 0, 12, 6, 0, 0, Math.PI * 2);
  ctx.fill();
  return canvas;
}

function makeLeaf(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  ctx.translate(16, 16);
  const gradient = ctx.createLinearGradient(0, -14, 0, 14);
  gradient.addColorStop(0, "#f0a050");
  gradient.addColorStop(1, "#c05a18");
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(0, -14);
  ctx.bezierCurveTo(10, -8, 10, 8, 0, 14);
  ctx.bezierCurveTo(-10, 8, -10, -8, 0, -14);
  ctx.fill();
  ctx.strokeStyle = "rgba(120, 60, 20, 0.8)";
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.lineTo(0, 11);
  ctx.stroke();
  return canvas;
}

function makeFirefly(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;

  const glow = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
  glow.addColorStop(0, "rgba(255, 245, 160, 1)");
  glow.addColorStop(0.35, "rgba(255, 227, 122, 0.75)");
  glow.addColorStop(1, "rgba(255, 227, 122, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, 32, 32);
  return canvas;
}

const CONFIG: Record<ResolvedSeason, SeasonConfig> = {
  winter: {
    color: "#ffffff",
    count: 70,
    radius: [2, 4],
    speed: [0.6, 2],
    wind: [-0.4, 1.2],
    opacity: [0.3, 0.7],
  },
  spring: {
    particle: "petal",
    count: 32,
    radius: [10, 20],
    speed: [0.4, 1.4],
    wind: [0.4, 2],
    opacity: [0.65, 1],
    rotationSpeed: [-2, 2],
  },
  summer: {
    particle: "firefly",
    count: 26,
    radius: [8, 16],
    speed: [0.05, 0.4],
    wind: [-0.5, 0.5],
    opacity: [0.5, 1],
  },
  autumn: {
    particle: "leaf",
    count: 30,
    radius: [12, 26],
    speed: [0.5, 1.6],
    wind: [-1.4, 0.6],
    opacity: [0.65, 1],
    rotationSpeed: [-3, 3],
  },
};

const PARTICLES = {
  petal: makePetal,
  leaf: makeLeaf,
  firefly: makeFirefly,
} as const;

export function SeasonalParticles() {
  const [unlocked, setUnlocked] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [mode, setMode] = useState<SeasonMode>("auto");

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

  const images = useMemo(() => {
    if (!config.particle) return undefined;
    return [PARTICLES[config.particle]()];
  }, [config.particle]);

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
