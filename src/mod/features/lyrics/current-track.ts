import { getTracksInfo } from "~/mod/features/utils/api";
import { getTrackMeta } from "~/mod/features/utils/player";
import { searchProperty } from "~/mod/features/utils/react-fiber-search.js";

export interface CurrentTrack {
  id: string;
  title: string;
  artists: string;
}

// На главной (My Vibe) клиент рисует отдельный плеер без entityMeta,
// поэтому id текущего трека приходится доставать из его React-props.
const VIBE_PLAYER_SELECTOR = 'section[data-test-id="VIBE_PLAYERBAR"]';

function readArtists(value: unknown): string {
  if (!Array.isArray(value)) return "";

  return value
    .map((artist) => (artist && typeof artist === "object" ? (artist as { name?: unknown }).name : null))
    .filter((name): name is string => typeof name === "string" && name.length > 0)
    .join(", ");
}

function readPlayerTrack(): CurrentTrack | null {
  const meta = getTrackMeta();
  if (meta.isErr()) return null;

  const track = meta.value as Record<string, unknown>;
  const id = track.id;
  if (typeof id !== "string" && typeof id !== "number") return null;

  return {
    id: String(id),
    title: typeof track.title === "string" ? track.title : "",
    artists: readArtists(track.artists),
  };
}

function readVibeTrackId(): string | null {
  const player = document.querySelector(VIBE_PLAYER_SELECTOR);
  if (!player) return null;

  try {
    const props = searchProperty(player, "trackId") as { trackId?: unknown } | null;
    const trackId = props?.trackId;
    if (typeof trackId === "string" || typeof trackId === "number") return String(trackId);
  } catch {
    // searchProperty бросает исключение, если у элемента нет React-fiber
  }

  return null;
}

export async function readCurrentTrack(): Promise<CurrentTrack | null> {
  const playerTrack = readPlayerTrack();
  if (playerTrack) return playerTrack;

  const trackId = readVibeTrackId();
  if (!trackId) return null;

  const result = await getTracksInfo([trackId]);
  if (result.isErr()) return { id: trackId, title: "", artists: "" };

  const track = result.value[0] as Record<string, unknown> | undefined;
  if (!track) return { id: trackId, title: "", artists: "" };

  return {
    id: trackId,
    title: typeof track.title === "string" ? track.title : "",
    artists: readArtists(track.artists),
  };
}
