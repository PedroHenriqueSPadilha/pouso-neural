import type { Rng } from './rng.ts';

// Unidades: metros e segundos. y = 0 é o chão; y cresce para cima.
export const WORLD_W = 200;
export const GRAVITY = 9.81;
export const MAX_THRUST = 21; // aceleração do motor principal, m/s²
export const MAX_TURN = 3.2; // aceleração angular dos propulsores laterais, rad/s²
export const ANGULAR_DAMPING = 0.6;
export const FUEL_BURN = 0.075; // fração do tanque por segundo com o motor no máximo
export const PAD_W = 26;
export const ROCKET_H = 12;
export const MAX_TIME = 22;
export const DT = 1 / 60;

// Limites de um pouso seguro.
export const SAFE_VY = 4;
export const SAFE_VX = 2.5;
export const SAFE_ANGLE = 0.3;

export interface Scenario {
  padX: number;
  startX: number;
  startY: number;
  startVx: number;
  startVy: number;
  startAngle: number;
}

// Cada geração recebe um cenário novo: plataforma e largada mudam de lugar.
// Assim a rede precisa aprender a pousar, e não decorar um caminho.
export function makeScenario(rng: Rng): Scenario {
  return {
    padX: rng.range(40, 160),
    startX: rng.range(25, 175),
    startY: rng.range(100, 125),
    startVx: rng.range(-10, 10),
    startVy: rng.range(-8, 0),
    startAngle: rng.range(-0.35, 0.35),
  };
}
