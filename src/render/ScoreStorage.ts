import {
  MAX_SCOREBOARD_ENTRIES,
  type ScoreEntry,
  parseScoreboardJson,
  recordScoreEntry,
} from '../core/scoreboard';

const STORAGE_KEY = 'space_invaders_3d_scores_v1';

export class ScoreStorage {
  public loadScores(): ScoreEntry[] {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return parseScoreboardJson(raw, MAX_SCOREBOARD_ENTRIES);
    } catch {
      return [];
    }
  }

  public saveScore(player: string, score: number, wave: number): ScoreEntry[] {
    const current = this.loadScores();
    const updated = recordScoreEntry(current, player, score, wave, MAX_SCOREBOARD_ENTRIES);
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore quota or private-browsing storage errors.
    }
    return updated;
  }
}
