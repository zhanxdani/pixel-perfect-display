/**
 * The rules of «Отара» (docs/game.md), without a picture: a day on the jailoo.
 * Every shepherd gathers the sheep that strayed; where two flocks meet, the
 * bigger one leads the sheep of the smaller one away. Metres and seconds; the
 * field is a circle round (0, 0), and the sun stands over it for DAY seconds.
 */
import { random } from "../engine/rules";

export const FIELD = 92;
export const DAY = 150;
/** The sun is low from here on: more wolves. */
export const DUSK = 108;
export const SHEEP_MAX = 900;
export const START = 5;

export type Sheep = {
  x: number;
  z: number;
  vx: number;
  vz: number;
  turn: number;
  /** A shepherd's number, STRAY, or NOBODY: not on the field. */
  owner: number;
  slot: number;
  /** The white ram, «ак кочкор»: nine ewes follow it. */
  king: boolean;
  /** Grazing: when it thinks again. Frightened: until when. */
  think: number;
  fright: number;
  hop: number;
  /** It has brought the player its points already. */
  counted: boolean;
};
export const STRAY = -1;
export const NOBODY = -2;

export type Shepherd = {
  i: number;
  x: number;
  z: number;
  vx: number;
  vz: number;
  turn: number;
  /** Where the reins point, 0…1 long. */
  wantX: number;
  wantZ: number;
  /** The numbers of its sheep, by their place in the flock. */
  flock: number[];
  dash: number;
  dashWait: number;
  kymyz: number;
  dog: number;
  /** Nobody may touch this flock yet. */
  safe: number;
  /** How many it had when another began to take, and when that was last. */
  had: number;
  hadAt: number;
  /** Without sheep: a rival comes again when it is over. */
  away: number;
  brain: Brain | null;
  best: number;
};
type Brain = {
  /** 0…1: how well it plays. */
  wit: number;
  think: number;
  tx: number;
  tz: number;
  prey: number;
  tired: number;
  hurry: boolean;
};

export type Wolf = {
  x: number;
  z: number;
  turn: number;
  state: "prowl" | "hunt" | "run";
  /** Seconds in this state; a hunt and a flight end by it. */
  left: number;
  tx: number;
  tz: number;
  prey: number;
  /** It carries a sheep away. */
  loaded: boolean;
  stride: number;
};
export type Gift = { kind: "kymyz" | "taigan"; x: number; z: number; here: boolean; wait: number };
export type Place = { x: number; z: number; r: number };

export type OtaraEvent =
  | { type: "join"; x: number; z: number }
  | { type: "steal"; from: number }
  | { type: "lost"; to: number }
  | { type: "spared" }
  | { type: "bite"; x: number; z: number; n: number }
  | { type: "scared"; x: number; z: number }
  | { type: "hunted" }
  | { type: "kymyz" }
  | { type: "taigan" }
  | { type: "king" }
  | { type: "kingTaken"; by: number }
  | { type: "dash" }
  | { type: "dusk" }
  | { type: "place"; place: number }
  | { type: "over"; why: "sunset" | "lost"; by: number };

/** What a sheep is worth, and the rest (docs/game.md, «Очки»). */
export const POINTS = { stray: 4, rival: 7, king: 50, wolf: 25, place: [300, 200, 100] } as const;

export const LAKE: Place = { x: -24, z: 17, r: 13 };
export const YURTS: Place[] = [
  { x: 33, z: -25, r: 3.4 },
  { x: 41, z: -19, r: 3.4 },
  { x: 36.5, z: -34, r: 3.4 },
  { x: -47, z: -38, r: 3.4 },
  { x: -54, z: -30, r: 3.4 },
  { x: 14, z: 60, r: 3.4 },
];
export const ROCKS: Place[] = [
  { x: -8, z: -46, r: 2.1 },
  { x: 62, z: 21, r: 2.4 },
  { x: -66, z: 24, r: 2.2 },
  { x: 24, z: 30, r: 1.8 },
  { x: 2, z: -76, r: 2.2 },
  { x: -28, z: 68, r: 2.2 },
];
/** Spruces that stand on the pasture, four together. */
export const GROVES: Place[] = [
  { x: -52, z: 50, r: 3.2 },
  { x: 58, z: 48, r: 3.2 },
  { x: -18, z: -18, r: 2.8 },
  { x: 68, z: -14, r: 3 },
  { x: -76, z: -6, r: 3 },
  { x: 22, z: -62, r: 3 },
];
const SOLID = [LAKE, ...YURTS, ...ROCKS, ...GROVES];

