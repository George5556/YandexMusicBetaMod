const SALT = "maple-season-2026";
const HASH = "e012e83c564446e0fbdb487873243c5adea1e063d8b23e9c787e0a291b2d1abd";

export const SEASON_KEYS = {
  unlocked: "seasons/unlocked",
  enabled: "seasons/enabled",
  mode: "seasons/mode",
} as const;

export type SeasonMode = "auto" | "spring" | "summer" | "autumn" | "winter";

export async function checkSeasonCode(input: string): Promise<boolean> {
  const value = input.trim();
  if (!value) return false;

  const bytes = new TextEncoder().encode(`${value}|${SALT}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");

  return hex === HASH;
}

export function currentSeason(date = new Date()): Exclude<SeasonMode, "auto"> {
  const month = date.getMonth();
  if (month === 11 || month <= 1) return "winter";
  if (month <= 4) return "spring";
  if (month <= 7) return "summer";
  return "autumn";
}

export const SEASON_LABELS: Record<SeasonMode, string> = {
  auto: "Авто (по месяцу)",
  spring: "Весна — лепестки",
  summer: "Лето — светлячки",
  autumn: "Осень — листья",
  winter: "Зима — снег",
};
