// Coordinates in chamber pixels, time in seconds. Separate simulation from display rate.
class ChamberPhysics {
  constructor(rows) {
    this.rows = rows;
    this.hand = null;
    this.free = 0;
    this.armPhase = 0;
    this.armEnergy = 1;
    this.skidEnd = 0;
    this.round = 1;
    this.tick = 0;
    this.next = 0;
    this.seed = 307;
    this.body = { x: 236, y: 202, vx: 238, vy: -250, a: -0.16, spin: 2 };
    this.parts = [];
    this.shots = [];
    this.sparks = [];
    this.history = [];
    this.scores = { jolts: 0, hits: 0, impacts: 0, wakes: 0 };
    this.shake = 0;
    this.squash = 0;
    this.flash = 0;
    this.recoil = 0;
    this.aim = 0;
    this.lastHit = -1;
    this.lastBurst = -1;
    this.skid = 0;
    this.power = true;
  }

  pick(x, y, radius = 16) {
    const b = this.body;
    const dx = x - b.x;
    const dy = y - b.y;
    const localX = dx * Math.cos(b.a) + dy * Math.sin(b.a);
    const localY = dy * Math.cos(b.a) - dx * Math.sin(b.a);
    if (Math.abs(localX) <= 42 && Math.abs(localY) <= 54) {
      return b;
    }
    let found = null;
    for (const p of this.parts) {
      const distance = Math.hypot(p.x - x, p.y - y);
      if (distance <= radius) {
        found = p;
        radius = distance;
      }
    }
    return found || (Math.abs(localX) < 68 && Math.abs(localY) < 32 ? b : null);
  }

  grab(x, y, ms, radius) {
    const target = this.pick(x, y, radius);
    if (!target) {
      return false;
    }
    this.hand = { target, dx: target.x - x, dy: target.y - y, samples: [] };
    this.drag(x, y, ms);
    return true;
  }

  drag(x, y, ms) {
    if (!this.hand) {
      return;
    }
    const { target, dx, dy, samples } = this.hand;
    const board = target === this.body;
    target.x = Math.max(board ? 86 : 43, Math.min(board ? 574 : 617, x + dx));
    target.y = Math.max(board ? 96 : 50, Math.min(board ? 307 : 358, y + dy));
    target.vx = 0;
    target.vy = 0;
    target.spin = 0;
    samples.push({ x, y, ms });
    while (samples.length > 1 && ms - samples[0].ms > 95) {
      samples.shift();
    }
  }

  release(cancelled = false) {
    if (!this.hand) {
      return;
    }
    const { target, samples } = this.hand;
    this.hand = null;
    const last = samples.at(-1);
    let first = last;
    // Ignore the wind-up when the pointer reverses just before release.
    for (let i = samples.length - 2; i >= 0; --i) {
      const p = samples[i];
      const dot = (first.x - p.x) * (last.x - first.x) + (first.y - p.y) * (last.y - first.y);
      if (dot < -4 || last.ms - first.ms >= 55) {
        break;
      }
      first = p;
    }
    const dx = last.x - first.x;
    const dy = last.y - first.y;
    const speed = cancelled ? 0 : Math.min(1160 / Math.max(1, Math.hypot(dx, dy)), 1120 / Math.max(12, last.ms - first.ms));
    target.vx = dx * speed;
    target.vy = dy * speed;
    target.spin = 0.013 * target.vx - 0.005 * target.vy;
    if (target !== this.body) {
      target.thrown = !cancelled;
    }
    if (target === this.body && speed && Math.hypot(dx, dy) > 3) {
      this.free = 1.25;
    }
  }

  pulse(x, y) {
    this.ripple = { x, y, life: 1 };
    this.shake = 5;
    for (const p of [this.body, ...this.parts]) {
      const dx = p.x - x;
      const dy = p.y - y;
      const distance = Math.max(1, Math.hypot(dx, dy));
      const kick = 840 / (1 + distance / 130);
      p.vx += kick * dx / distance;
      p.vy += kick * dy / distance - 140;
      p.spin += kick * Math.sign(dx) * 0.015;
    }
    this.free = 0.9;
  }

