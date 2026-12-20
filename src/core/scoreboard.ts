export interface ScoreEntry {
  player: string;
  score: number;
  wave: number;
}

export const DEFAULT_PLAYER_NAME = 'Piloto';
export const MAX_PLAYER_NAME_LENGTH = 18;
export const MAX_SCOREBOARD_ENTRIES = 5;

export function sanitizePlayerName(raw: string): string {
  // Strip ASCII control characters and collapse surrounding/repeated whitespace.
  let withoutControls = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code >= 32 && code !== 127) {
      withoutControls += raw[i];
    }
  }

  const cleaned = withoutControls
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_PLAYER_NAME_LENGTH);

  return cleaned.length > 0 ? cleaned : DEFAULT_PLAYER_NAME;
}

function normalizeNonNegativeInt(value: unknown, fallback = 0): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return fallback;
  }
  return Math.floor(value);
}

export function recordScoreEntry(
  entries: readonly ScoreEntry[],
  player: string,
  score: number,
  wave: number,
  maxEntries: number = MAX_SCOREBOARD_ENTRIES,
): ScoreEntry[] {
  const safeMax = Number.isFinite(maxEntries) ? Math.max(0, Math.floor(maxEntries)) : 0;
  if (safeMax === 0) {
    return [];
  }

  const nextEntry: ScoreEntry = {
    player: sanitizePlayerName(player),
    score: normalizeNonNegativeInt(score, 0),
    wave: Math.max(1, normalizeNonNegativeInt(wave, 1)),
  };

  return [nextEntry, ...entries].slice(0, safeMax);
}

export function parseScoreboardJson(
  raw: string | null,
  maxEntries: number = MAX_SCOREBOARD_ENTRIES,
): ScoreEntry[] {
  if (!raw) {
    return [];
  }

  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }

    const valid: ScoreEntry[] = [];
    for (let i = 0; i < parsed.length && valid.length < maxEntries; i++) {
      const item: unknown = parsed[i];
      if (!item || typeof item !== 'object') {
        continue;
      }
      const record = item as Record<string, unknown>;
      if (typeof record.player !== 'string' || typeof record.score !== 'number') {
        continue;
      }
      valid.push({
        player: sanitizePlayerName(record.player),
        score: normalizeNonNegativeInt(record.score, 0),
        wave: Math.max(1, normalizeNonNegativeInt(record.wave, 1)),
      });
    }

    return valid;
  } catch {
    return [];
  }
}
