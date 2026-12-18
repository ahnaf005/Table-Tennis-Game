import { describe, expect, it } from 'vitest';
import { spinInfo } from '../src/game/spin';
import { vec3 } from '../src/math/vec3';
import { ballState } from '../src/physics/ball';

const ball = (v: ReturnType<typeof vec3>, w: ReturnType<typeof vec3>) => ballState(vec3(), v, w);

describe('spinInfo', () => {
  it('topspin/backspin sign is relative to the flight direction', () => {
    // Travelling away (-z): topspin is ω.x < 0. Travelling toward the player (+z): ω.x > 0.
    expect(spinInfo(ball(vec3(0, 0, -5), vec3(-100, 0, 0))).label).toBe('topspin');
    expect(spinInfo(ball(vec3(0, 0, 5), vec3(100, 0, 0))).label).toBe('topspin');
    expect(spinInfo(ball(vec3(0, 0, 5), vec3(-100, 0, 0))).label).toBe('backspin');
    expect(spinInfo(ball(vec3(0, 0, -5), vec3(-100, 0, 0))).top).toBeCloseTo(100);
  });

  it('side direction is the world-x direction the ball curves', () => {
    // ω.y > 0 moving -z: ω × v points -x.
    expect(spinInfo(ball(vec3(0, 0, -5), vec3(0, 100, 0))).label).toBe('side ←');
    expect(spinInfo(ball(vec3(0, 0, 5), vec3(0, 100, 0))).label).toBe('side →');
  });

  it('small spin reads as no spin; mixed spin lists both', () => {
    expect(spinInfo(ball(vec3(0, 0, -5), vec3(5, 5, 0))).label).toBe('no spin');
    expect(spinInfo(ball(vec3(0, 0, -5), vec3(-80, 60, 0))).label).toBe('topspin + side ←');
  });
});