const TAU = Math.PI * 2;
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
const hypot = Math.hypot;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** How far the flock of n reaches from its shepherd. */
export const reach = (n: number) => Math.sqrt(3.4 + 0.8 * n) + 0.5;
/** A big flock is slow. */
export const pace = (n: number) => 9.8 - (3.3 * n) / (n + 110);
/** May a flock of a take from a flock of b? */
export const bigger = (a: number, b: number) => a > b * 1.15 + 2;

const turnTo = (from: number, to: number, by: number) => {
  const d = ((((to - from) % TAU) + TAU * 1.5) % TAU) - Math.PI;
  return from + clamp(d, -by, by);
};

export class Otara {
  time = 0;
  points = 0;
  gathered = 0;
  taken = 0;
  over: null | "sunset" | "lost" = null;
  place = 8;
  sheep: Sheep[] = [];
  shepherds: Shepherd[] = [];
  wolves: Wolf[] = [];
  gifts: Gift[] = [];
  events: OtaraEvent[] = [];
  private rnd: () => number;
  private kingAt = 24;
  private moreAt = 0;
  private stealAt: number[] = [];
  private dusk = false;
  private warned = 0;

  constructor(seed: number) {
    this.rnd = random(seed);
    for (let i = 0; i < SHEEP_MAX; i++)
      this.sheep.push({
        x: 0,
        z: 0,
        vx: 0,
        vz: 0,
        turn: 0,
        owner: NOBODY,
        slot: 0,
        king: false,
        think: 0,
        fright: 0,
        hop: this.rnd() * TAU,
        counted: false,
      });
    const sizes = [START, 7, 9, 5, 14, 11, 20, 4];
    const first = this.rnd() * TAU;
    sizes.forEach((n, i) => {
      const a = first + (i / sizes.length) * TAU;
      const r = i === 0 ? 30 : 62 + this.rnd() * 14;
      this.shepherds.push({
        i,
        x: Math.cos(a) * r,
        z: Math.sin(a) * r,
        vx: 0,
        vz: 0,
        turn: a + Math.PI,
        wantX: 0,
        wantZ: 0,
        flock: [],
        dash: 0,
        dashWait: 0,
        kymyz: 0,
        dog: 0,
        safe: i === 0 ? 10 : 0,
        had: 0,
        hadAt: -9,
        away: 0,
        brain: i
          ? {
              wit: 0.35 + this.rnd() * 0.6,
              think: 0,
              tx: 0,
              tz: 0,
              prey: -1,
              tired: 0,
              hurry: false,
            }
          : null,
        best: n,
      });
      this.clear(this.shepherds[i]!);
      this.give(i, n);
      this.stealAt.push(0);
    });
    // The first sheep are close by: the day begins with a catch.
    for (const turn of [-0.5, 0.55])
      this.group(5, false, {
        x: this.me.x + Math.sin(this.me.turn + turn) * 13,
        z: this.me.z + Math.cos(this.me.turn + turn) * 13,
      });
    while (this.strays() < 210) this.group(4 + Math.floor(this.rnd() * 6), false);
    for (let i = 0; i < 4; i++) this.wolves.push(this.wolf());
    for (let i = 0; i < 4; i++) {
      const g: Gift = {
        kind: i % 2 ? "taigan" : "kymyz",
        x: 0,
        z: 0,
        here: false,
        wait: 4 + i * 5,
      };
      this.gifts.push(g);
    }
  }

