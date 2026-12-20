import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PLAYER_NAME,
  MAX_PLAYER_NAME_LENGTH,
  parseScoreboardJson,
  recordScoreEntry,
  sanitizePlayerName,
} from '../src/core/scoreboard';

describe('scoreboard', () => {
  it('sanitizes player names, strips control characters, caps length, and falls back to Piloto', () => {
    expect(sanitizePlayerName('   ')).toBe(DEFAULT_PLAYER_NAME);
    expect(sanitizePlayerName('  Ana\u0000\u0007   Silva  ')).toBe('Ana Silva');
    expect(sanitizePlayerName('A'.repeat(40))).toHaveLength(MAX_PLAYER_NAME_LENGTH);
  });

  it('prepends newest entry and enforces the 5-entry cap', () => {
    let entries = recordScoreEntry([], 'P1', 100, 1);
    entries = recordScoreEntry(entries, 'P2', 200, 2);
    entries = recordScoreEntry(entries, 'P3', 300, 2);
    entries = recordScoreEntry(entries, 'P4', 400, 3);
    entries = recordScoreEntry(entries, 'P5', 500, 3);
    entries = recordScoreEntry(entries, 'P6', 600.9, 4);

    expect(entries).toHaveLength(5);
    expect(entries[0]).toEqual({ player: 'P6', score: 600, wave: 4 });
    expect(entries[4].player).toBe('P2');
  });

  it('parses scoreboard JSON defensively without throwing on malformed input', () => {
    expect(parseScoreboardJson(null)).toEqual([]);
    expect(parseScoreboardJson('{invalid')).toEqual([]);
    expect(parseScoreboardJson('{"not":"an array"}')).toEqual([]);

    const mixed = JSON.stringify([
      { player: 'Rodrigo', score: 420, wave: 2 },
      { player: 123, score: 50, wave: 1 },
      { player: 'Maria', score: -10, wave: 0 },
      null,
    ]);

    expect(parseScoreboardJson(mixed)).toEqual([
      { player: 'Rodrigo', score: 420, wave: 2 },
      { player: 'Maria', score: 0, wave: 1 },
    ]);
  });
});
