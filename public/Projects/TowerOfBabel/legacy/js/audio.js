/**
 * audio.js — Procedural Web Audio soundscape for Tower of Babel
 * Zero external audio assets; throttled to stay clean even at 5x game speed.
 */

export class SoundEngine {
    constructor() {
        this.ctx = null;
        this.muted = false;
        this.lastPlayed = new Map();
    }

    unlock() {
        if (this.ctx) {
            if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
            return;
        }
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        try {
            this.ctx = new AC();
        } catch (_) {}
    }

    toggleMute() {
        this.muted = !this.muted;
        return this.muted;
    }

    _canPlay(key, minGapMs) {
        if (this.muted || !this.ctx || this.ctx.state !== 'running') return false;
        const now = performance.now();
        const prev = this.lastPlayed.get(key) || 0;
        if (now - prev < minGapMs) return false;
        this.lastPlayed.set(key, now);
        return true;
    }

    _noiseBuffer(duration = 0.18) {
        const len = Math.max(1, Math.floor(this.ctx.sampleRate * duration));
        const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
        return buf;
    }

    playBookmarkDart() {
        if (!this._canPlay('dart', 55)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760 + Math.random() * 140, t);
        osc.frequency.exponentialRampToValueAtTime(240, t + 0.06);
        gain.gain.setValueAtTime(0.06, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.07);
    }

    playShelfShove() {
        if (!this._canPlay('shove', 90)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(160, t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.14);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.16);
    }

    playPressSlam() {
        if (!this._canPlay('slam', 130)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(115, t);
        osc.frequency.exponentialRampToValueAtTime(34, t + 0.24);
        gain.gain.setValueAtTime(0.16, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);

        const filter = this.ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(380, t);

        osc.connect(filter).connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.26);
    }

    playSplash() {
        if (!this._canPlay('splash', 110)) return;
        const t = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer(0.14);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.setValueAtTime(900 + Math.random() * 500, t);
        filter.Q.value = 1.8;
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.07, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        src.connect(filter).connect(gain).connect(this.ctx.destination);
        src.start(t);
    }

    playGluePop() {
        if (!this._canPlay('glue', 110)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(220, t);
        osc.frequency.exponentialRampToValueAtTime(480, t + 0.08);
        gain.gain.setValueAtTime(0.08, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.1);
    }

    playBookDefeat() {
        if (!this._canPlay('defeat', 50)) return;
        const t = this.ctx.currentTime;
        const src = this.ctx.createBufferSource();
        src.buffer = this._noiseBuffer(0.07);
        const filter = this.ctx.createBiquadFilter();
        filter.type = 'highpass';
        filter.frequency.setValueAtTime(1400, t);
        const gain = this.ctx.createGain();
        gain.gain.setValueAtTime(0.045, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.07);
        src.connect(filter).connect(gain).connect(this.ctx.destination);
        src.start(t);
    }

    playBuild() {
        if (!this._canPlay('build', 60)) return;
        const t = this.ctx.currentTime;
        [330, 440, 554].forEach((freq, i) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, t + i * 0.04);
            gain.gain.setValueAtTime(0.07, t + i * 0.04);
            gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.04 + 0.12);
            osc.connect(gain).connect(this.ctx.destination);
            osc.start(t + i * 0.04);
            osc.stop(t + i * 0.04 + 0.13);
        });
    }

    playTileSnap() {
        if (!this._canPlay('snap', 120)) return;
        const t = this.ctx.currentTime;
        [220, 330, 440, 660].forEach((freq, i) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t + i * 0.055);
            gain.gain.setValueAtTime(0.08, t + i * 0.055);
            gain.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.25);
            osc.connect(gain).connect(this.ctx.destination);
            osc.start(t + i * 0.055);
            osc.stop(t + i * 0.055 + 0.26);
        });
    }

    playWaveHorn() {
        if (!this._canPlay('horn', 300)) return;
        const t = this.ctx.currentTime;
        [146.8, 220].forEach((freq) => {
            const osc = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(freq, t);
            const filter = this.ctx.createBiquadFilter();
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(520, t);
            gain.gain.setValueAtTime(0.001, t);
            gain.gain.linearRampToValueAtTime(0.065, t + 0.08);
            gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
            osc.connect(filter).connect(gain).connect(this.ctx.destination);
            osc.start(t);
            osc.stop(t + 0.58);
        });
    }

    playHeartHit() {
        if (!this._canPlay('heart', 120)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(190, t);
        osc.frequency.exponentialRampToValueAtTime(68, t + 0.28);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.32);
    }

    playReloadChime() {
        if (!this._canPlay('reload', 85)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(660, t);
        osc.frequency.exponentialRampToValueAtTime(990, t + 0.09);
        gain.gain.setValueAtTime(0.055, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.11);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.12);
    }

    playStarFall() {
        if (!this._canPlay('star', 140)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1320, t);
        osc.frequency.exponentialRampToValueAtTime(420, t + 0.22);
        gain.gain.setValueAtTime(0.035, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.25);
    }

    playRingOut() {
        if (!this._canPlay('ringout', 90)) return;
        const t = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(520, t);
        osc.frequency.exponentialRampToValueAtTime(140, t + 0.24);
        gain.gain.setValueAtTime(0.09, t);
        gain.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
        osc.connect(gain).connect(this.ctx.destination);
        osc.start(t);
        osc.stop(t + 0.27);
    }
}