  get me() {
    return this.shepherds[0]!;
  }
  strays() {
    let n = 0;
    for (const s of this.sheep) if (s.owner === STRAY) n++;
    return n;
  }
  /** 0…1: from the sunrise to the sunset. */
  get day() {
    return clamp(this.time / DAY, 0, 1);
  }
  ranking() {
    return [...this.shepherds].sort((a, b) => b.flock.length - a.flock.length || a.i - b.i);
  }

  /** The reins of the player: a direction, 0…1 long. */
  steer(x: number, z: number) {
    const l = hypot(x, z);
    const k = l > 1 ? 1 / l : 1;
    this.me.wantX = x * k;
    this.me.wantZ = z * k;
  }
  /** «Чү!»: a leap ahead, a few sheep fall behind. */
  dash(who = this.me) {
    if (this.over || who.dashWait > 0 || who.away > 0) return false;
    if (who.flock.length > 8) {
      const n = Math.max(1, Math.round(who.flock.length * 0.03));
      for (let i = 0; i < n; i++) {
        const s = this.sheep[this.lose(who, who.flock.length - 1)]!;
        s.fright = 0.8;
        s.think = this.time + 3;
      }
    }
    who.dash = 1;
    who.dashWait = 4;
    if (who === this.me) this.events.push({ type: "dash" });
    return true;
  }

  step(dt: number) {
    if (this.over) return;
    this.time += dt;
    for (const s of this.shepherds) {
      if (s.brain) this.think(s, dt);
      this.ride(s, dt);
    }
    this.meet(dt);
    this.hunt(dt);
    this.graze(dt);
    this.gather();
    this.bring(dt);

    const place = this.ranking().indexOf(this.me) + 1;
    if (place !== this.place) {
      this.place = place;
      this.events.push({ type: "place", place });
    }
    this.me.best = Math.max(this.me.best, this.me.flock.length);
    if (!this.dusk && this.time > DUSK) {
      this.dusk = true;
      this.events.push({ type: "dusk" });
      for (let i = 0; i < 3; i++) this.wolves.push(this.wolf());
    }
    if (this.time >= DAY) {
      this.points += POINTS.place[this.place - 1] ?? 0;
      this.end("sunset", -1);
    }
  }

  private end(why: "sunset" | "lost", by: number) {
    this.over = why;
    this.events.push({ type: "over", why, by });
  }

  // -------------------------------------------------------------- the riders

  private ride(s: Shepherd, dt: number) {
    for (const k of ["dash", "dashWait", "kymyz", "dog", "safe"] as const)
      s[k] = Math.max(0, s[k] - dt);
    if (s.away > 0) {
      s.away -= dt;
      if (s.away <= 0) this.comeBack(s);
      return;
    }
    let top = pace(s.flock.length);
    if (s.brain) top *= 0.8 + s.brain.wit * 0.12;
    if (s.kymyz > 0) top *= 1.32;
    if (s.dash > 0) top *= 1 + 0.85 * Math.min(1, s.dash * 2);
    const ease = 1 - Math.exp(-dt * 6);
    s.vx += (s.wantX * top - s.vx) * ease;
    s.vz += (s.wantZ * top - s.vz) * ease;
    s.x += s.vx * dt;
    s.z += s.vz * dt;
    this.clear(s);
    if (hypot(s.vx, s.vz) > 0.6) s.turn = turnTo(s.turn, Math.atan2(s.vx, s.vz), dt * 9);
  }

  /** Out of the water, the yurts and the rocks, and back to the field. */
  private clear(o: { x: number; z: number }, room = 1) {
    for (const p of SOLID) {
      const dx = o.x - p.x;
      const dz = o.z - p.z;
      const r = p.r + room;
      const d2 = dx * dx + dz * dz;
      if (d2 >= r * r || d2 === 0) continue;
      const k = r / Math.sqrt(d2);
      o.x = p.x + dx * k;
      o.z = p.z + dz * k;
    }
    const d = hypot(o.x, o.z);
    if (d > FIELD) {
      o.x *= FIELD / d;
      o.z *= FIELD / d;
    }
  }

