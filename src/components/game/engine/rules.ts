/**
 * The rules of the run (docs/game.md): the track, the rider, what stands in the
 * way. No drawing and no browser here, so the same code runs in a test.
 *
 * Distances are metres from the start, x is to the right, y is up. The track is
 * made from a seed: one seed, one track.
 */

export const LANE = 2.4;
const GRAVITY = 31;
const JUMP_SPEED = 10.9;
const DUCK_TIME = 0.62;
/** A lane is changed in about this many seconds. */
const TURN_TIME = 0.17;
const START_SPEED = 14;
const TOP_SPEED = 33;

/** How fast the horse goes after t seconds. The database checks a result by the same numbers. */
export const speedAt = (t: number) =>
  START_SPEED + (TOP_SPEED - START_SPEED) * (1 - Math.exp(-t / 80));

export type ObstacleKind = "boulder" | "fence" | "ford" | "sheep" | "gate" | "cart";
export type PowerKind = "tumar" | "kymyz" | "eagle";

/** length: half of it along the track; low/high: what heights it takes. */
export const OBSTACLES: Record<ObstacleKind, { length: number; low: number; high: number }> = {
  boulder: { length: 0.5, low: 0, high: 0.7 },
  fence: { length: 0.2, low: 0, high: 0.8 },
  ford: { length: 0.55, low: 0, high: 0.12 },
  sheep: { length: 0.45, low: 0, high: 0.85 },
  gate: { length: 0.15, low: 2.05, high: 9 },
  cart: { length: 1.45, low: 0, high: 9 },
};
const JUMPED: ObstacleKind[] = ["boulder", "fence", "ford", "sheep"];

export const POWER_TIME: Record<PowerKind, number> = { tumar: Infinity, kymyz: 10, eagle: 9 };

export type Obstacle = {
  kind: ObstacleKind;
  lane: number;
  at: number;
  hit: boolean;
  passed: boolean;
};
export type Coin = { x: number; y: number; at: number; taken: boolean };
export type Power = { kind: PowerKind; lane: number; at: number; taken: boolean };

export type RunEvent =
  | { type: "coin"; x: number; y: number }
  | { type: "power"; kind: PowerKind }
  | { type: "saved"; obstacle: Obstacle }
  | { type: "jump" | "land" | "duck" | "turn" | "near" }
  | { type: "over"; obstacle: Obstacle };

export type Move = "left" | "right" | "up" | "down";

/** mulberry32: small, and the same everywhere. */
export function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far ahead the track is made. */
const AHEAD = 190;
/** The first thing in the way: there is time to look around. */
const FIRST_ROW = 62;

export class Run {
  time = 0;
  distance = 0;
  coins = 0;
  /** What the coins gave: twice as much under kymyz. */
  bonus = 0;
  lane = 0;
  x = 0;
  y = 0;
  over = false;
  /** Seconds left; the tumar stays until a blow. */
  power: Partial<Record<PowerKind, number>> = {};
  obstacles: Obstacle[] = [];
  coinsAhead: Coin[] = [];
  powers: Power[] = [];

  private vy = 0;
  private duckLeft = 0;
  private duckOnLanding = false;
  private safe = 0;
  private nextRow = FIRST_ROW;
  private nextPower = 210;
  private safeLane = 0;
  private rnd: () => number;

  constructor(seed: number) {
    this.rnd = random(seed);
    this.line(0, 20, 6);
    this.extend();
  }

  get speed() {
    return speedAt(this.time);
  }
  get score() {
    return Math.floor(this.distance) + this.bonus * 10;
  }
  get grounded() {
    return this.y === 0;
  }
  get ducking() {
    return this.duckLeft > 0;
  }
  /** After a blow that the tumar took nothing hurts for a moment. */
  get untouchable() {
    return this.safe > 0;
  }

  move(m: Move): RunEvent[] {
    if (this.over) return [];
    if (m === "left" || m === "right") {
      const to = this.lane + (m === "left" ? -1 : 1);
      if (to < -1 || to > 1) return [];
      this.lane = to;
      return [{ type: "turn" }];
    }
    if (m === "up") {
      if (!this.grounded) return [];
      this.vy = JUMP_SPEED;
      this.y = 0.001;
      this.duckLeft = 0;
      return [{ type: "jump" }];
    }
    if (!this.grounded) {
      // Down in the air: to the ground at once, and low.
      this.vy = Math.min(this.vy, -22);
      this.duckOnLanding = true;
      return [];
    }
    this.duckLeft = DUCK_TIME;
    return [{ type: "duck" }];
  }

  step(dt: number): RunEvent[] {
    if (this.over) return [];
    const out: RunEvent[] = [];
    this.time += dt;
    const from = this.distance;
    this.distance += this.speed * dt;

    const goal = this.lane * LANE;
    const reach = (LANE / TURN_TIME) * dt;
    this.x += Math.max(-reach, Math.min(reach, goal - this.x));

    if (!this.grounded) {
      this.vy -= GRAVITY * dt;
      this.y = Math.max(0, this.y + this.vy * dt);
      if (this.y === 0) {
        out.push({ type: "land" });
        if (this.duckOnLanding) {
          this.duckLeft = DUCK_TIME;
          out.push({ type: "duck" });
        }
        this.duckOnLanding = false;
      }
    } else if (this.duckLeft > 0) this.duckLeft -= dt;

    this.safe = Math.max(0, this.safe - dt);
    for (const k of ["kymyz", "eagle"] as const) {
      const left = this.power[k];
      if (left === undefined) continue;
      if (left <= dt) delete this.power[k];
      else this.power[k] = left - dt;
    }

    this.collect(out, dt);
    this.collide(out, from);
    this.extend();
    return out;
  }

