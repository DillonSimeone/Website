import { roll } from './world/seed.js';

const notes = [
  'Maintenance log 01 — We replaced the ballast. The buzzing moved into the carpet.',
  'Maintenance log 02 — Cut power at the panel. Something downstairs kept typing.',
  'Maintenance log 03 — The night crew signed out tomorrow. All in my handwriting.',
  'Maintenance log 04 — Count the stairs on the way back. Leave before the extra step.',
  'Maintenance log 05 — The blue fog traced the walls of an office we demolished.',
  'Maintenance log 06 — I left the key under the only warm tile. Please lock up.'
];

export class Director {
  constructor(seed, notify) {
    this.seed = seed;
    this.notify = notify;
    this.remaining = 48;
    this.event = 'silence';
    this.pendingBoss = false;
    this.milestone = 0;
    this.visited = new Set();
    this.logs = [];
    this.survey = 0;
  }

  recover(wave, player) {
    const injured = player.hp < player.maxHp / 2;
    this.remaining = 36 + Math.floor(roll(this.seed, 'rest', wave) * 15) + (injured ? 15 : 0);
    const chance = 0.12 + Math.min(0.18, this.milestone * 0.03);
    this.event = wave % 3 === 0 ? 'outage' :
      roll(this.seed, 'echo', wave) < chance ? 'echo' : 'silence';
    this.notify('Area clear. Time to explore.', 'green');
  }

  get dark() { return this.event === 'outage' && this.remaining <= 19 && this.remaining > 11; }
  get echo() { return this.event === 'echo' && this.remaining <= 19 && this.remaining > 11; }
  get silent() { return this.remaining <= 22 && this.remaining > 11; }

  drillMultiplier(player) {
    return player.linkedDrills && this.survey > 0 ? 1.5 : 1;
  }

  trip() {
    if (this.remaining > 22) this.event = 'outage';
  }

  tick(dt, depth) {
    if (depth >= this.milestone + 3) {
      this.milestone = depth;
      this.pendingBoss = true;
    }
    this.survey = Math.max(0, this.survey - dt);
    const before = this.remaining;
    this.remaining = Math.max(0, before - dt);
    if (before > 19 && this.dark) this.notify('Grid offline. Emergency lighting only.', 'amber');
    if (before > 19 && this.echo) this.notify('Signal echo. Check your radar.', 'cyan');
    if (before > 7 && this.remaining <= 7)
      this.notify(this.pendingBoss ? 'Heavy footsteps approaching.' : 'Movement nearby.', 'red');
  }

  visit(pos, floor, player, progression) {
    const x = Math.floor(pos.x / 12), z = Math.floor(pos.z / 12);
    if (x === this.x && z === this.z && floor === this.floor) return;
    this.x = x;
    this.z = z;
    this.floor = floor;
    const key = [x, floor, z].join('/');
    if (this.visited.has(key)) return;
    this.visited.add(key);
    if (this.visited.size % 5) return;
    this.survey = 20;
    progression.addXp(player.cartographer ? 24 : 12);
    if (this.logs.length < notes.length) {
      const note = notes[this.logs.length];
      this.logs.push(note);
      this.notify(note, 'cyan');
    } else this.notify('Survey complete', 'cyan');
  }
}