  private comeBack(s: Shepherd) {
    const at = this.farFrom(this.me, 55);
    s.x = at.x;
    s.z = at.z;
    s.vx = s.vz = s.dash = s.kymyz = s.dog = 0;
    s.away = 0;
    s.safe = 5;
    this.give(s.i, Math.round(clamp(this.me.flock.length * (0.15 + this.rnd() * 0.45), 5, 60)));
  }

  private farFrom(o: { x: number; z: number }, far: number) {
    let best = { x: 0, z: 0 };
    let bestD = -1;
    for (let k = 0; k < 12; k++) {
      const a = this.rnd() * TAU;
      const r = Math.sqrt(this.rnd()) * (FIELD - 6);
      const p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
      this.clear(p, 3);
      const d = hypot(p.x - o.x, p.z - o.z);
      if (d >= far) return p;
      if (d > bestD) [best, bestD] = [p, d];
    }
    return best;
  }

  // -------------------------------------------------------------- the flocks

  private free() {
    return this.sheep.findIndex((s) => s.owner === NOBODY);
  }
  private give(to: number, n: number) {
    const h = this.shepherds[to]!;
    for (let k = 0; k < n; k++) {
      const id = this.free();
      if (id < 0) return;
      const s = this.sheep[id]!;
      const a = this.rnd() * TAU;
      const r = 2 + this.rnd() * 3;
      Object.assign(s, {
        x: h.x + Math.cos(a) * r,
        z: h.z + Math.sin(a) * r,
        vx: 0,
        vz: 0,
        king: false,
        // The five of the morning are the player's already.
        counted: to === 0,
      });
      this.join(h, id);
    }
  }
  private join(h: Shepherd, id: number) {
    const s = this.sheep[id]!;
    s.owner = h.i;
    s.slot = h.flock.length;
    s.fright = 0;
    h.flock.push(id);
  }
  /** The sheep at a place leaves the flock; the last one takes its place. */
  private lose(h: Shepherd, slot: number) {
    const id = h.flock[slot]!;
    const last = h.flock.pop()!;
    if (last !== id) {
      h.flock[slot] = last;
      this.sheep[last]!.slot = slot;
    }
    const s = this.sheep[id]!;
    s.owner = STRAY;
    s.think = this.time + 1;
    return id;
  }
  private nearest(h: Shepherd, x: number, z: number) {
    let slot = 0;
    let best = Infinity;
    h.flock.forEach((id, k) => {
      const s = this.sheep[id]!;
      const d = (s.x - x) ** 2 + (s.z - z) ** 2;
      if (d < best) [best, slot] = [d, k];
    });
    return slot;
  }

  /** Where flocks touch: the bigger takes from the smaller, the faster the more it is bigger. */
  private meet(dt: number) {
    for (const a of this.shepherds) {
      if (a.away > 0 || a.safe > 0) continue;
      let prey: Shepherd | null = null;
      let near = Infinity;
      for (const b of this.shepherds) {
        if (b === a || b.away > 0 || b.safe > 0) continue;
        if (!bigger(a.flock.length, b.flock.length)) continue;
        const d =
          hypot(a.x - b.x, a.z - b.z) - reach(a.flock.length) - reach(b.flock.length) * 0.35;
        if (d < 0 && d < near) [near, prey] = [d, b];
      }
      if (!prey) {
        this.stealAt[a.i] = 0;
        continue;
      }
      if (this.time - prey.hadAt > 3) prey.had = prey.flock.length;
      prey.hadAt = this.time;
      const rate = clamp(2.5 + (a.flock.length - prey.flock.length) * 0.05, 2.5, 8);
      let due = (this.stealAt[a.i] ?? 0) + dt * rate;
      while (due >= 1 && prey.flock.length) {
        due -= 1;
        const id = this.lose(prey, this.nearest(prey, a.x, a.z));
        this.join(a, id);
        if (a === this.me) {
          this.sheep[id]!.counted = true;
          this.points += POINTS.rival;
          this.taken++;
          this.events.push({ type: "steal", from: prey.i });
        } else if (prey === this.me) this.events.push({ type: "lost", to: a.i });
      }
      this.stealAt[a.i] = due;
      if (!prey.flock.length) {
        if (prey === this.me) return this.end("lost", a.i);
        prey.away = 5;
      } else if (prey.had >= 12 && prey.flock.length < prey.had * 0.55) {
        // Enough for one time: the rest gather round their shepherd and get away.
        prey.safe = 5;
        prey.hadAt = -9;
        if (prey === this.me) this.events.push({ type: "spared" });
      }
    }
  }