  private collect(out: RunEvent[], dt: number) {
    const pull = this.power.eagle !== undefined;
    for (const c of this.coinsAhead) {
      if (c.taken) continue;
      const ahead = c.at - this.distance;
      if (ahead > (pull ? 16 : 1.2)) break;
      if (pull) {
        // The eagle brings the coins to the rider.
        const k = Math.min(1, dt * 11);
        c.x += (this.x - c.x) * k;
        c.y += (this.y + 1.4 - c.y) * k;
        c.at += (this.distance - c.at) * k;
      }
      if (
        Math.abs(c.at - this.distance) < 1.1 &&
        Math.abs(c.x - this.x) < 1.15 &&
        Math.abs(c.y - (this.y + 1.2)) < 1.35
      ) {
        c.taken = true;
        this.coins += 1;
        this.bonus += this.power.kymyz !== undefined ? 2 : 1;
        out.push({ type: "coin", x: c.x, y: c.y });
      }
    }
    for (const p of this.powers) {
      if (p.taken || Math.abs(p.at - this.distance) > 1.3) continue;
      if (Math.abs(p.lane * LANE - this.x) > 1.2 || this.y > 2.2) continue;
      p.taken = true;
      this.power[p.kind] = POWER_TIME[p.kind];
      out.push({ type: "power", kind: p.kind });
    }
  }

  private collide(out: RunEvent[], from: number) {
    const feet = this.y;
    const top = this.y + (this.ducking ? 1.75 : 2.7);
    for (const o of this.obstacles) {
      const size = OBSTACLES[o.kind];
      const half = size.length + 0.45;
      if (o.at - half > this.distance) break;
      if (o.hit || o.passed) continue;
      if (o.at + half < from) {
        o.passed = true;
        if (Math.abs(o.lane * LANE - this.x) < LANE * 0.5) out.push({ type: "near" });
        continue;
      }
      if (Math.abs(o.lane * LANE - this.x) > 1.25) continue;
      if (feet >= size.high || top <= size.low) continue;
      if (this.untouchable) continue;
      if (this.power.tumar !== undefined) {
        delete this.power.tumar;
        this.safe = 1.3;
        o.hit = true;
        out.push({ type: "saved", obstacle: o });
        continue;
      }
      o.hit = true;
      this.over = true;
      out.push({ type: "over", obstacle: o });
      return;
    }
  }

  /* ---------------- The track ---------------- */

  private pick<T>(list: readonly T[]): T {
    return list[Math.floor(this.rnd() * list.length)]!;
  }

  private line(lane: number, at: number, n: number, over = false) {
    for (let i = 0; i < n; i++) {
      const t = n > 1 ? i / (n - 1) : 0;
      this.coinsAhead.push({
        x: lane * LANE,
        // Over an obstacle the coins show the jump.
        y: 1.0 + (over ? Math.sin(Math.PI * t) * 1.75 : 0),
        at: at + i * 2.2,
        taken: false,
      });
    }
  }

  private extend() {
    const gone = this.distance - 14;
    while (this.obstacles[0] && this.obstacles[0].at < gone) this.obstacles.shift();
    while (this.coinsAhead[0] && (this.coinsAhead[0].at < gone || this.coinsAhead[0].taken))
      this.coinsAhead.shift();
    while (this.powers[0] && this.powers[0].at < gone) this.powers.shift();
    while (this.nextRow < this.distance + AHEAD) this.row();
  }

  /** One row: what stands in the three lanes, and one lane that lets through. */
  private row() {
    const at = this.nextRow;
    // The pace at the moment the rider comes here, near enough.
    const t = this.time + (at - this.distance) / this.speed;
    const pace = speedAt(t);
    const hard = Math.min(1, t / 95);
    const way = this.pick(
      this.safeLane === 0
        ? [-1, 0, 1, 0]
        : hard < 0.35
          ? [this.safeLane, 0]
          : [this.safeLane, 0, 0, -this.safeLane],
    );
    // In the safe lane there may be something to jump over or to duck under.
    const roll = this.rnd();
    let open: ObstacleKind | null = null;
    if (roll < 0.34 + 0.2 * hard) open = this.pick(JUMPED);
    else if (roll < 0.52 + 0.24 * hard && at > 130) open = "gate";

    const rows: [number, ObstacleKind][] = open ? [[way, open]] : [];
    for (const lane of [-1, 0, 1]) {
      if (lane === way) continue;
      if (this.rnd() > 0.52 + 0.38 * hard) continue;
      const r = this.rnd();
      rows.push([lane, r < 0.3 + 0.28 * hard ? "cart" : r < 0.82 ? this.pick(JUMPED) : "gate"]);
    }
    for (const [lane, kind] of rows)
      this.obstacles.push({ kind, lane, at, hit: false, passed: false });

    const gap = pace * (1.28 - 0.42 * hard) + 3 + this.rnd() * 6;
    if (open && open !== "gate") this.line(way, at - 5.5, 6, true);
    else if (this.rnd() < 0.72) {
      const n = 4 + Math.floor(this.rnd() * 4);
      this.line(way, at - 3, Math.min(n, Math.floor((gap - 6) / 2.2)));
    }
    if (at > this.nextPower) {
      this.powers.push({
        kind: this.pick(["tumar", "kymyz", "eagle"]),
        lane: way,
        at: at + gap * 0.5,
        taken: false,
      });
      this.nextPower = at + 330 + this.rnd() * 160;
    }
    this.safeLane = way;
    this.nextRow = at + gap;
  }
}
