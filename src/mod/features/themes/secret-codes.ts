import { checkSeasonCode } from "~/mod/features/seasons/secret";

export type ThemeId = "neon" | "terminal" | "vhs" | "glass";

export const THEME_KEYS = {
  unlocked: "themes/unlocked",
  active: "themes/active",
} as const;

export const THEME_LABELS: Record<ThemeId, string> = {
  neon: "Neon Tokyo",
  terminal: "Terminal 1984",
  vhs: "VHS",
  glass: "Glass 2.0",
};

const SALT = "maple-secret-2026";
const HASHES: Array<{ hash: string; theme: ThemeId }> = [
  { hash: "a7b767d9355e5b0922ecd24a60fdf53e6d4d724830908c3b61d78d5cd9ab6345", theme: "neon" },
  { hash: "c0134d1bec299c892e6407db48206dc145ffbcb874be405bc6812236213773a2", theme: "terminal" },
  { hash: "0ca69e6cbb4e0ff6bd38701c4db5394db38b5ecadffd48478598e83e9f30d04d", theme: "vhs" },
  { hash: "e30331bab3ac7dd78a1205bb828d10cf20649a38cffc3549c98fa04244d1d9a4", theme: "glass" },
];

export type SecretResult = { type: "season" } | { type: "theme"; theme: ThemeId } | null;

async function sha256Hex(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function resolveSecret(input: string): Promise<SecretResult> {
  const value = input.trim();
  if (!value) return null;

  if (await checkSeasonCode(value)) {
    return { type: "season" };
  }

  const hash = await sha256Hex(`${value}|${SALT}`);
  const match = HASHES.find((item) => item.hash === hash);
  return match ? { type: "theme", theme: match.theme } : null;
}
