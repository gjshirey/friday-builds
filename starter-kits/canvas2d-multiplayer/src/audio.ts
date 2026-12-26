import type { GameSettings } from './settings';

/**
 * Zero-asset procedural Web Audio SFX helper.
 * Add your own synth cues here without downloading external sound files.
 */
export class SoundEffects {
  private ctx: AudioContext | null = null;

  constructor(private readonly getSettings: () => GameSettings) {}

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) this.ctx = new Ctor();
    }
    if (this.ctx?.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private tone(freq: number, duration: number, type: OscillatorType, gainScale = 0.25, slideTo?: number): void {
    const { masterVolume, sfxVolume } = this.getSettings();
    const volume = masterVolume * sfxVolume * gainScale;
    if (volume <= 0.001) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  playClick(): void {
    this.tone(520, 0.06, 'triangle', 0.18, 680);
  }

  playDash(): void {
    this.tone(240, 0.12, 'sawtooth', 0.16, 620);
  }

  playPickup(): void {
    this.tone(587, 0.09, 'sine', 0.24, 880);
  }

  playHit(): void {
    this.tone(160, 0.18, 'square', 0.22, 65);
  }

  playWin(): void {
    this.tone(523, 0.14, 'triangle', 0.22, 659);
    window.setTimeout(() => this.tone(659, 0.14, 'triangle', 0.22, 784), 110);
    window.setTimeout(() => this.tone(784, 0.24, 'triangle', 0.24, 1046), 220);
  }
}
