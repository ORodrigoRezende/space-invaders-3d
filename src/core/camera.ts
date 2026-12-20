import { ARENA_CONFIG } from './config';

export interface FirstPersonCameraState {
  position: {
    x: number;
    y: number;
    z: number;
  };
  yaw: number;
  pitch: number;
  fov: number;
}

export function createInitialCameraState(): FirstPersonCameraState {
  return {
    position: {
      x: 0,
      y: ARENA_CONFIG.cameraEyeHeight,
      z: ARENA_CONFIG.playerZ,
    },
    yaw: 0,
    pitch: 0,
    fov: ARENA_CONFIG.cameraFov,
  };
}