  /** The strays near a shepherd come to the flock. */
  private gather() {
    for (const s of this.sheep) {
      if (s.owner !== STRAY || s.fright > 0) continue;
      for (const h of this.shepherds) {
        if (h.away > 0) continue;
        const r = reach(h.flock.length) + (h.dog > 0 ? 4.2 : 0.9);
        const dx = s.x - h.x;
        const dz = s.z - h.z;
        if (dx * dx + dz * dz > r * r) continue;
        this.join(h, this.sheep.indexOf(s));
        if (s.king) this.events.push({ type: "kingTaken", by: h.i });
        if (h === this.me) {
          this.gathered++;
          // Once for a sheep: those that fall behind at «Чү!» bring nothing anew.
          if (!s.counted) this.points += s.king ? POINTS.king : POINTS.stray;
          s.counted = true;
          this.events.push({ type: "join", x: s.x, z: s.z });
        }
        break;
      }
    }
  }

  private graze(dt: number) {
    for (const s of this.sheep) {
      if (s.owner === NOBODY) continue;
      let wx = 0;
      let wz = 0;
      let quick = 5;
      if (s.owner === STRAY) {
        if (s.fright > 0) {
          s.fright -= dt;
          s.vx *= 1 - dt * 0.8;
          s.vz *= 1 - dt * 0.8;
          wx = s.vx;
          wz = s.vz;
        } else {
          if (this.time > s.think) {
            s.think = this.time + 1.5 + this.rnd() * 4;
            const walk = this.rnd() < 0.45;
            const a = this.rnd() * TAU;
            s.turn = walk ? a : s.turn;
            s.vx = walk ? Math.sin(a) * 0.9 : 0;
            s.vz = walk ? Math.cos(a) * 0.9 : 0;
          }
          wx = s.vx;
          wz = s.vz;
        }
      } else {
        const h = this.shepherds[s.owner]!;
        // Each keeps its place, but not like a soldier.
        const r = Math.sqrt(3.4 + 0.8 * s.slot) + 0.45 * Math.sin(s.slot * 12.9);
        const a = s.slot * GOLDEN + (0.6 * Math.sin(s.slot * 7.3)) / r;
        const dx = h.x + Math.cos(a) * r - s.x;
        const dz = h.z + Math.sin(a) * r - s.z;
        // A little behind its shepherd, and never teleported to it.
        wx = dx * 2.6 + h.vx * 0.72;
        wz = dz * 2.6 + h.vz * 0.72;
        const v = hypot(wx, wz);
        if (v > 17) {
          wx *= 17 / v;
          wz *= 17 / v;
        }
        quick = 7;
      }
      const ease = 1 - Math.exp(-dt * quick);
      s.vx += (wx - s.vx) * ease;
      s.vz += (wz - s.vz) * ease;
      s.x += s.vx * dt;
      s.z += s.vz * dt;
      this.clear(s, 0.3);
      const v = hypot(s.vx, s.vz);
      if (v > 0.5) s.turn = turnTo(s.turn, Math.atan2(s.vx, s.vz), dt * 8);
      s.hop += dt * (v > 0.5 ? 5 + v * 0.9 : 0);
    }
  }

