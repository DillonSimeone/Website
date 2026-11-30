/**
 * waves.js — Escalating Wave Director, Boss Milestones & Early-Send Bonus
 */

export class WaveDirector {
    constructor({ world, swarm, audio, onWaveCleared, onEarlyBonus }) {
        this.world = world;
        this.swarm = swarm;
        this.audio = audio;
        this.onWaveCleared = onWaveCleared || (() => {});
        this.onEarlyBonus = onEarlyBonus || (() => {});

        this.wave = 0;
        this.active = false;
        this.waitingForTile = false;
        this.spawnQueue = [];
        this.spawnTimer = 0;
        this.prepTimer = 0;
        this.maxPrepTime = 14.0;
        this.totalKilled = 0;
    }

    _getWaveCounts(waveNum) {
        const baseCount = Math.round(10 + waveNum * 4.2);
        const hasFlying = waveNum >= 5;
        const hasBoss = waveNum % 5 === 0;
        const bosses = hasBoss ? Math.max(1, Math.floor(waveNum / 5)) : 0;
        return { baseCount, hasFlying, hasBoss, bosses, total: baseCount + bosses };
    }

    _buildWavePlan(waveNum) {
        const list = [];
        const { baseCount, bosses } = this._getWaveCounts(waveNum);
        const hpMult = 1 + (waveNum - 1) * 0.17 + Math.max(0, waveNum - 10) * 0.08;

        for (let i = 0; i < baseCount; i++) {
            const r = Math.random();
            let type = 'crimson';
            if (waveNum >= 2 && r < 0.24) type = 'cobalt';
            else if (waveNum >= 3 && r < 0.44) type = 'emerald';
            else if (waveNum >= 4 && r < 0.60) type = 'amber';
            else if (waveNum >= 5 && r < 0.74) type = 'violet';

            const interval = Math.max(0.14, 0.52 - waveNum * 0.015);
            list.push({ type, delay: interval, hpMult });
        }

        // Boss Obsidian Lexicon every 5 waves!
        for (let b = 0; b < bosses; b++) {
            list.push({ type: 'obsidian', delay: 1.6, hpMult: hpMult * 1.1 });
        }
        return list;
    }

    canSendEarly() {
        if (this.waitingForTile) return false;
        if (!this.active) return true;
        // Allow overlapping next wave early once current wave has finished spawning!
        return this.spawnQueue.length === 0;
    }

    getEarlyBonus() {
        if (this.wave === 0) return 0;
        if (this.active && this.spawnQueue.length === 0) {
            return Math.max(15, Math.round(18 + this.swarm.books.length * 1.8));
        }
        if (!this.active && this.prepTimer > 0) {
            return Math.round(10 + this.prepTimer * 2.5);
        }
        return 0;
    }

    startNextWave(isEarlyClick = false) {
        if (this.waitingForTile) return false;

        const bonus = isEarlyClick ? this.getEarlyBonus() : 0;
        if (bonus > 0) this.onEarlyBonus(bonus);

        this.wave++;
        this.active = true;
        this.prepTimer = 0;
        const plan = this._buildWavePlan(this.wave);
        this.spawnQueue.push(...plan);
        this.spawnTimer = 0.15;
        this.audio.playWaveHorn();
        return true;
    }

    update(dt) {
        if (this.waitingForTile) return;

        if (!this.active) {
            if (this.wave > 0 && this.prepTimer > 0) {
                this.prepTimer -= dt;
                if (this.prepTimer <= 0) {
                    this.startNextWave(false);
                }
            }
            return;
        }

        // Drain spawn queue across all active frontier portals
        if (this.spawnQueue.length > 0) {
            this.spawnTimer -= dt;
            while (this.spawnTimer <= 0 && this.spawnQueue.length > 0) {
                const entry = this.spawnQueue.shift();
                const portals = this.world.portals;
                if (portals.length > 0) {
                    const p = portals[Math.floor(Math.random() * portals.length)];
                    this.swarm.queuePortalSpawn(entry.type, p, entry.hpMult);
                }
                this.spawnTimer += entry.delay;
            }
        } else if (this.swarm.books.length === 0 && this.swarm.stars.length === 0) {
            // Wave cleared!
            this.active = false;
            this.waitingForTile = true;
            this.onWaveCleared(this.wave);
        }
    }

    resumeAfterTileSnap() {
        this.waitingForTile = false;
        this.prepTimer = this.maxPrepTime;
    }

    getNextWaveIntel() {
        const nextW = this.wave + 1;
        const { total, hasFlying, hasBoss, bosses } = this._getWaveCounts(nextW);
        return {
            wave: nextW,
            total,
            hasFlying,
            hasBoss,
            bosses,
        };
    }

    getRemainingCount() {
        return this.spawnQueue.length + this.swarm.books.length;
    }
}
