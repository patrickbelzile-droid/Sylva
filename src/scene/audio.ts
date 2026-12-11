/** Procedural Web Audio glasshouse ambience (rainfall, air hush, distant thunder, water ripple drop). */
export class TerrariumAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private nightGain: GainNode | null = null;
  private enabled = false;

  private ensureContext(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const master = ctx.createGain();
    master.gain.value = 0;
    master.connect(ctx.destination);

    // 2.5-second looping pink-tinted procedural noise buffer
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * 2.5);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.96900 * b2 + white * 0.1538520;
      b3 = 0.86650 * b3 + white * 0.3104856;
      b4 = 0.55000 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.0168980;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + white * 0.5362) * 0.06;
    }

    // Rainfall glass patter bus (cutoff opens naturally when dome lid lifts)
    const rainSrc = ctx.createBufferSource();
    rainSrc.buffer = buffer;
    rainSrc.loop = true;
    const rainFilter = ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1050;
    rainFilter.Q.value = 0.55;
    const rainGain = ctx.createGain();
    rainGain.gain.value = 0;
    rainSrc.connect(rainFilter).connect(rainGain).connect(master);
    rainSrc.start();

    // Soft glasshouse airflow / mist hush bus
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = buffer;
    windSrc.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 340;
    windFilter.Q.value = 1.2;
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    windSrc.connect(windFilter).connect(windGain).connect(master);
    windSrc.start();

    // Gentle warm harmonic night drone bed
    const oscA = ctx.createOscillator();
    const oscB = ctx.createOscillator();
    oscA.type = 'sine';
    oscB.type = 'sine';
    oscA.frequency.value = 220;
    oscB.frequency.value = 329.63;
    const nightFilter = ctx.createBiquadFilter();
    nightFilter.type = 'lowpass';
    nightFilter.frequency.value = 480;
    const nightGain = ctx.createGain();
    nightGain.gain.value = 0;
    oscA.connect(nightFilter);
    oscB.connect(nightFilter);
    nightFilter.connect(nightGain).connect(master);
    oscA.start();
    oscB.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.rainGain = rainGain;
    this.rainFilter = rainFilter;
    this.windGain = windGain;
    this.windFilter = windFilter;
    this.nightGain = nightGain;
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    if (enabled) {
      this.ensureContext();
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(enabled ? 0.52 : 0, this.ctx.currentTime, 0.25);
    }
  }

  update(rainStrength: number, mistStrength: number, windStrength: number, nightFactor: number, lidOpen: number): void {
    if (!this.ctx || !this.enabled || !this.rainGain || !this.rainFilter || !this.windGain || !this.windFilter || !this.nightGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const openBright = 1 + lidOpen * 0.72;
    this.rainGain.gain.setTargetAtTime(rainStrength * 0.46, now, 0.22);
    this.rainFilter.frequency.setTargetAtTime((860 + rainStrength * 480) * openBright, now, 0.25);
    this.windGain.gain.setTargetAtTime(0.05 + mistStrength * 0.14 + windStrength * 0.14, now, 0.28);
    this.windFilter.frequency.setTargetAtTime((240 + windStrength * 260) * openBright, now, 0.28);
    this.nightGain.gain.setTargetAtTime(nightFactor * 0.018 * (1 - rainStrength * 0.6), now, 0.45);
  }

  playThunder(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime + 0.35;
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(72 + Math.random() * 18, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 1.9);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 115;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.28, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 2.25);

    osc.connect(filter).connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 2.35);
  }

  playWaterDrop(): void {
    if (!this.ctx || !this.enabled || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    const base = 540 + Math.random() * 210;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.48, now + 0.09);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.24);

    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.26);
  }

  dispose(): void {
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}
