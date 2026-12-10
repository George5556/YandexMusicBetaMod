import { useEffect, useRef, useState, type ChangeEvent } from "react";

import { BACKGROUND_LIMITS, BACKGROUND_SETTINGS_KEYS, type BackgroundFit } from "~/mod/features/backgrounds/settings";
import { refreshBackground } from "~/mod/features/backgrounds/backgrounds";
import { deleteBackgroundImage, getBackgroundImage, saveBackgroundImage } from "~/mod/features/backgrounds/storage";
import {
  LIVE_VISUALS_KEYS,
  LIVE_VISUALS_LIMITS,
} from "~/mod/features/live-visuals/settings";

import { ExpandableCard } from "@ui/components/ui/expandable-card";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import { Button } from "@ui/components/ui/button";
import { If } from "@ui/components/ui/if";
import { Alert } from "@ui/components/ui/alert";
import { Slider } from "@ui/components/ui/slider";
import { Separator } from "@ui/components/ui/separator";
import { Input } from "@ui/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@ui/components/ui/select";
import { toast } from "sonner";

import { Image as ImageIcon, Info, KeyRound, Sparkles, Trash2, Upload } from "lucide-react";

import { SEASON_KEYS, SEASON_LABELS, type SeasonMode } from "~/mod/features/seasons/secret";
import { THEME_KEYS, THEME_LABELS, resolveSecret, type ThemeId } from "~/mod/features/themes/secret-codes";

const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_DIMENSION = 2560;
const KEEP_ORIGINAL_BYTES = 4 * 1024 * 1024;

const FIT_OPTIONS: Array<{ value: BackgroundFit; label: string }> = [
  { value: "cover", label: "Заполнить экран" },
  { value: "contain", label: "Вписать целиком" },
  { value: "stretch", label: "Растянуть" },
  { value: "tile", label: "Плитка" },
];

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"));
    reader.readAsDataURL(file);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Failed to load image"));
    image.src = src;
  });
}

async function prepareImage(file: File): Promise<string> {
  const original = await readFileAsDataUrl(file);

  // SVG и GIF лучше оставить как есть: вектор не теряет качество, а GIF — анимацию.
  if (file.type === "image/svg+xml" || file.type === "image/gif") return original;

  const shouldDownscale = file.size > KEEP_ORIGINAL_BYTES;
  if (!shouldDownscale) return original;

  try {
    const image = await loadImage(original);
    const scale = Math.min(1, MAX_DIMENSION / Math.max(image.naturalWidth, image.naturalHeight));
    if (scale >= 1) return original;

    const canvas = document.createElement("canvas");
    canvas.width = Math.round(image.naturalWidth * scale);
    canvas.height = Math.round(image.naturalHeight * scale);

    const context = canvas.getContext("2d");
    if (!context) return original;

    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  } catch (error) {
    console.warn("[Backgrounds] Failed to downscale image, using original:", error);
    return original;
  }
}