  /** New sheep come over the hills where nobody looks. */
  private group(
    n: number,
    king: boolean,
    at: { x: number; z: number } = this.farFrom(this.me, this.time ? 42 : 9),
  ) {
    for (let k = 0; k < n; k++) {
      const id = this.free();
      if (id < 0) return;
      const a = this.rnd() * TAU;
      const r = Math.sqrt(this.rnd()) * (1.6 + n * 0.28);
      const s = this.sheep[id]!;
      Object.assign(s, {
        x: at.x + Math.cos(a) * r,
        z: at.z + Math.sin(a) * r,
        vx: 0,
        vz: 0,
        turn: this.rnd() * TAU,
        owner: STRAY,
        king: king && k === 0,
        think: this.time + this.rnd() * 4,
        fright: 0,
        counted: false,
      });
      this.clear(s, 0.3);
    }
  }

  private bring(dt: number) {
    if (this.time > this.moreAt) {
      this.moreAt = this.time + 2;
      if (this.strays() < 200) this.group(4 + Math.floor(this.rnd() * 6), false);
    }
    if (this.time > this.kingAt) {
      this.kingAt = this.time + 34;
      this.group(10, true);
      this.events.push({ type: "king" });
    }
    for (const g of this.gifts) {
      if (!g.here) {
        g.wait -= dt;
        if (g.wait > 0) continue;
        const at = this.farFrom(this.me, 16);
        Object.assign(g, { x: at.x, z: at.z, here: true });
        continue;
      }
      for (const h of this.shepherds) {
        if (h.away > 0 || hypot(h.x - g.x, h.z - g.z) > 2.6) continue;
        g.here = false;
        g.wait = 16 + this.rnd() * 10;
        if (g.kind === "kymyz") h.kymyz = 7;
        else h.dog = 15;
        if (h === this.me) this.events.push({ type: g.kind });
        break;
      }
    }
  }

  // -------------------------------------------------------------- the wolves

  private wolf(): Wolf {
    const a = this.rnd() * TAU;
    const r = FIELD - 4;
    return {
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      turn: a,
      state: "prowl",
      left: 9 + this.rnd() * 12,
      tx: 0,
      tz: 0,
      prey: -1,
      loaded: false,
      stride: 0,
    };
  }

