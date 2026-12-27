// Pure Web Audio API game show synthesizer — zero external audio dependencies.

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  _ensureCtx() {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _tone(freq, startOffset, duration, type = 'triangle', gainPeak = 0.14) {
    const ctx = this._ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime + startOffset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  joinPop() {
    this._tone(523.25, 0, 0.11, 'sine', 0.12);
    this._tone(783.99, 0.06, 0.14, 'triangle', 0.12);
  }

  clickLock() {
    this._tone(440, 0, 0.08, 'triangle', 0.13);
    this._tone(659.25, 0.04, 0.1, 'sine', 0.1);
  }

  tick(urgent = false) {
    this._tone(urgent ? 880 : 620, 0, urgent ? 0.09 : 0.06, 'sine', urgent ? 0.14 : 0.07);
  }

  questionOpen() {
    this._tone(392.0, 0, 0.12, 'triangle', 0.14);
    this._tone(523.25, 0.09, 0.14, 'triangle', 0.14);
    this._tone(659.25, 0.18, 0.2, 'triangle', 0.16);
  }

  correct() {
    this._tone(523.25, 0, 0.14, 'triangle', 0.16);
    this._tone(659.25, 0.09, 0.14, 'triangle', 0.16);
    this._tone(783.99, 0.18, 0.18, 'triangle', 0.17);
    this._tone(1046.5, 0.28, 0.34, 'sine', 0.18);
  }

  wrong() {
    this._tone(260, 0, 0.16, 'sawtooth', 0.08);
    this._tone(210, 0.13, 0.26, 'sawtooth', 0.08);
  }

  revealBell() {
    this._tone(587.33, 0, 0.15, 'triangle', 0.15);
    this._tone(880, 0.11, 0.28, 'sine', 0.16);
  }

  podiumFanfare() {
    const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
    const times = [0, 0.11, 0.22, 0.34, 0.5, 0.62];
    const durs = [0.14, 0.14, 0.15, 0.2, 0.14, 0.55];
    notes.forEach((f, i) => this._tone(f, times[i], durs[i], 'triangle', 0.18));
  }
}

export const sound = new SoundEngine();
