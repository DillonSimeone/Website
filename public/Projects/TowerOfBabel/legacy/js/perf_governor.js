/**
 * perf_governor.js — Hardware Detection & Real-Time 60 FPS Governor
 * Adapted from 3DModelRacing/shared/grass/perf_governor.js
 *
 * Dynamically tunes GrassMeadow.instanceCount, post-process pixel scale/DPR,
 * and particle density every 0.25s with a [14.5ms, 17.8ms] deadband to hold >= 60 FPS.
 */

export const PERF_PRESET_SCALES = {
    ultra: 1.0,
    high: 0.78,
    medium: 0.50,
    low: 0.22,
};

export function detectHardwareProfile(renderer = null) {
    let gpuName = 'Standard WebGL';
    if (renderer) {
        try {
            const gl = renderer.getContext();
            const ext = gl && gl.getExtension('WEBGL_debug_renderer_info');
            if (ext) gpuName = gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || gpuName;
        } catch (_) {}
    }

    const mem = (navigator && navigator.deviceMemory) ? navigator.deviceMemory : 8;
    const cores = (navigator && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
    const lower = gpuName.toLowerCase();
    const isSoftware = /swiftshader|llvmpipe|software|microsoft basic/i.test(lower);
    const isDedicated = !isSoftware && /(rtx|gtx|radeon rx|radeon pro|arc a|titan|quadro|vega)/i.test(lower);
    const dpr = window.devicePixelRatio || 1;

    if (isDedicated || (mem >= 8 && cores >= 8 && !isSoftware)) {
        return {
            tier: 'high',
            maxBlades: 180000,
            initialDensityScale: 0.88,
            maxDpr: Math.min(dpr, 2.0),
            gpuName,
        };
    }
    if (!isSoftware && mem >= 4 && cores >= 4) {
        return {
            tier: 'mid',
            maxBlades: 110000,
            initialDensityScale: 0.65,
            maxDpr: Math.min(dpr, 1.5),
            gpuName,
        };
    }
    return {
        tier: 'low',
        maxBlades: 60000,
        initialDensityScale: 0.40,
        maxDpr: 1.0,
        gpuName,
    };
}

export class PerformanceGovernor {
    constructor({ renderer, grassMeadow, postFx, hardwareProfile, onStatus }) {
        this.renderer = renderer;
        this.grassMeadow = grassMeadow;
        this.postFx = postFx;
        this.hardwareProfile = hardwareProfile || detectHardwareProfile(renderer);
        this.onStatus = onStatus || null;

        this.targetFps = 60;
        this.targetFrameMs = 1000 / 60;
        this.mode = 'auto';
        this.densityScale = this.hardwareProfile.initialDensityScale;
        this.renderScale = 1.0;
        this.particleScale = 1.0;

        this.emaFrameMs = this.targetFrameMs;
        this.warmup = 0;
        this.evalTimer = 0;
        this.evalInterval = 0.25;

        this.applyImmediate();
    }

    cycleMode() {
        const order = ['auto', 'ultra', 'high', 'medium', 'low'];
        const next = order[(order.indexOf(this.mode) + 1) % order.length];
        this.setMode(next);
        return next;
    }

    setMode(mode) {
        this.mode = mode;
        if (mode !== 'auto') {
            this.densityScale = PERF_PRESET_SCALES[mode] ?? 0.75;
            this.renderScale = mode === 'low' ? 0.78 : 1.0;
            this.particleScale = mode === 'low' ? 0.5 : 1.0;
        } else {
            this.warmup = 0;
            this.evalTimer = 0;
            this.emaFrameMs = this.targetFrameMs;
        }
        this.applyImmediate();
    }

    applyImmediate() {
        if (this.grassMeadow) {
            this.grassMeadow.setDensityScale(this.densityScale);
        }
        if (this.postFx && typeof this.postFx.setQualityScale === 'function') {
            this.postFx.setQualityScale(this.renderScale);
        }
        if (this.onStatus) this.onStatus(this.getStatus());
    }

    update(realDt) {
        if (realDt <= 0) return;
        const frameMs = Math.min(realDt * 1000, 120);
        this.emaFrameMs = this.emaFrameMs * 0.88 + frameMs * 0.12;

        this.evalTimer += realDt;
        if (this.evalTimer < this.evalInterval) return;
        this.evalTimer = 0;

        if (this.mode !== 'auto') {
            if (this.onStatus) this.onStatus(this.getStatus());
            return;
        }

        this.warmup += this.evalInterval;
        if (this.warmup < 0.75) {
            if (this.onStatus) this.onStatus(this.getStatus());
            return;
        }

        let changed = false;
        // Deadband [14.5ms, 17.8ms] locks 60 FPS smoothly without oscillation
        if (this.emaFrameMs > 17.8) {
            const over = this.emaFrameMs - this.targetFrameMs;
            const stepDown = Math.min(0.14, Math.max(0.035, over * 0.012));
            const nextDensity = Math.max(0.12, this.densityScale - stepDown);
            if (Math.abs(nextDensity - this.densityScale) > 0.005) {
                this.densityScale = nextDensity;
                changed = true;
            }
            if (this.densityScale < 0.35 && this.emaFrameMs > 19.5) {
                const nextRender = Math.max(0.68, this.renderScale - 0.08);
                if (nextRender < this.renderScale - 0.01) {
                    this.renderScale = nextRender;
                    changed = true;
                }
                this.particleScale = 0.55;
            }
        } else if (this.emaFrameMs < 14.5) {
            if (this.renderScale < 0.99) {
                this.renderScale = Math.min(1.0, this.renderScale + 0.08);
                changed = true;
            } else if (this.densityScale < 0.995) {
                const stepUp = this.emaFrameMs < 11.5 ? 0.06 : 0.03;
                this.densityScale = Math.min(1.0, this.densityScale + stepUp);
                changed = true;
            }
            this.particleScale = 1.0;
        }

        if (changed) {
            this.applyImmediate();
        } else if (this.onStatus) {
            this.onStatus(this.getStatus());
        }
    }

    getStatus() {
        return {
            mode: this.mode,
            fps: Math.min(144, Math.round(1000 / Math.max(1, this.emaFrameMs))),
            densityPercent: Math.round(this.densityScale * 100),
            renderScale: this.renderScale,
            particleScale: this.particleScale,
        };
    }
}
