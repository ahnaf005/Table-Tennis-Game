// Synthesized hit sounds (Web Audio, no files): a short decaying tone plus a noise
// click per contact, pitched and scaled by the contact's speed.
import type { Config } from '../config';
import type { WorldEvent } from '../game/world';
import { clamp } from '../math/vec3';

export interface Voice {
  /** Tone pitch (Hz), overall gain (0..1), tone decay (s), share of noise (0..1). */
  freq: number;
  gain: number;
  decay: number;
  noise: number;
}

/** The sound of one contact; null if silent (too soft, or not a contact). A low `quality` dulls the pitch. */
export function voiceFor(kind: WorldEvent['kind'], speed: number, S: Config['sound'], quality = 1): Voice | null {
  if (kind === 'toss' || kind === 'machine' || speed < S.minSpeed) return null;
  const v = S.voices[kind];
  const k = clamp(speed / v.fullSpeed, 0, 1);
  const bright = 1 - S.dull * (1 - quality);
  return { freq: v.freq * (1 + v.pitchUp * k) * bright, gain: v.gain * (0.25 + 0.75 * k), decay: v.decay, noise: v.noise };
}

export interface Sound {
  /** Create or resume the audio (must come from a user gesture). */
  unlock(): void;
  play(e: WorldEvent): void;
}

export function createSound(S: Config['sound']): Sound {
  let ctx: AudioContext | null = null;
  let noise: AudioBuffer | null = null;
  const lastAt = new Map<string, number>();

  function start(ctx: AudioContext, v: Voice, pan: number) {
    const t = ctx.currentTime;
    const out = new StereoPannerNode(ctx, { pan });
    out.connect(ctx.destination);
    const level = v.gain * S.volume;
    const envelope = (peak: number, decay: number) => {
      const g = new GainNode(ctx, { gain: 0 });
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(Math.max(peak, 1e-4), t + 0.001);
      g.gain.exponentialRampToValueAtTime(1e-4, t + decay);
      g.connect(out);
      return g;
    };
    const osc = new OscillatorNode(ctx, { type: 'triangle', frequency: v.freq });
    osc.frequency.exponentialRampToValueAtTime(v.freq * 0.75, t + v.decay);
    osc.connect(envelope(level * (1 - v.noise), v.decay));
    osc.start(t);
    osc.stop(t + v.decay);
    const click = new AudioBufferSourceNode(ctx, { buffer: noise });
    const band = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: v.freq * 2, Q: 0.7 });
    click.connect(band).connect(envelope(level * v.noise, v.decay * 0.6));
    click.start(t);
    click.stop(t + v.decay);
    click.onended = () => out.disconnect();
  }

  return {
    unlock() {
      try {
        if (!ctx) {
          ctx = new AudioContext({ latencyHint: 'interactive' });
          noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.3), ctx.sampleRate);
          const d = noise.getChannelData(0);
          for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
        }
        void ctx.resume().catch(() => {});
      } catch {
        ctx = null; // no audio device: play silently
      }
    },
    play(e) {
      if (!ctx || ctx.state !== 'running' || S.volume <= 0) return;
      const v = voiceFor(e.kind, e.speed, S, e.kind === 'paddle' ? e.quality.score : 1);
      if (!v || ctx.currentTime - (lastAt.get(e.kind) ?? -1) < S.minGap) return;
      lastAt.set(e.kind, ctx.currentTime);
      start(ctx, v, clamp(e.p.x * S.panPerMeter, -1, 1));
    },
  };
}
