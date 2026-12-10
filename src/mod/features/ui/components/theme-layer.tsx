import { useEffect, useState } from "react";

import { THEME_KEYS, type ThemeId } from "~/mod/features/themes/secret-codes";
import { THEME_CSS } from "~/mod/features/themes/styles";

const STYLE_ID = "yandex-music-mod-theme-style";

export function ThemeLayer() {
  const [active, setActive] = useState<string | null>(null);
  const [unlocked, setUnlocked] = useState<string[]>([]);

  useEffect(() => {
    (async () => {
      const [savedActive, savedUnlocked] = await Promise.all([
        window.yandexMusicMod.getStorageValue(THEME_KEYS.active),
        window.yandexMusicMod.getStorageValue(THEME_KEYS.unlocked),
      ]);

      setActive(typeof savedActive === "string" ? savedActive : null);
      setUnlocked(Array.isArray(savedUnlocked) ? savedUnlocked.filter((item) => typeof item === "string") : []);
    })();

    window.yandexMusicMod.onStorageChanged((key: string, value: unknown) => {
      if (key === THEME_KEYS.active) setActive(typeof value === "string" ? value : null);
      if (key === THEME_KEYS.unlocked) {
        setUnlocked(Array.isArray(value) ? value.filter((item) => typeof item === "string") : []);
      }
    });
  }, []);

  useEffect(() => {
    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!style) {
      style = document.createElement("style");
      style.id = STYLE_ID;
      document.head.appendChild(style);
    }

    style.textContent = active && unlocked.includes(active) ? (THEME_CSS[active as ThemeId] ?? "") : "";
  }, [active, unlocked]);

  return null;
}
