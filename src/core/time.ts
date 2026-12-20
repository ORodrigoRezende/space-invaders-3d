import { ARENA_CONFIG } from './config';

export function clampDeltaTime(
  rawDeltaSeconds: number,
  maxDelta: number = ARENA_CONFIG.maxDeltaTime,
): number {
  if (!Number.isFinite(rawDeltaSeconds) || rawDeltaSeconds <= 0) {
    return 0;
  }
  if (!Number.isFinite(maxDelta) || maxDelta <= 0) {
    return 0;
  }
  return Math.min(rawDeltaSeconds, maxDelta);
}
