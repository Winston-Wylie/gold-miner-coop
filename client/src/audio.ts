class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;

  isMuted(): boolean {
    return this.muted;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainLevel = 0.14,
    delay = 0
  ): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainLevel, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playLaunch(): void {
    this.playTone(440, 220, 0.12, 'triangle', 0.12);
  }

  playHit(isHeavy: boolean): void {
    if (isHeavy) {
      this.playTone(150, 95, 0.14, 'square', 0.11);
    } else {
      this.playTone(540, 680, 0.09, 'triangle', 0.12);
    }
  }

  playCoopAssist(): void {
    this.playTone(523, 659, 0.1, 'triangle', 0.14, 0);
    this.playTone(659, 880, 0.14, 'triangle', 0.14, 0.08);
  }

  playCollect(value: number, isDiamond: boolean): void {
    if (isDiamond) {
      this.playTone(880, 1320, 0.12, 'sine', 0.15, 0);
      this.playTone(1320, 1760, 0.18, 'sine', 0.14, 0.08);
      return;
    }
    if (value >= 300) {
      this.playTone(587, 784, 0.11, 'triangle', 0.15, 0);
      this.playTone(784, 1046, 0.16, 'triangle', 0.15, 0.09);
    } else if (value > 0) {
      this.playTone(520, 720, 0.11, 'triangle', 0.12, 0);
    } else {
      this.playTone(280, 210, 0.12, 'sine', 0.08, 0);
    }
  }

  playExplosion(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const duration = 0.42;
    const bufferSize = Math.floor(this.ctx.sampleRate * duration);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      const decay = Math.pow(1 - i / bufferSize, 1.8);
      data[i] = (Math.random() * 2 - 1) * decay;
    }

    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(700, this.ctx.currentTime);
    filter.frequency.exponentialRampToValueAtTime(90, this.ctx.currentTime + duration);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.28, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start();
  }

  playShopBuy(): void {
    this.playTone(660, 880, 0.09, 'triangle', 0.13, 0);
    this.playTone(880, 1174, 0.14, 'triangle', 0.13, 0.07);
  }

  playLevelClear(): void {
    const notes = [523, 659, 784, 1046];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.14, 'triangle', 0.15, idx * 0.09);
    });
  }

  playGameOver(): void {
    this.playTone(392, 349, 0.18, 'sawtooth', 0.09, 0);
    this.playTone(349, 261, 0.32, 'sawtooth', 0.09, 0.18);
  }

  playTick(): void {
    this.playTone(760, 760, 0.05, 'sine', 0.08);
  }

  playGoblinSteal(): void {
    this.playTone(620, 420, 0.08, 'square', 0.08, 0);
    this.playTone(480, 740, 0.1, 'square', 0.08, 0.08);
  }

  playCasinoWin(jackpot: boolean): void {
    if (jackpot) {
      const notes = [587, 740, 880, 1174, 1480];
      notes.forEach((n, idx) => {
        this.playTone(n, n, 0.14, 'triangle', 0.16, idx * 0.07);
      });
      return;
    }
    this.playTone(587, 784, 0.1, 'triangle', 0.14, 0);
    this.playTone(784, 988, 0.14, 'triangle', 0.14, 0.09);
  }

  playCasinoLose(): void {
    this.playTone(310, 220, 0.16, 'sawtooth', 0.09, 0);
    this.playTone(220, 145, 0.22, 'sawtooth', 0.09, 0.14);
  }

  playVictory(): void {
    const notes = [523, 659, 784, 1046, 1318, 1568];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.18, 'triangle', 0.16, idx * 0.09);
    });
  }

  playDoubleReward(): void {
    this.playTone(659, 880, 0.12, 'triangle', 0.16, 0);
    this.playTone(880, 1174, 0.12, 'triangle', 0.16, 0.09);
    this.playTone(1174, 1568, 0.2, 'triangle', 0.17, 0.18);
  }
}

export const soundEngine = new SoundEngine();
