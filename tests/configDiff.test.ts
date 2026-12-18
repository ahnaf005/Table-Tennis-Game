import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { configDiff } from '../src/ui/configDiff';

describe('configDiff', () => {
  it('returns undefined when nothing changed', () => {
    expect(configDiff(config, structuredClone(config))).toBeUndefined();
  });

  it('keeps only changed leaves, nested by section', () => {
    const c = structuredClone(config);
    c.paddle.grip = 1.6;
    c.machine.spinType = 'back';
    c.machine.enabled = false;
    expect(configDiff(config, c)).toEqual({
      paddle: { grip: 1.6 },
      machine: { spinType: 'back', enabled: false },
    });
  });

  it('ignores slider float noise and rounds the output', () => {
    const c = structuredClone(config);
    c.paddle.e = config.paddle.e + 1e-12;
    c.paddle.mu = 0.1 + 0.2; // 0.30000000000000004
    expect(configDiff(config, c)).toEqual({ paddle: { mu: 0.3 } });
  });
});