  private hunt(dt: number) {
    for (const w of this.wolves) {
      w.left -= dt;
      let speed = 3.4;
      if (w.state === "prowl") {
        if (hypot(w.tx - w.x, w.tz - w.z) < 3 || (w.tx === 0 && w.tz === 0)) {
          const a = Math.atan2(w.z, w.x) + (this.rnd() - 0.5) * 1.6;
          const r = FIELD - 4 - this.rnd() * 22;
          w.tx = Math.cos(a) * r;
          w.tz = Math.sin(a) * r;
        }
        if (w.left <= 0) {
          let near = 46;
          w.prey = -1;
          for (const h of this.shepherds) {
            if (h.away > 0 || h.safe > 0 || h.dog > 0 || h.flock.length < 7) continue;
            const d = hypot(h.x - w.x, h.z - w.z);
            if (d < near) [near, w.prey] = [d, h.i];
          }
          w.left = w.prey < 0 ? 2 : 9;
          if (w.prey >= 0) w.state = "hunt";
        }
      } else if (w.state === "hunt") {
        speed = 11.2;
        const h = this.shepherds[w.prey]!;
        w.tx = h.x;
        w.tz = h.z;
        const d = hypot(h.x - w.x, h.z - w.z);
        const r = reach(h.flock.length);
        if (h === this.me && d < 30 && this.time > this.warned) {
          this.warned = this.time + 6;
          this.events.push({ type: "hunted" });
        }
        if (h.away > 0 || h.safe > 0 || w.left <= 0) this.flee(w, h);
        else if (h.dog > 0 && d < r + 8) this.scare(w, h);
        else if (d < r + 0.8) {
          // One is carried away, the ones beside it run.
          const n = clamp(Math.round(h.flock.length * 0.12), 2, 14);
          for (let k = 0; k < n && h.flock.length > 1; k++) {
            const id = this.lose(h, this.nearest(h, w.x, w.z));
            const s = this.sheep[id]!;
            if (k === 0) {
              s.owner = NOBODY;
              s.king = false;
              continue;
            }
            const a = Math.atan2(s.x - h.x, s.z - h.z) + (this.rnd() - 0.5) * 1.5;
            const v = 7 + this.rnd() * 5;
            s.vx = Math.sin(a) * v;
            s.vz = Math.cos(a) * v;
            s.fright = 1.1 + this.rnd() * 0.5;
          }
          if (h === this.me) this.events.push({ type: "bite", x: w.x, z: w.z, n });
          w.loaded = true;
          this.flee(w, h);
        }
      } else {
        speed = 12;
        if (w.left <= 0) {
          w.state = "prowl";
          w.loaded = false;
          w.tx = w.tz = 0;
          w.left = (this.dusk ? 7 : 11) + this.rnd() * 9;
        }
      }
      // A shepherd at full leap drives a wolf away.
      if (w.state !== "run")
        for (const h of this.shepherds)
          if (h.dash > 0 && h.away <= 0 && hypot(h.x - w.x, h.z - w.z) < reach(h.flock.length) + 4)
            this.scare(w, h);
      const a = Math.atan2(w.tx - w.x, w.tz - w.z);
      w.turn = turnTo(w.turn, a, dt * 6);
      w.x += Math.sin(w.turn) * speed * dt;
      w.z += Math.cos(w.turn) * speed * dt;
      this.clear(w, 0.6);
      w.stride += dt * speed;
    }
  }
  private flee(w: Wolf, h: { x: number; z: number }) {
    const a = Math.atan2(w.z - h.z, w.x - h.x);
    w.state = "run";
    w.left = 4.5;
    w.tx = w.x + Math.cos(a) * 90;
    w.tz = w.z + Math.sin(a) * 90;
  }
  private scare(w: Wolf, h: Shepherd) {
    if (h === this.me) {
      this.points += POINTS.wolf;
      this.events.push({ type: "scared", x: w.x, z: w.z });
    }
    this.flee(w, h);
  }

  // -------------------------------------------------------------- the rivals

  private think(s: Shepherd, dt: number) {
    const b = s.brain!;
    b.think -= dt;
    b.tired = Math.max(0, b.tired - dt);
    if (b.think <= 0 && s.away <= 0) {
      b.think = 0.55 - b.wit * 0.3 + this.rnd() * 0.15;
      this.choose(s, b);
    }
    const dx = b.tx - s.x;
    const dz = b.tz - s.z;
    const d = hypot(dx, dz) || 1;
    // Round the water and the yurts, not against them.
    let ax = dx / d;
    let az = dz / d;
    for (const p of SOLID) {
      const px = p.x - s.x;
      const pz = p.z - s.z;
      const ahead = px * ax + pz * az;
      if (ahead < 0 || ahead > 16 || ahead > d + p.r) continue;
      const side = px * az - pz * ax;
      if (Math.abs(side) > p.r + 2) continue;
      const k = (side > 0 ? -1 : 1) * 1.1;
      [ax, az] = [ax + az * k, az - ax * k];
      const l = hypot(ax, az);
      ax /= l;
      az /= l;
    }
    const go = d < 1 ? 0 : 1;
    const ease = 1 - Math.exp(-dt * 5);
    s.wantX += (ax * go - s.wantX) * ease;
    s.wantZ += (az * go - s.wantZ) * ease;
    if (b.hurry && s.dashWait <= 0) this.dash(s);
  }

