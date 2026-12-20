import { describe, expect, it } from 'vitest';
import {
  CAMERA_FEEL_CONFIG,
  addTrauma,
  computeBreachProximityAlert,
  computeCameraOffsets,
  computeCameraOffsetsInto,
  computeWeaponChargeRatio,
  createCameraFeelOffsets,
  createCameraFeelState,
  resetCameraFeelState,
  stepCameraFeel,
} from '../src/core/cameraFeel';
import { ARENA_CONFIG } from '../src/core/config';

describe('cameraFeel', () => {
  it('initializes and resets camera feel state cleanly', () => {
    const state = createCameraFeelState();
    expect(state.trauma).toBe(0);
    expect(state.bankAngleRad).toBe(0);
    expect(state.time).toBe(0);
    expect(state.recoilAmount).toBe(0);

    addTrauma(state, 0.7);
    stepCameraFeel(state, 0.016, 1);
    expect(state.trauma).toBeGreaterThan(0);
    expect(state.bankAngleRad).not.toBe(0);
    expect(state.time).toBeGreaterThan(0);

    resetCameraFeelState(state);
    expect(state).toEqual({
      trauma: 0,
      bankAngleRad: 0,
      time: 0,
      recoilAmount: 0,
    });
  });

  it('clamps trauma to [0, 1], ignores invalid inputs, and decays linearly to zero', () => {
    const state = createCameraFeelState();

    addTrauma(state, -0.5);
    addTrauma(state, 0);
    addTrauma(state, Number.NaN);
    addTrauma(state, Number.POSITIVE_INFINITY);
    expect(state.trauma).toBe(0);

    addTrauma(state, 0.4);
    expect(state.trauma).toBeCloseTo(0.4);
    addTrauma(state, 0.9);
    expect(state.trauma).toBe(CAMERA_FEEL_CONFIG.maxTrauma);

    // Squared trauma scaling
    const fullOffsets = computeCameraOffsets(state);
    expect(fullOffsets.shakeIntensity).toBeCloseTo(1.0);

    // Step with dt = 0.05s repeatedly until decayed to zero
    for (let i = 0; i < 20; i++) {
      stepCameraFeel(state, 0.05, 0);
    }
    expect(state.trauma).toBe(0);

    const settled = computeCameraOffsets(state);
    expect(settled.shakeIntensity).toBe(0);
    expect(settled.shakeYaw).toBe(0);
    expect(settled.shakePitch).toBe(0);
    expect(settled.shakeRoll).toBe(0);
    expect(settled.shakePosX).toBe(0);
    expect(settled.shakePosY).toBe(0);
    expect(settled.shakePosZ).toBe(0);
  });

  it('produces deterministic bounded shake offsets with zero Math.random usage', () => {
    const a = createCameraFeelState();
    const b = createCameraFeelState();

    addTrauma(a, 0.68);
    addTrauma(b, 0.68);

    stepCameraFeel(a, 0.02, 0);
    stepCameraFeel(b, 0.02, 0);

    const offA = computeCameraOffsets(a);
    const offB = computeCameraOffsets(b);
    expect(offA).toEqual(offB);

    expect(offA.shakeIntensity).toBeCloseTo(a.trauma * a.trauma);
    expect(Math.abs(offA.shakeYaw)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakeYawRad);
    expect(Math.abs(offA.shakePitch)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakePitchRad);
    expect(Math.abs(offA.shakeRoll)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakeRollRad);
    expect(Math.abs(offA.shakePosX)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakePosX);
    expect(Math.abs(offA.shakePosY)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakePosY);
    expect(Math.abs(offA.shakePosZ)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxShakePosZ);

    // Zero-allocation computeCameraOffsetsInto writes directly into caller buffer
    const scratch = createCameraFeelOffsets();
    const returned = computeCameraOffsetsInto(a, scratch);
    expect(returned).toBe(scratch);
    expect(scratch).toEqual(offA);
  });

  it('banks smoothly within +-2.8 deg on lateral movement and levels back to zero when idle', () => {
    const state = createCameraFeelState();

    for (let i = 0; i < 40; i++) {
      stepCameraFeel(state, 0.02, 1);
    }
    const rightBank = state.bankAngleRad;
    expect(rightBank).toBeLessThan(0);
    expect(Math.abs(rightBank)).toBeLessThanOrEqual(CAMERA_FEEL_CONFIG.maxBankAngleRad + 1e-9);
    expect(Math.abs(rightBank)).toBeGreaterThan(CAMERA_FEEL_CONFIG.maxBankAngleRad * 0.9);

    // Releasing movement keys levels back smoothly to 0
    for (let i = 0; i < 80; i++) {
      stepCameraFeel(state, 0.02, 0);
    }
    expect(state.bankAngleRad).toBe(0);

    // Moving left produces opposite roll
    for (let i = 0; i < 40; i++) {
      stepCameraFeel(state, 0.02, -1);
    }
    expect(state.bankAngleRad).toBeGreaterThan(0);
    expect(Math.abs(state.bankAngleRad)).toBeLessThanOrEqual(
      CAMERA_FEEL_CONFIG.maxBankAngleRad + 1e-9,
    );
  });

  it('ignores zero or non-finite dt values in stepCameraFeel', () => {
    const state = createCameraFeelState();
    addTrauma(state, 0.5);

    stepCameraFeel(state, 0, 1);
    stepCameraFeel(state, -0.1, 1);
    stepCameraFeel(state, Number.NaN, 1);
    stepCameraFeel(state, Number.POSITIVE_INFINITY, 1);

    expect(state.trauma).toBeCloseTo(0.5);
    expect(state.bankAngleRad).toBe(0);
    expect(state.time).toBe(0);
  });

  it('computes diegetic weapon charge ratio and breach proximity alert cleanly', () => {
    expect(computeWeaponChargeRatio(0)).toBe(1);
    expect(computeWeaponChargeRatio(-0.1)).toBe(1);
    expect(computeWeaponChargeRatio(ARENA_CONFIG.playerFireCooldownSeconds)).toBe(0);
    expect(computeWeaponChargeRatio(ARENA_CONFIG.playerFireCooldownSeconds * 0.5)).toBeCloseTo(0.5);
    expect(computeWeaponChargeRatio(Number.NaN)).toBe(1);

    expect(computeBreachProximityAlert(12)).toBe(0);
    expect(computeBreachProximityAlert(6)).toBe(0);
    expect(computeBreachProximityAlert(3)).toBeCloseTo(0.5);
    expect(computeBreachProximityAlert(0)).toBe(1);
    expect(computeBreachProximityAlert(-1)).toBe(1);
    expect(computeBreachProximityAlert(Number.NaN)).toBe(0);
  });
});
