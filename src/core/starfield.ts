import { ARENA_CONFIG } from './config';
import { clampDeltaTime } from './time';

export interface Star {
  x: number;
  y: number;
  z: number;
  speed: number;
  brightness: number;
}

export type RngFn = () => number;

function randomRange(min: number, max: number, rng: RngFn): number {
  return min + (max - min) * rng();
}

function randomizeStarAttributes(star: Star, rng: RngFn): void {
  star.x = randomRange(
    -ARENA_CONFIG.starFieldHalfWidth,
    ARENA_CONFIG.starFieldHalfWidth,
    rng,
  );
  star.y = randomRange(-4, ARENA_CONFIG.starFieldHalfHeight, rng);
  star.speed = randomRange(
    ARENA_CONFIG.starSpeedMin,
    ARENA_CONFIG.starSpeedMax,
    rng,
  );
  star.brightness = randomRange(0.45, 1.0, rng);
}

export function createStarfield(
  count: number = ARENA_CONFIG.starCount,
  rng: RngFn = Math.random,
): Star[] {
  const safeCount = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
  const stars: Star[] = [];

  for (let i = 0; i < safeCount; i++) {
    const star: Star = {
      x: 0,
      y: 0,
      z: randomRange(ARENA_CONFIG.starMinZ, ARENA_CONFIG.starMaxZ, rng),
      speed: ARENA_CONFIG.starSpeedMin,
      brightness: 1,
    };
    randomizeStarAttributes(star, rng);
    stars.push(star);
  }

  return stars;
}

export function updateStarfield(
  stars: Star[],
  rawDeltaSeconds: number,
  rng: RngFn = Math.random,
): void {
  const dt = clampDeltaTime(rawDeltaSeconds);
  if (dt === 0) {
    return;
  }

  const depthSpan = ARENA_CONFIG.starMaxZ - ARENA_CONFIG.starMinZ;

  for (let i = 0; i < stars.length; i++) {
    const star = stars[i];
    star.z += star.speed * dt;

    if (star.z > ARENA_CONFIG.starMaxZ) {
      const overshoot = star.z - ARENA_CONFIG.starMaxZ;
      star.z = ARENA_CONFIG.starMinZ + (overshoot % depthSpan);
      randomizeStarAttributes(star, rng);
    }
  }
}