  private choose(s: Shepherd, b: Brain) {
    const n = s.flock.length;
    b.hurry = false;
    let fx = 0;
    let fz = 0;
    let fear = 0;
    for (const o of this.shepherds) {
      if (o === s || o.away > 0 || s.safe > 0 || !bigger(o.flock.length, n)) continue;
      const d = hypot(o.x - s.x, o.z - s.z) - reach(o.flock.length) - reach(n) * 0.35;
      const notice = 5 + b.wit * 8;
      if (d > notice) continue;
      const k = (notice - d) / notice;
      const l = hypot(o.x - s.x, o.z - s.z) || 1;
      fx += ((s.x - o.x) / l) * k;
      fz += ((s.z - o.z) / l) * k;
      fear = Math.max(fear, k);
    }
    for (const w of this.wolves) {
      if (w.state !== "hunt" || w.prey !== s.i) continue;
      const d = hypot(w.x - s.x, w.z - s.z);
      if (d < reach(n) + 7 && this.rnd() < b.wit * 0.6) b.hurry = true;
    }
    if (fear > 0) {
      // Along the edge of the field, not into it.
      const r = hypot(s.x, s.z);
      if (r > FIELD - 14) {
        fx -= (s.x / r) * 1.1;
        fz -= (s.z / r) * 1.1;
      }
      const l = hypot(fx, fz) || 1;
      b.tx = s.x + (fx / l) * 20;
      b.tz = s.z + (fz / l) * 20;
      b.prey = -1;
      if (fear > 0.75 && this.rnd() < b.wit * 0.5) b.hurry = true;
      return;
    }
    if (b.tired <= 0) {
      let best = 24;
      let prey = -1;
      for (const o of this.shepherds) {
        if (o === s || o.away > 0 || o.safe > 0 || !bigger(n, o.flock.length * 1.1)) continue;
        // A handful of sheep is not worth a chase.
        if (o.flock.length < n * 0.12) continue;
        const d = hypot(o.x - s.x, o.z - s.z) + (o === this.me ? 5 : 0);
        if (d < best) [best, prey] = [d, o.i];
      }
      if (prey >= 0) {
        if (b.prey !== prey) b.prey = prey;
        const o = this.shepherds[prey]!;
        b.tx = o.x + o.vx * 0.7 * b.wit;
        b.tz = o.z + o.vz * 0.7 * b.wit;
        if (best < reach(n) + 7 && this.rnd() < b.wit * 0.22) b.hurry = true;
        if (this.rnd() < 0.12) {
          b.tired = 5 + this.rnd() * 6;
          b.prey = -1;
        }
        return;
      }
    }
    b.prey = -1;
    // A rival rests too: it does not comb the field like a machine.
    if (this.rnd() < 0.3 - b.wit * 0.2) {
      b.tx = s.x + (this.rnd() - 0.5) * 4;
      b.tz = s.z + (this.rnd() - 0.5) * 4;
      b.think = 0.8 + this.rnd() * 1.2;
      return;
    }
    for (const g of this.gifts)
      if (g.here && hypot(g.x - s.x, g.z - s.z) < 16) {
        b.tx = g.x;
        b.tz = g.z;
        return;
      }
    let best = Infinity;
    for (const o of this.sheep) {
      if (o.owner !== STRAY) continue;
      const d = hypot(o.x - s.x, o.z - s.z) * (o.king ? 0.45 : 1);
      if (d >= best) continue;
      // Not under the nose of a bigger one.
      let risky = false;
      for (const r of this.shepherds)
        if (
          r !== s &&
          bigger(r.flock.length, n) &&
          hypot(o.x - r.x, o.z - r.z) < reach(r.flock.length) + 8
        )
          risky = true;
      if (risky) continue;
      best = d;
      b.tx = o.x;
      b.tz = o.z;
    }
    if (best === Infinity) {
      b.tx = (this.rnd() - 0.5) * 80;
      b.tz = (this.rnd() - 0.5) * 80;
    }
  }
}