  random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  advance(seconds) {
    const goal = Math.floor(seconds * 120 + 1e-7);
    if (goal < this.tick) {
      this.round++;
      this.tick = 0;
      this.next = 0;
      // Only discard swept parts. A held component can cross the round boundary.
      this.parts = this.parts.filter(p => p === this.hand?.target || p.x < 630);
      this.lastHit = -1;
      this.lastBurst = -1;
      this.skid = 0;
      this.scores = { jolts: 0, hits: 0, impacts: 0, wakes: 0 };
    }
    while (this.tick < goal) {
      this.step(++this.tick / 120, 1 / 120);
    }
  }

  impact(x, y, strength, t, horizontal = false) {
    this.shake = Math.max(this.shake, strength * 7);
    this.squash = strength * (horizontal ? -0.24 : 0.24);
    this.scores.impacts++;
    if (t - this.lastBurst < 0.095) {
      return;
    }
    this.lastBurst = t;
    for (let j = 0; j < 12; j++) {
      const speed = 130 + this.random() * 360;
      const a = this.random() * 6.283;
      this.sparks.push({ x, y, vx: speed * Math.cos(a), vy: speed * Math.sin(a), life: 0.12 + this.random() * 0.2 });
    }
    if (this.parts.length < 56 && t < 25) {
      this.parts.push({
        x, y, vx: (this.random() - 0.5) * 620, vy: -150 - this.random() * 370,
        a: this.random() * 6, spin: this.random() * 24 - 12, kind: this.parts.length % 4
      });
    }
  }

  barrelLength() {
    return Math.min(75, Math.max(21, Math.hypot(this.body.x - 47, this.body.y - 196) - 57));
  }

  repelTurret(t) {
    const b = this.body;
    const dx = b.x - 47;
    const dy = b.y - 196;
    const d = Math.hypot(dx, dy);
    const limit = 84 * Math.min(1, (t - 8) * 3, (15 - t) * 3);
    if (d >= limit) {
      return;
    }
    const nx = dx / d;
    const ny = dy / d;
    b.x += (limit - d) * nx;
    b.y += (limit - d) * ny;
    const incoming = nx * b.vx + ny * b.vy;
    if (incoming < 0) {
      b.vx -= 1.9 * incoming * nx;
      b.vy -= 1.9 * incoming * ny;
      b.spin += ny * 7;
      if (incoming < -180) {
        this.impact(b.x - nx * 44, b.y - ny * 44, 0.7, t, true);
      }
    }
  }

  event(row, t) {
    const b = this.body;
    if (row.prefix === 'PASS' || row.prefix === 'C++') {
      // Stable variation by test name. These weights are choreography, not timings.
      const hard = /fail|fault|reject|reset|cut|boot|power|invalid/i.test(row.message);
      const force = hard ? 1 : 0.42 + (row.message.length % 13) * 0.025;
      this.scores.jolts++;
      this.shake = Math.max(this.shake, 5 * force);
      if (t < 20) {
        b.vx += (this.random() - 0.5) * 720 * force;
        b.vy -= (b.y > 235 ? 465 : 86) * force;
        b.spin += (this.random() - 0.5) * 10 * force;
      }
      for (const part of this.parts) {
        if (part.y > 335) {
          part.vy -= this.random() * 180 * force;
          part.vx += (this.random() - 0.5) * 100;
        }
      }
    }
    if (row.prefix === 'AED') {
      this.shake = 7;
      this.squash = -0.22;
      if (this.hand?.target !== this.body) {
        this.body.vy = t < 27 ? -275 : -475;
      }
    }
    if (row.prefix === 'INJECT') {
      const dx = Math.cos(this.aim);
      const dy = Math.sin(this.aim);
      const length = this.barrelLength();
      this.shots.push({ x: 47 + dx * length, y: 196 + dy * length, vx: dx * 1120, vy: dy * 1120, life: 1 });
      this.recoil = 1;
      this.shake = 4;
    }
    if (row.message === 'WHIP!' && !this.free) {
      b.vx = 834;
      b.vy = 445;
      b.spin = 12;
      this.shake = 7;
    }
  }

