import { describe, expect, it } from 'vitest';
import { config } from '../src/config';
import { vec3 } from '../src/math/vec3';
import { ballState } from '../src/physics/ball';
import { step, type CollisionEvent } from '../src/physics/simulate';
import { PRESETS } from '../src/ui/debugPanel';

/** Events until the first floor contact (max 3 s). */
function eventsOf(name: string): CollisionEvent[] {
  const { p, v, w } = PRESETS[name];
  let b = ballState(vec3(...p), vec3(...v), vec3(...w));
  const events: CollisionEvent[] = [];
  for (let i = 0; i < 3 / config.physics.dt; i++) {
    const r = step(b, config);
    b = r.ball;
    events.push(...r.events);
    if (r.events.some((e) => e.kind === 'floor')) break;
  }
  return events;
}

const kinds = (es: CollisionEvent[]) => es.map((e) => e.kind);
const halfL = config.table.length / 2;

describe('debug presets do what their names say', () => {
  for (const name of ['Flat', 'Topspin', 'Backspin', 'Side (curves left)', 'Side (curves right)']) {
    it(`${name}: clean bounce on the far half, then off the end`, () => {
      const es = eventsOf(name);
      expect(kinds(es)).toEqual(['table', 'floor']);
      expect(es[0].p.z).toBeLessThan(0);
      expect(es[0].p.z).toBeGreaterThan(-halfL);
    });
  }

  it('side presets curve the named way', () => {
    expect(eventsOf('Side (curves left)')[1].p.x).toBeLessThan(-0.3);
    expect(eventsOf('Side (curves right)')[1].p.x).toBeGreaterThan(0.3);
  });

  it('Compare presets: topspin lands shortest, backspin longest', () => {
    const land = (n: string) => eventsOf(n)[0].p.z; // larger z = shorter
    expect(eventsOf('Compare: topspin')[0].kind).toBe('table');
    expect(land('Compare: topspin')).toBeGreaterThan(land('Compare: no spin') + 0.1);
    expect(land('Compare: no spin')).toBeGreaterThan(land('Compare: backspin') + 0.1);
    expect(land('Compare: backspin')).toBeGreaterThan(-halfL);
  });

  it('Net cord: touches the net, then lands on the far side', () => {
    const es = eventsOf('Net cord');
    expect(es[0].kind).toBe('net');
    expect(es.find((e) => e.kind === 'table')!.p.z).toBeLessThan(0);
  });

  it('Into net: hits the net and stays on the near side', () => {
    const es = eventsOf('Into net');
    expect(es[0].kind).toBe('net');
    expect(es.filter((e) => e.kind !== 'net').every((e) => e.p.z > 0)).toBe(true);
  });
});
