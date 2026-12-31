// Zero-dependency procedural Web Audio SFX engine for tactile siege feedback

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.lastPlayed = {};
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  canPlay(key, minGapMs = 45) {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
    const now = performance.now();
    if (this.lastPlayed[key] && now - this.lastPlayed[key] < minGapMs) return false;
    this.lastPlayed[key] = now;
    return true;
  }

  playTone(freqStart, freqEnd, duration, type = 'triangle', gainVal = 0.08, delay = 0) {
    if (!this.ctx) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playNoise(duration, filterFreq = 1200, gainVal = 0.09, delay = 0) {
    if (!this.ctx) return;
    const sampleRate = this.ctx.sampleRate;
    const bufferSize = Math.floor(sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime + delay;
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start(now);
    noise.stop(now + duration + 0.02);
  }

  arrow() {
    if (!this.canPlay('arrow', 70)) return;
    this.playTone(740, 260, 0.075, 'triangle', 0.038);
  }

  logRoll() {
    if (!this.canPlay('log', 160)) return;
    this.playTone(130, 58, 0.22, 'sine', 0.11);
    this.playNoise(0.14, 320, 0.06);
  }

  oilSmash() {
    if (!this.canPlay('oil', 140)) return;
    this.playNoise(0.16, 1800, 0.08);
    this.playTone(260, 95, 0.16, 'sawtooth', 0.05);
  }

  catapultBoom() {
    if (!this.canPlay('catapult', 120)) return;
    this.playTone(125, 36, 0.32, 'sine', 0.16);
    this.playNoise(0.24, 240, 0.12);
  }

  chainExplosion() {
    if (!this.canPlay('chain', 100)) return;
    this.playTone(190, 42, 0.38, 'sawtooth', 0.14);
    this.playNoise(0.32, 620, 0.14);
  }

  sallyCharge() {
    if (!this.canPlay('sally', 200)) return;
    // War drum triple beat + rising brass horn
    this.playTone(110, 48, 0.22, 'sine', 0.18, 0);
    this.playTone(115, 50, 0.22, 'sine', 0.16, 0.11);
    this.playTone(220, 330, 0.36, 'sawtooth', 0.08, 0.06);
    this.playTone(330, 440, 0.38, 'triangle', 0.09, 0.18);
  }

  slash() {
    if (!this.canPlay('slash', 65)) return;
    this.playNoise(0.08, 2600, 0.055);
    this.playTone(520, 180, 0.08, 'sawtooth', 0.035);
  }

  pickupChest() {
    if (!this.canPlay('chest', 70)) return;
    this.playTone(587, 587, 0.11, 'triangle', 0.09, 0);
    this.playTone(880, 880, 0.15, 'triangle', 0.1, 0.07);
    this.playTone(1174, 1318, 0.2, 'sine', 0.09, 0.14);
  }

  retreatGong() {
    if (!this.canPlay('gong', 200)) return;
    this.playTone(310, 295, 0.45, 'triangle', 0.12, 0);
    this.playTone(625, 610, 0.35, 'sine', 0.06, 0);
    this.playTone(310, 290, 0.42, 'triangle', 0.09, 0.18);
  }

  triumph() {
    if (!this.canPlay('triumph', 150)) return;
    this.playTone(440, 440, 0.13, 'triangle', 0.1, 0);
    this.playTone(554, 554, 0.13, 'triangle', 0.1, 0.09);
    this.playTone(659, 659, 0.16, 'triangle', 0.11, 0.18);
    this.playTone(880, 880, 0.32, 'triangle', 0.12, 0.28);
  }

  levelUp() {
    if (!this.canPlay('lvl', 150)) return;
    this.playTone(523, 523, 0.1, 'sine', 0.08, 0);
    this.playTone(659, 659, 0.1, 'sine', 0.08, 0.07);
    this.playTone(784, 1046, 0.22, 'triangle', 0.1, 0.14);
  }

  wallHit() {
    if (!this.canPlay('wall', 180)) return;
    this.playTone(95, 42, 0.14, 'square', 0.06);
  }
}

export const sfx = new SoundEngine();