  projectiles(t, dt) {
    const b = this.body;
    for (const p of this.shots) {
      p.life -= dt;
      const dx = b.x - p.x;
      const dy = b.y - p.y;
      const d = Math.max(1, Math.hypot(dx, dy));
      if (!p.hit && d < 53) {
        p.hit = true;
        p.life = 0.38;
        this.scores.hits++;
        this.lastHit = t;
        b.vx = b.vx * 0.45 + p.vx * 0.94;
        b.vy = b.vy * 0.3 + p.vy * 0.55 + (b.y > 190 ? -560 : 460);
        b.spin = (this.random() < 0.5 ? -1 : 1) * 16;
        p.vx *= -0.65;
        p.vy = -440;
        this.impact(p.x, p.y, 1.25, t, true);
      } else if (!p.hit) {
        // Tracking pulses correct their aim when a test jolts the target mid-flight.
        const steer = Math.min(1, dt * 35);
        const speed = p.life < 0.76 ? 1600 : 1120;
        p.vx += (speed * dx / d - p.vx) * steer;
        p.vy += (speed * dy / d - p.vy) * steer;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      if (p.hit && (p.y < 50 || p.y > 348)) {
        p.vy *= -1;
      }
    }
    this.shots = this.shots.filter(p => p.life > 0 && p.x > 12 && p.x < 645);
  }

  step(t, dt) {
    const b = this.body;
    const off = t >= 15 && t < 20 && (t - 15) % 2.5 < 1.75;
    const held = this.hand?.target === b;
    this.free = Math.max(0, this.free - dt);
    const cable = !this.free && t >= 20.78 && t < 24;
    const spent = !this.free && t >= 24;
    if (this.ripple) {
      this.ripple.life -= dt * 2.5;
      if (this.ripple.life <= 0) {
        this.ripple = null;
      }
    }
    const drowsy = off ? Math.min(1, ((t - 15) % 2.5) / 1.48) : 0;
    this.armEnergy = t >= 25.7 && t < 28.01 ? 0 : (1 - drowsy) ** 2;
    this.armPhase += dt * 14 * this.armEnergy;
    this.shake *= 0.86;
    this.squash *= 0.86;
    this.recoil *= 0.88;
    this.flash *= 0.93;
    this.aim = Math.atan2(b.y - 196, b.x - 47);
    while (this.next < this.rows.length && this.rows[this.next].at <= t) {
      this.event(this.rows[this.next++], t);
    }
    if (!off && !this.power) {
      this.scores.wakes++;
      this.flash = 1;
      b.vy = -890;
      b.vx = b.x < 330 ? 570 : -570;
      b.spin = 13;
      this.impact(b.x, b.y + 40, 1.15, t);
    }
    this.power = !off;
    this.projectiles(t, dt);
    if (held) {
      b.vx = 0;
      b.vy = 0;
      b.spin = 0;
      this.history.length = 0;
      this.debris(t, dt);
      return;
    }
    if (cable) {
      // Reel in, slam, spring back on the slack and wind up for the throw.
      const pull = t < 21.32 ? 53 : t < 23.6 ? 246 : 105;
      const targetY = 152 + 24 * Math.sin(t * 7);
      b.vx += ((pull - b.x) * 122 - b.vx * 13) * dt;
      b.vy += ((targetY - b.y) * 110 - b.vy * 14) * dt;
    } else {
      b.vy += dt * (spent ? 1750 : 1160);
      b.vx *= off ? 0.966 : 0.999;
    }
    b.vx = Math.max(-1250, Math.min(1250, b.vx));
    b.vy = Math.max(-1080, Math.min(1080, b.vy));
    b.x += dt * b.vx;
    b.y += dt * b.vy;
    if (t > 8 && t < 15) {
      this.repelTurret(t);
    }
    const bounce = off ? 0.19 : spent ? 0.045 : 0.84;
    if (b.x < 86 || b.x > 574) {
      b.x = b.x < 86 ? 86 : 574;
      if (Math.abs(b.vx) > 180) {
        this.impact(b.x + Math.sign(b.vx) * 45, b.y, Math.min(1.1, Math.abs(b.vx) / 740), t, true);
      }
      b.spin -= b.vx * 0.011;
      b.vx *= -bounce;
    }
    if (b.y < 96 || b.y > 307) {
      const floor = b.y > 307;
      b.y = floor ? 307 : 96;
      if (Math.abs(b.vy) > 205 && !off) {
        this.impact(b.x, floor ? 351 : 48, Math.min(1.1, Math.abs(b.vy) / 760), t);
      }
      b.vy = Math.abs(b.vy) < 55 ? 0 : -bounce * b.vy;
      if (spent && floor) {
        if (b.vx > 0 && t < 25.5) {
          this.skid += dt * b.vx;
          this.skidEnd = b.x;
        }
        b.vx = Math.sign(b.vx) * Math.max(0, Math.abs(b.vx) - 1220 * dt);
      } else {
        b.vx *= 0.97;
        b.spin += b.vx * 0.006;
      }
    }
    b.spin = Math.max(-17, Math.min(17, b.spin * 0.994));
    b.a += b.spin * dt;
    if (off || cable || (spent && b.y >= 300)) {
      const target = cable ? 0 : off ? 0.58 : t < 25.7 ? 1.36 : 0.32;
      const diff = target - b.a;
      b.a += Math.atan2(Math.sin(diff), Math.cos(diff)) * (cable ? 0.2 : 0.08);
      b.spin *= 0.84;
    }
    if (this.tick % 3 === 0) {
      this.history.unshift({ x: b.x, y: b.y });
      this.history.length = Math.min(7, this.history.length);
    }
    this.debris(t, dt);
  }

  debris(t, dt) {
    for (const s of this.sparks) {
      s.x += dt * s.vx;
      s.y += dt * s.vy;
      s.vy += 880 * dt;
      s.life -= dt;
    }
    this.sparks = this.sparks.filter(s => s.life > 0);
    const b = this.body;
    for (const p of this.parts) {
      if (p === this.hand?.target) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }
      p.vy += 990 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.a += p.spin * dt;
      const dx = p.x - b.x;
      const dy = p.y - b.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 57 && distance > 0 && (t < 25 || this.free || this.hand || Math.hypot(p.vx, p.vy) > 230)) {
        const speed = ((p.vx - b.vx) * dx + (p.vy - b.vy) * dy) / distance;
        if (speed < 0) {
          p.vx -= 1.28 * speed * dx / distance;
          p.vy -= 1.28 * speed * dy / distance;
          p.spin += speed * 0.015;
          if (p.thrown && !this.hand && speed < -330) {
            p.thrown = false;
            b.vx += 0.085 * speed * dx / distance;
            b.vy += 0.085 * speed * dy / distance;
          }
        }
      }
      if (p.x < 43 || p.x > 617) {
        p.x = Math.max(43, Math.min(617, p.x));
        p.vx *= -0.76;
      }
      if (p.y < 50 || p.y > 358) {
        p.y = Math.max(50, Math.min(358, p.y));
        p.vy = Math.abs(p.vy) < 42 ? 0 : -0.72 * p.vy;
        p.vx *= 0.84;
        p.spin *= 0.82;
      }
      if (t > 29) {
        p.x = Math.max(p.x, (t - 29) * 740 + 8);
      }
    }
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = ChamberPhysics;
}
