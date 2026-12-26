export type SfxKind = 'roll' | 'vote' | 'deploy' | 'install' | 'lobby' | 'reveal';

let enabled = true;
let audioCtx: AudioContext | null = null;

export function setSoundEnabled(value: boolean): void {
  enabled = value;
}

function getContext(): AudioContext | null {
  if (!enabled || typeof window === 'undefined') return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    try {
      audioCtx = new Ctor();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    void audioCtx.resume().catch(() => undefined);
  }
  return audioCtx;
}

function tone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'triangle',
  endFreq?: number,
) {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);
  if (endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.linearRampToValueAtTime(gainPeak, now + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playSfx(kind: SfxKind): void {
  const ctx = getContext();
  if (!ctx) return;
  try {
    switch (kind) {
      case 'roll':
        tone(ctx, 440, 0, 0.055, 0.045, 'triangle', 680);
        tone(ctx, 620, 0.045, 0.06, 0.04, 'triangle', 840);
        break;
      case 'vote':
        tone(ctx, 523.25, 0, 0.11, 0.055, 'sine');
        tone(ctx, 783.99, 0.07, 0.16, 0.055, 'triangle');
        break;
      case 'install':
        tone(ctx, 587.33, 0, 0.12, 0.055, 'sine');
        tone(ctx, 880, 0.09, 0.22, 0.06, 'triangle');
        break;
      case 'deploy':
        tone(ctx, 523.25, 0, 0.11, 0.055, 'triangle');
        tone(ctx, 659.25, 0.08, 0.12, 0.055, 'triangle');
        tone(ctx, 783.99, 0.16, 0.14, 0.055, 'triangle');
        tone(ctx, 1046.5, 0.24, 0.28, 0.065, 'sine');
        break;
      case 'lobby':
        tone(ctx, 440, 0, 0.14, 0.05, 'sine');
        tone(ctx, 659.25, 0.11, 0.24, 0.055, 'sine');
        break;
      case 'reveal':
        tone(ctx, 523.25, 0, 0.16, 0.06, 'triangle');
        tone(ctx, 659.25, 0.09, 0.16, 0.06, 'triangle');
        tone(ctx, 783.99, 0.18, 0.18, 0.065, 'triangle');
        tone(ctx, 987.77, 0.27, 0.2, 0.06, 'sine');
        tone(ctx, 1046.5, 0.36, 0.45, 0.075, 'sine');
        break;
    }
  } catch {
    // Ignore audio driver failures
  }
}