export function Backgrounds() {
  const [enabled, setEnabled] = useState(false);
  const [blur, setBlur] = useState<number>(BACKGROUND_LIMITS.blur.fallback);
  const [dim, setDim] = useState<number>(BACKGROUND_LIMITS.dim.fallback);
  const [fit, setFit] = useState<BackgroundFit>("cover");
  const [preview, setPreview] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [aurora, setAurora] = useState(true);
  const [auroraIntensity, setAuroraIntensity] = useState<number>(LIVE_VISUALS_LIMITS.auroraIntensity.fallback);
  const [wallpaper, setWallpaper] = useState(true);
  const [wallpaperOpacity, setWallpaperOpacity] = useState<number>(LIVE_VISUALS_LIMITS.wallpaperOpacity.fallback);
  const [livingCover, setLivingCover] = useState(true);

  const [seasonsUnlocked, setSeasonsUnlocked] = useState(false);
  const [seasonsEnabled, setSeasonsEnabled] = useState(false);
  const [seasonMode, setSeasonMode] = useState<SeasonMode>("auto");
  const [secretInput, setSecretInput] = useState("");
  const [secretError, setSecretError] = useState(false);
  const [checkingSecret, setCheckingSecret] = useState(false);
  const [unlockedThemes, setUnlockedThemes] = useState<string[]>([]);
  const [activeTheme, setActiveTheme] = useState<string>("default");

  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    (async () => {
      const [
        savedEnabled,
        savedBlur,
        savedDim,
        savedFit,
        image,
        savedAurora,
        savedAuroraIntensity,
        savedWallpaper,
        savedWallpaperOpacity,
        savedLivingCover,
        savedSeasonsUnlocked,
        savedSeasonsEnabled,
        savedSeasonMode,
        savedThemesUnlocked,
        savedThemeActive,
      ] = await Promise.all([
        window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.enabled),
        window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.blur),
        window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.dim),
        window.yandexMusicMod.getStorageValue(BACKGROUND_SETTINGS_KEYS.fit),
        getBackgroundImage(),
        window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.aurora),
        window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.auroraIntensity),
        window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.wallpaper),
        window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.wallpaperOpacity),
        window.yandexMusicMod.getStorageValue(LIVE_VISUALS_KEYS.livingCover),
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.unlocked),
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.enabled),
        window.yandexMusicMod.getStorageValue(SEASON_KEYS.mode),
        window.yandexMusicMod.getStorageValue(THEME_KEYS.unlocked),
        window.yandexMusicMod.getStorageValue(THEME_KEYS.active),
      ]);

      setEnabled(savedEnabled === true);
      if (typeof savedBlur === "number") setBlur(savedBlur);
      if (typeof savedDim === "number") setDim(savedDim);
      if (savedFit === "cover" || savedFit === "contain" || savedFit === "stretch" || savedFit === "tile") {
        setFit(savedFit);
      }

      if (typeof savedAurora === "boolean") setAurora(savedAurora);
      if (typeof savedAuroraIntensity === "number") setAuroraIntensity(savedAuroraIntensity);
      if (typeof savedWallpaper === "boolean") setWallpaper(savedWallpaper);
      if (typeof savedWallpaperOpacity === "number") setWallpaperOpacity(savedWallpaperOpacity);
      if (typeof savedLivingCover === "boolean") setLivingCover(savedLivingCover);
      if (typeof savedSeasonsUnlocked === "boolean") setSeasonsUnlocked(savedSeasonsUnlocked);
      if (typeof savedSeasonsEnabled === "boolean") setSeasonsEnabled(savedSeasonsEnabled);
      if (
        savedSeasonMode === "auto" ||
        savedSeasonMode === "spring" ||
        savedSeasonMode === "summer" ||
        savedSeasonMode === "autumn" ||
        savedSeasonMode === "winter"
      ) {
        setSeasonMode(savedSeasonMode);
      }

      if (Array.isArray(savedThemesUnlocked)) {
        setUnlockedThemes(savedThemesUnlocked.filter((item): item is string => typeof item === "string"));
      }
      if (typeof savedThemeActive === "string") setActiveTheme(savedThemeActive);

      setPreview(image?.dataUrl ?? null);
      setFileName(image?.name ?? null);
    })();
  }, []);

  const persist = (key: string, value: unknown) => {
    window.yandexMusicMod.setStorageValue(key, value);
  };

  const handleUnlockSeasons = async () => {
    setCheckingSecret(true);
    const result = await resolveSecret(secretInput);
    setCheckingSecret(false);

    if (!result) {
      setSecretError(true);
      return;
    }

    setSecretError(false);
    setSecretInput("");

    if (result.type === "season") {
      setSeasonsUnlocked(true);
      setSeasonsEnabled(true);
      persist(SEASON_KEYS.unlocked, true);
      persist(SEASON_KEYS.enabled, true);
      toast.success("Сезонные частицы открыты");
      return;
    }

    const theme = result.theme as ThemeId;
    const next = Array.from(new Set([...unlockedThemes, theme]));
    setUnlockedThemes(next);
    setActiveTheme(theme);
    persist(THEME_KEYS.unlocked, next);
    persist(THEME_KEYS.active, theme);
    toast.success(`Тема «${THEME_LABELS[theme]}» открыта`);
  };

  const handleToggle = (value: boolean) => {
    if (value && !preview) {
      toast.error("Сначала выберите изображение для фона");
      fileInputRef.current?.click();
      return;
    }

    setEnabled(value);
    persist(BACKGROUND_SETTINGS_KEYS.enabled, value);
  };

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      toast.error("Выберите файл изображения");
      return;
    }

    if (file.size > MAX_FILE_BYTES) {
      toast.error("Файл слишком большой", { description: "Максимальный размер — 25 МБ." });
      return;
    }

    setIsSaving(true);

    try {
      const dataUrl = await prepareImage(file);
      const saved = await saveBackgroundImage({ name: file.name, mimeType: file.type, dataUrl });

      if (!saved) throw new Error("Failed to save background");

      setPreview(dataUrl);
      setFileName(file.name);
      setEnabled(true);
      persist(BACKGROUND_SETTINGS_KEYS.enabled, true);
      await refreshBackground();

      toast.success("Фон установлен");
    } catch (error) {
      console.error("[Backgrounds] Failed to set background:", error);
      toast.error("Не удалось установить фон");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async () => {
    try {
      await deleteBackgroundImage();
      setPreview(null);
      setFileName(null);
      setEnabled(false);
      persist(BACKGROUND_SETTINGS_KEYS.enabled, false);
      await refreshBackground();

      toast.success("Фон удалён");
    } catch (error) {
      console.error("[Backgrounds] Failed to delete background:", error);
      toast.error("Не удалось удалить фон");
    }
  };

  return (
    <ExpandableCard title="Фоны интерфейса" icon={<ImageIcon className="h-4 w-4" />}>
      <div className="flex flex-col gap-5 pt-2 px-3">
        <Alert variant="default" className="cursor-default">
          <Info />
          <div className="text-sm text-muted-foreground">
            Своё изображение на фоне приложения. Файл хранится локально на этом компьютере и никуда не отправляется.
          </div>
        </Alert>

        <div className="flex flex-col gap-4 rounded-lg border border-border/60 p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Sparkles className="h-4 w-4" />
            Живые эффекты
          </div>

          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="aurora-toggle" className="cursor-pointer">
                  Свечение плеера
                </Label>
                <span className="text-muted-foreground text-xs">
                  Медленный градиент внутри плеера, оттенок сдвигается по ходу трека.
                </span>
              </div>
              <Switch
                id="aurora-toggle"
                checked={aurora}
                onCheckedChange={(value) => {
                  setAurora(value);
                  persist(LIVE_VISUALS_KEYS.aurora, value);
                  void refreshBackground();
                }}
              />
            </div>

            <If condition={aurora}>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label>Насыщенность</Label>
                  <span className="text-muted-foreground text-xs">{auroraIntensity}%</span>
                </div>
                <Slider
                  min={LIVE_VISUALS_LIMITS.auroraIntensity.min}
                  max={LIVE_VISUALS_LIMITS.auroraIntensity.max}
                  step={1}
                  value={[auroraIntensity]}
                  onValueChange={(values) => setAuroraIntensity(values[0] ?? 0)}
                  onValueCommit={(values) => persist(LIVE_VISUALS_KEYS.auroraIntensity, values[0] ?? 0)}
                />
              </div>
            </If>
          </div>

          <Separator />

          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-0.5">
                <Label htmlFor="wallpaper-toggle" className="cursor-pointer">
                  Текст песни на фоне
                </Label>
                <span className="text-muted-foreground text-xs">
                  Текущая строка огромными буквами за интерфейсом, подсветка идёт вместе с треком.
                </span>
              </div>
              <Switch
                id="wallpaper-toggle"
                checked={wallpaper}
                onCheckedChange={(value) => {
                  setWallpaper(value);
                  persist(LIVE_VISUALS_KEYS.wallpaper, value);
                }}
              />
            </div>

            <If condition={wallpaper}>
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <Label>Прозрачность</Label>
                  <span className="text-muted-foreground text-xs">{wallpaperOpacity}%</span>
                </div>
                <Slider
                  min={LIVE_VISUALS_LIMITS.wallpaperOpacity.min}
                  max={LIVE_VISUALS_LIMITS.wallpaperOpacity.max}
                  step={1}
                  value={[wallpaperOpacity]}
                  onValueChange={(values) => setWallpaperOpacity(values[0] ?? 0)}
                  onValueCommit={(values) => persist(LIVE_VISUALS_KEYS.wallpaperOpacity, values[0] ?? 0)}
                />
              </div>
            </If>
          </div>

          <Separator />

          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <Label htmlFor="living-cover-toggle" className="cursor-pointer">
                Фон из обложки трека
              </Label>
              <span className="text-muted-foreground text-xs">
                На каждом треке фон сменяется размытой обложкой. Своё изображение остаётся запасным.
              </span>
            </div>
            <Switch
              id="living-cover-toggle"
              checked={livingCover}
              onCheckedChange={(value) => {
                setLivingCover(value);
                persist(LIVE_VISUALS_KEYS.livingCover, value);
                void refreshBackground();
              }}
            />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <Switch id="backgrounds-toggle" checked={enabled} onCheckedChange={handleToggle} />
          <Label htmlFor="backgrounds-toggle" className="cursor-pointer">
            Свой фон интерфейса
          </Label>
        </div>

        {preview && (
          <div className="flex flex-col gap-2">
            <div
              className="h-36 w-full rounded-md border bg-cover bg-center"
              style={{ backgroundImage: `url("${preview}")` }}
            />
            {fileName && <span className="text-muted-foreground truncate text-xs">{fileName}</span>}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => void handleFileChange(event)}
          />

          <Button variant="default" size="sm" onClick={() => fileInputRef.current?.click()} disabled={isSaving}>
            <Upload className="h-4 w-4" />
            {preview ? "Заменить изображение" : "Выбрать изображение"}
          </Button>

          {preview && (
            <Button variant="outline" size="sm" onClick={() => void handleDelete()} disabled={isSaving}>
              <Trash2 className="h-4 w-4" />
              Удалить фон
            </Button>
          )}
        </div>

        <If condition={enabled}>
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label>Размытие</Label>
              <span className="text-muted-foreground text-xs">{blur} px</span>
            </div>
            <Slider
              min={BACKGROUND_LIMITS.blur.min}
              max={BACKGROUND_LIMITS.blur.max}
              step={1}
              value={[blur]}
              onValueChange={(values) => setBlur(values[0] ?? 0)}
              onValueCommit={(values) => persist(BACKGROUND_SETTINGS_KEYS.blur, values[0] ?? 0)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label>Затемнение</Label>
              <span className="text-muted-foreground text-xs">{dim}%</span>
            </div>
            <Slider
              min={BACKGROUND_LIMITS.dim.min}
              max={BACKGROUND_LIMITS.dim.max}
              step={1}
              value={[dim]}
              onValueChange={(values) => setDim(values[0] ?? 0)}
              onValueCommit={(values) => persist(BACKGROUND_SETTINGS_KEYS.dim, values[0] ?? 0)}
            />
          </div>

          <div className="flex flex-col gap-2">
            <Label>Как вписать изображение</Label>
            <Select
              value={fit}
              onValueChange={(value) => {
                setFit(value as BackgroundFit);
                persist(BACKGROUND_SETTINGS_KEYS.fit, value);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {FIT_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </If>

        <div className="flex flex-col gap-3 rounded-lg border border-dashed border-border/70 p-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <KeyRound className="h-4 w-4" />
            Секретный раздел
          </div>

          <p className="text-muted-foreground text-xs">
            Введите код. Коды открывают сезонные частицы и темы оформления.
          </p>
          <div className="flex gap-2">
            <Input
              value={secretInput}
              onChange={(event) => {
                setSecretInput(event.target.value);
                setSecretError(false);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") void handleUnlockSeasons();
              }}
              placeholder="Секретный код"
              className="flex-1"
            />
            <Button size="sm" onClick={() => void handleUnlockSeasons()} disabled={checkingSecret}>
              Открыть
            </Button>
          </div>
          {secretError && <span className="text-destructive text-xs">Неверный код</span>}

          {seasonsUnlocked && (
            <>
              <div className="flex items-center gap-3">
                <Switch
                  id="seasons-toggle"
                  checked={seasonsEnabled}
                  onCheckedChange={(value) => {
                    setSeasonsEnabled(value);
                    persist(SEASON_KEYS.enabled, value);
                  }}
                />
                <Label htmlFor="seasons-toggle" className="cursor-pointer">
                  Сезонные частицы
                </Label>
              </div>

              <div className="flex flex-col gap-2">
                <Label>Сезон</Label>
                <Select
                  value={seasonMode}
                  onValueChange={(value) => {
                    setSeasonMode(value as SeasonMode);
                    persist(SEASON_KEYS.mode, value);
                  }}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(SEASON_LABELS) as SeasonMode[]).map((key) => (
                      <SelectItem key={key} value={key}>
                        {SEASON_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </>
          )}

          {unlockedThemes.length > 0 && (
            <div className="flex flex-col gap-2">
              <Label>Тема оформления</Label>
              <Select
                value={activeTheme}
                onValueChange={(value) => {
                  setActiveTheme(value);
                  persist(THEME_KEYS.active, value === "default" ? "" : value);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="default">По умолчанию</SelectItem>
                  {unlockedThemes.map((theme) => (
                    <SelectItem key={theme} value={theme}>
                      {THEME_LABELS[theme as ThemeId] ?? theme}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
        </div>
      </div>
    </ExpandableCard>
  );
}
