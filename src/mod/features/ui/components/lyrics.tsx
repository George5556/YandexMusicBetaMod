import { useCallback, useEffect, useState } from "react";

import { getCustomLyrics, setCustomLyrics, deleteCustomLyrics } from "~/mod/features/lyrics/storage";
import { LYRICS_SETTINGS_KEYS } from "~/mod/features/lyrics/settings";
import { readCurrentTrack, type CurrentTrack } from "~/mod/features/lyrics/current-track";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { Button } from "@ui/components/ui/button";
import { If } from "@ui/components/ui/if";
import { Alert } from "@ui/components/ui/alert";
import { toast } from "sonner";

import { Info, Music2, RefreshCw, Save, Trash2 } from "lucide-react";

export function Lyrics() {
  const [enabled, setEnabled] = useState(true);
  const [preferSynced, setPreferSynced] = useState(true);
  const [unlockNonMusic, setUnlockNonMusic] = useState(false);
  const [useLrclib, setUseLrclib] = useState(true);

  const [track, setTrack] = useState<CurrentTrack | null>(null);
  const [customText, setCustomText] = useState("");
  const [isLoadingTrack, setIsLoadingTrack] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const refreshTrack = useCallback(async () => {
    setIsLoadingTrack(true);

    try {
      const current = await readCurrentTrack();
      setTrack(current);

      if (current) {
        const existing = await getCustomLyrics(current.id);
        setCustomText(existing?.text ?? "");
      } else {
        setCustomText("");
      }
    } finally {
      setIsLoadingTrack(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const [savedEnabled, savedPreferSynced, savedUnlockNonMusic, savedUseLrclib] = await Promise.all([
        window.yandexMusicMod.getStorageValue(LYRICS_SETTINGS_KEYS.enabled),
        window.yandexMusicMod.getStorageValue(LYRICS_SETTINGS_KEYS.preferSynced),
        window.yandexMusicMod.getStorageValue(LYRICS_SETTINGS_KEYS.unlockNonMusic),
        window.yandexMusicMod.getStorageValue(LYRICS_SETTINGS_KEYS.useLrclib),
      ]);

      setEnabled(savedEnabled !== false);
      setPreferSynced(savedPreferSynced !== false);
      setUnlockNonMusic(savedUnlockNonMusic === true);
      setUseLrclib(savedUseLrclib !== false);

      void refreshTrack();
    })();
  }, [refreshTrack]);

  const handleSave = async () => {
    if (!track) return;

    const text = customText.trim();
    if (!text) {
      toast.error("Введите текст песни");
      return;
    }

    setIsSaving(true);

    try {
      await setCustomLyrics({
        trackId: track.id,
        title: track.title,
        artists: track.artists,
        text,
      });

      toast.success("Свой текст сохранён", {
        description:
          "Он будет показан вместо текста из LRCLib. Обновите трек (переключите его), чтобы увидеть изменения.",
      });
    } catch (error) {
      console.error("[Lyrics] Failed to save custom lyrics:", error);
      toast.error("Не удалось сохранить текст");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!track) return;

    try {
      await deleteCustomLyrics(track.id);
      setCustomText("");
      toast.success("Свой текст удалён");
    } catch (error) {
      console.error("[Lyrics] Failed to delete custom lyrics:", error);
      toast.error("Не удалось удалить текст");
    }
  };

  return (
    <ExpandableCard
      title="Тексты песен"
      icon={<Music2 className="h-4 w-4" />}
      onOpenChange={(open) => {
        if (open) void refreshTrack();
      }}
    >
      <div className="flex flex-col gap-5 pt-2 px-3">
        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Тексты берутся из открытой базы LRCLib и не требуют подписки Плюс. Если трека нет в базе — добавьте свой
            текст ниже. С Плюсом LRCLib можно отключить — тогда показывается официальный текст Яндекса.
          </div>
        </Alert>

        <div className="flex items-center gap-3">
          <Switch
            id="lyrics-toggle"
            checked={enabled}
            onCheckedChange={(value) => {
              setEnabled(value);
              window.yandexMusicMod.setStorageValue(LYRICS_SETTINGS_KEYS.enabled, value);
            }}
          />
          <Label htmlFor="lyrics-toggle" className="cursor-pointer">
            Показывать тексты песен
          </Label>
        </div>

        <If condition={enabled}>
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="lyrics-lrclib-toggle" className="cursor-pointer">
                Брать тексты из LRCLib
              </Label>
              <span className="text-muted-foreground text-xs">
                Выключите, если есть Плюс — тогда показывается официальный текст Яндекса. Свои тексты из поля ниже работают в
                любом случае. Переключите трек, чтобы применить.
              </span>
            </div>
            <Switch
              id="lyrics-lrclib-toggle"
              checked={useLrclib}
              onCheckedChange={(value) => {
                setUseLrclib(value);
                window.yandexMusicMod.setStorageValue(LYRICS_SETTINGS_KEYS.useLrclib, value);
              }}
            />
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="lyrics-prefer-synced-toggle"
              checked={preferSynced}
              onCheckedChange={(value) => {
                setPreferSynced(value);
                window.yandexMusicMod.setStorageValue(LYRICS_SETTINGS_KEYS.preferSynced, value);
              }}
            />
            <Label htmlFor="lyrics-prefer-synced-toggle" className="cursor-pointer">
              Предпочитать синхронизированный текст
            </Label>
          </div>

          <div className="flex items-center gap-3">
            <Switch
              id="lyrics-unlock-non-music-toggle"
              checked={unlockNonMusic}
              onCheckedChange={(value) => {
                setUnlockNonMusic(value);
                window.yandexMusicMod.setStorageValue(LYRICS_SETTINGS_KEYS.unlockNonMusic, value);
              }}
            />
            <Label htmlFor="lyrics-unlock-non-music-toggle" className="cursor-pointer">
              Искать тексты для подкастов и другого не-музыкального контента
            </Label>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="text-sm font-semibold">Свой текст для текущего трека</span>
                <span className="text-muted-foreground text-xs">
                  {track ? [track.artists, track.title].filter(Boolean).join(" — ") || `Трек #${track.id}` : "Трек не найден в плеере"}
                </span>
              </div>

              <Button
                variant="ghost"
                size="icon"
                onClick={() => void refreshTrack()}
                disabled={isLoadingTrack}
                title="Обновить текущий трек"
              >
                <RefreshCw className={isLoadingTrack ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
              </Button>
            </div>

            <textarea
              className="border-input bg-background placeholder:text-muted-foreground focus-visible:ring-ring/50 min-h-40 w-full resize-y rounded-md border px-3 py-2 font-mono text-sm outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50"
              placeholder={
                "Вставьте текст песни.\n\nМожно вставить и LRC с таймкодами вида [00:12.34]текст — тогда текст будет синхронизирован."
              }
              value={customText}
              onChange={(event) => setCustomText(event.target.value)}
              disabled={!track}
            />

            <div className="flex gap-2">
              <Button
                variant="default"
                size="sm"
                className="flex-1"
                onClick={() => void handleSave()}
                disabled={!track || isSaving}
              >
                <Save className="h-4 w-4" />
                Сохранить
              </Button>

              <Button variant="outline" size="sm" onClick={() => void handleDelete()} disabled={!track || isSaving}>
                <Trash2 className="h-4 w-4" />
                Удалить
              </Button>
            </div>
          </div>
        </If>
      </div>
    </ExpandableCard>
  );
}
