import {
  ACESFilmicToneMapping,
  AnimationMixer,
  Color,
  DirectionalLight,
  DoubleSide,
  DynamicDrawUsage,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  LoopOnce,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshStandardMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PlaneGeometry,
  Quaternion,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  Vector3,
  WebGLRenderer,
  type AnimationAction,
  type Material,
} from "three";
import { bent, heightAt, lakeAt, makeLake, makeLand, makeSky, shared, tinted } from "./land";
import { loadModels, type ModelName, type Models } from "./models";
import { PLACES, placeAt, type PlaceKey } from "./places";
import {
  LANE,
  Run,
  random,
  type Move,
  type Obstacle,
  type ObstacleKind,
  type PowerKind,
  type RunEvent,
} from "./rules";
import { makeSound } from "./sound";

export type Result = { score: number; metres: number; coins: number; seconds: number };
export type Hud = Result & { power: Run["power"] };
export type GameEvents = {
  /** Every frame of a run; the object is the same one, do not keep it. */
  hud(h: Hud): void;
  place(key: PlaceKey): void;
  over(r: Result): void;
  /** The page was left, the window lost the focus or the browser lost the picture. */
  paused(): void;
};

const ZERO = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);
const tmp = {
  m: new Matrix4(),
  q: new Quaternion(),
  p: new Vector3(),
  s: new Vector3(),
  c: new Color(),
};

/** Many copies of one model; a slot is used again when its copy is behind. */
class Flock {
  readonly mesh: InstancedMesh;
  private next = 0;
  constructor(
    models: Models,
    name: ModelName,
    material: Material,
    readonly size: number,
    shadow: boolean,
  ) {
    this.mesh = new InstancedMesh(models.geometry[name], material, size);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = shadow;
    this.mesh.frustumCulled = false;
    this.clear();
  }
  clear() {
    for (let i = 0; i < this.size; i++) this.mesh.setMatrixAt(i, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  set(i: number, x: number, y: number, z: number, turn = 0, scale = 1, lean = 0) {
    tmp.q.setFromAxisAngle(UP, turn);
    if (lean) tmp.q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), lean));
    this.mesh.setMatrixAt(i, tmp.m.compose(tmp.p.set(x, y, z), tmp.q, tmp.s.setScalar(scale)));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  hide(i: number) {
    this.mesh.setMatrixAt(i, ZERO);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
  put(x: number, y: number, z: number, turn = 0, scale = 1) {
    this.set(this.next, x, y, z, turn, scale);
    this.next = (this.next + 1) % this.size;
  }
}

/** What grows and stands beside the trail: how often (metres), how far from it, in which places. */
const SCENERY: {
  model: ModelName;
  every: number;
  from: number;
  to: number;
  size: [number, number];
  n: number;
  share: Record<PlaceKey, number>;
  face?: boolean;
}[] = [
  {
    model: "spruce_a",
    every: 3.4,
    from: 9,
    to: 44,
    size: [0.8, 1.35],
    n: 70,
    share: { jailoo: 0.8, issykKul: 0.25, sonKul: 0, pass: 0.75 },
  },
  {
    model: "spruce_b",
    every: 4,
    from: 7.5,
    to: 36,
    size: [0.8, 1.4],
    n: 60,
    share: { jailoo: 0.75, issykKul: 0.3, sonKul: 0, pass: 0.7 },
  },
  {
    model: "yurt",
    every: 34,
    from: 9.5,
    to: 17,
    size: [0.95, 1.15],
    n: 8,
    share: { jailoo: 0.75, issykKul: 0.55, sonKul: 1, pass: 0.15 },
    face: true,
  },
  {
    model: "rock_a",
    every: 9,
    from: 5.8,
    to: 30,
    size: [0.5, 1.5],
    n: 26,
    share: { jailoo: 0.5, issykKul: 0.6, sonKul: 0.5, pass: 1 },
  },
  {
    model: "rock_b",
    every: 13,
    from: 6,
    to: 34,
    size: [0.6, 1.9],
    n: 18,
    share: { jailoo: 0.4, issykKul: 0.5, sonKul: 0.5, pass: 1 },
  },
  {
    model: "balbal",
    every: 95,
    from: 5.7,
    to: 7,
    size: [1, 1.25],
    n: 4,
    share: { jailoo: 0.8, issykKul: 0.6, sonKul: 1, pass: 0.3 },
    face: true,
  },
  {
    model: "sheep",
    every: 16,
    from: 6.5,
    to: 20,
    size: [0.8, 1],
    n: 16,
    share: { jailoo: 1, issykKul: 0.4, sonKul: 0.9, pass: 0 },
  },
  {
    model: "tuft",
    every: 0.85,
    from: 4.3,
    to: 17,
    size: [0.7, 1.7],
    n: 230,
    share: { jailoo: 1, issykKul: 0.8, sonKul: 0.9, pass: 0.12 },
  },
  {
    model: "flower_red",
    every: 5,
    from: 4.6,
    to: 15,
    size: [0.9, 1.5],
    n: 40,
    share: { jailoo: 1, issykKul: 0.5, sonKul: 0.2, pass: 0 },
  },
  {
    model: "flower_yellow",
    every: 5,
    from: 4.6,
    to: 15,
    size: [0.9, 1.5],
    n: 40,
    share: { jailoo: 1, issykKul: 0.8, sonKul: 0.4, pass: 0 },
  },
  {
    model: "flower_violet",
    every: 6,
    from: 4.6,
    to: 15,
    size: [0.9, 1.5],
    n: 34,
    share: { jailoo: 0.9, issykKul: 0.3, sonKul: 1, pass: 0 },
  },
];
const VIEW = 200;

export class JailooGame {
  run = new Run(1);
  state: "loading" | "ready" | "running" | "paused" | "falling" | "over" = "loading";

  private renderer: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(55, 1, 0.1, 900);
  /** Moves towards the camera; what stands on the track keeps its place in it. */
  private world = new Group();
  private sun = new DirectionalLight("#fff", 2.6);
  private air = new HemisphereLight("#fff", "#888", 1.4);
  private land = makeLand();
  private lake = makeLake();
  private sky = makeSky();
  private horizon = new Group();
  private clouds: Mesh[] = [];
  private paint = bent(
    new MeshLambertMaterial({ vertexColors: true, side: DoubleSide }),
    "paint",
    tinted,
  );
  private gold = bent(
    new MeshStandardMaterial({
      vertexColors: true,
      metalness: 0.25,
      roughness: 0.32,
      emissive: "#8a5200",
      emissiveIntensity: 0.55,
    }),
    "gold",
  );
  private models!: Models;
  private rider = new Group();
  private mixer!: AnimationMixer;
  private acts!: Record<"gallop" | "jump" | "duck" | "idle" | "fall", AnimationAction>;
  private act: AnimationAction | null = null;
  private things = new Map<ObstacleKind, Flock>();
  private taken = new Map<Obstacle, { flock: Flock; slot: number; blown: number }>();
  private coins!: Flock;
  private scenery: { flock: Flock; rule: (typeof SCENERY)[number]; next: number }[] = [];
  private pickups = new Map<PowerKind, Mesh>();
  private halo!: Mesh;
  private shield!: Mesh;
  private eagle = new Group();
  private wings: Mesh[] = [];
  private dust!: InstancedMesh;
  private motes: {
    p: Vector3;
    v: Vector3;
    life: number;
    full: number;
    size: number;
    color: Color;
  }[] = [];
  private flakes!: InstancedMesh;
  private flakeAt: Vector3[] = [];
  private sound = makeSound();
  private rnd = random(5);
  private raf = 0;
  private last = 0;
  private rest = 0;
  private clock = 0;
  private intro = 0;
  private turnBack = 1;
  private shake = 0;
  private fallen = 0;
  private stride = 0;
  private place = 0;
  private look = { lake: 0, night: 0, snow: 0 };
  private slow = { ms: 16, frames: 0, scale: 1, before: 0, done: false };
  private gone = false;
  private hud: Hud = { score: 0, metres: 0, coins: 0, seconds: 0, power: {} };
  private stop: (() => void)[] = [];

  constructor(
    private canvas: HTMLCanvasElement,
    private on: GameEvents,
    private calm = false,
  ) {
    this.renderer = new WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.outputColorSpace = SRGBColorSpace;
    this.renderer.toneMapping = ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = PCFShadowMap;
  }

  async load(url: string) {
    this.models = await loadModels(url, this.paint);
    // The page was left meanwhile: nothing may begin after dispose().
    if (this.gone) return;
    this.build();
    this.restartWorld(1);
    this.settle(PLACES[0]!.palette, 1);
    this.resize();
    const seen = new ResizeObserver(() => this.resize());
    seen.observe(this.canvas.parentElement ?? this.canvas);
    // Told even in a pause: «3, 2, 1» must not end while nobody looks.
    const away = () => (this.state === "paused" ? this.on.paused() : this.pause());
    const hidden = () => document.hidden && away();
    const back = () => this.redraw();
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("blur", away);
    this.canvas.addEventListener("webglcontextlost", away);
    this.canvas.addEventListener("webglcontextrestored", back);
    this.stop.push(
      () => seen.disconnect(),
      () => document.removeEventListener("visibilitychange", hidden),
      () => window.removeEventListener("blur", away),
      () => this.canvas.removeEventListener("webglcontextlost", away),
      () => this.canvas.removeEventListener("webglcontextrestored", back),
    );
    this.state = "ready";
    this.play("idle", 0);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  /* ---------------- What the page calls ---------------- */

  start(seed: number) {
    if (this.state === "loading") return;
    const again = this.state !== "ready";
    this.restartWorld(seed);
    this.state = "running";
    this.sound.wake();
    this.intro = again ? 1 : 0;
    this.play("gallop", 0.25);
    this.on.place(PLACES[0]!.key);
  }

  move(m: Move) {
    if (this.state !== "running") return;
    this.tell(this.run.move(m));
  }

  pause() {
    if (this.state !== "running") return;
    this.state = "paused";
    this.on.paused();
  }

  resume() {
    if (this.state !== "paused") return;
    this.state = "running";
    this.last = performance.now();
  }

  /** What a run that is left before its end has gathered. */
  unfinished(): Result | null {
    const on = this.state === "running" || this.state === "paused" || this.state === "falling";
    return on && this.run.score > 0 ? this.result() : null;
  }

  private result(): Result {
    const { score, distance, coins, time } = this.run;
    return { score, metres: Math.floor(distance), coins, seconds: time };
  }

  setSound(v: boolean) {
    this.sound.set(v);
  }

  dispose() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.stop) f();
    this.sound.dispose();
    this.scene.traverse((o) => (o as Mesh).geometry?.dispose());
    this.renderer.dispose();
  }

  /* ---------------- The scene ---------------- */

  private build() {
    const { scene, models } = this;
    scene.add(
      this.sky.mesh,
      this.horizon,
      this.land.mesh,
      this.lake,
      this.world,
      this.rider,
      this.air,
      this.sun,
      this.sun.target,
    );
    scene.fog = new Fog("#fff", 55, 190);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, {
      left: -10,
      right: 10,
      top: 16,
      bottom: -14,
      near: 1,
      far: 60,
    });
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.05;
    this.sun.position.set(-11, 20, 3);
    this.sun.target.position.set(0, 0, -7);

    // The mountains of the horizon do not come closer.
    const far = new MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false });
    far.name = "far";
    const ridge = (name: ModelName, x: number, y: number, z: number, k: number, turn: number) => {
      const m = new Mesh(models.geometry[name], far);
      m.position.set(x, y, z);
      m.scale.setScalar(k);
      m.rotation.y = turn;
      this.horizon.add(m);
    };
    ridge("ridge_far", -20, -46, -330, 2.5, 0.06);
    ridge("ridge_far_b", 205, -46, -300, 2.3, -0.5);
    ridge("ridge_far_b", -235, -46, -290, 2.4, 0.55);
    ridge("ridge_far", 120, -44, -350, 2.1, 3.3);
    const white = new MeshLambertMaterial({
      vertexColors: true,
      fog: false,
      emissive: "#ffffff",
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.95,
    });
    white.name = "cloud";
    for (let i = 0; i < 7; i++) {
      const c = new Mesh(models.geometry[i % 2 ? "cloud_a" : "cloud_b"], white);
      c.position.set(-190 + i * 64 + (i % 3) * 14, 50 + ((i * 37) % 46), -270 + ((i * 53) % 60));
      c.scale.setScalar(4.2 + (i % 3) * 1.5);
      this.clouds.push(c);
      this.horizon.add(c);
    }

    const flock = (name: ModelName, n: number, shadow = true, material: Material = this.paint) => {
      const f = new Flock(models, name, material, n, shadow);
      f.mesh.receiveShadow = false;
      this.world.add(f.mesh);
      return f;
    };
    for (const kind of ["boulder", "fence", "ford", "sheep", "gate", "cart"] as const)
      this.things.set(kind, flock(kind, 16));
    this.coins = flock("coin", 130, true, this.gold);
    for (const rule of SCENERY) {
      const small = rule.model === "tuft" || rule.model.startsWith("flower");
      this.scenery.push({ flock: flock(rule.model, rule.n, !small), rule, next: 0 });
    }

    // The water of the fords.
    const water = new PlaneGeometry(LANE - 0.1, 1.5);
    water.rotateX(-Math.PI / 2);
    this.fordWater = new InstancedMesh(
      water,
      bent(
        new MeshLambertMaterial({ color: "#4fb7d3", emissive: "#1b6f8c", emissiveIntensity: 0.35 }),
        "ford",
      ),
      16,
    );
    this.fordWater.frustumCulled = false;
    this.world.add(this.fordWater);

    const glow = bent(
      new MeshBasicMaterial({
        color: "#fff1b0",
        transparent: true,
        opacity: 0.75,
        side: DoubleSide,
        depthWrite: false,
      }),
      "halo",
    );
    this.halo = new Mesh(new RingGeometry(0.72, 0.82, 36), glow);
    this.world.add(this.halo);
    for (const kind of ["tumar", "kymyz", "eagle"] as const) {
      const m = new Mesh(models.geometry[kind], this.paint);
      if (kind === "eagle")
        m.add(
          new Mesh(models.geometry.wing_l, this.paint),
          new Mesh(models.geometry.wing_r, this.paint),
        );
      m.visible = false;
      this.pickups.set(kind, m);
      this.world.add(m);
    }

    const body = new Mesh(models.geometry.eagle, this.paint);
    this.wings = [
      new Mesh(models.geometry.wing_l, this.paint),
      new Mesh(models.geometry.wing_r, this.paint),
    ];
    this.wings[0]!.position.set(0.09, 0.05, -0.06);
    this.wings[1]!.position.set(-0.09, 0.05, -0.06);
    for (const m of [body, ...this.wings]) m.castShadow = true;
    this.eagle.add(body, ...this.wings);
    this.eagle.scale.setScalar(1.25);
    this.eagle.visible = false;
    this.scene.add(this.eagle);

    this.shield = new Mesh(
      new IcosahedronGeometry(1.95, 3),
      new MeshBasicMaterial({
        color: "#5fe0d8",
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      }),
    );
    this.shield.visible = false;
    this.scene.add(this.shield);

    this.dust = new InstancedMesh(
      new IcosahedronGeometry(1, 0),
      new MeshLambertMaterial({ transparent: true, opacity: 0.85 }),
      90,
    );
    this.dust.frustumCulled = false;
    this.dust.setColorAt(0, new Color("#fff"));
    this.scene.add(this.dust);
    this.flakes = new InstancedMesh(
      new IcosahedronGeometry(0.045, 0),
      new MeshBasicMaterial({ color: "#ffffff" }),
      220,
    );
    this.flakes.frustumCulled = false;
    for (let i = 0; i < 220; i++)
      this.flakeAt.push(
        new Vector3((this.rnd() - 0.5) * 26, this.rnd() * 13, -this.rnd() * 34 + 5),
      );
    this.scene.add(this.flakes);

    this.rider.add(models.rider);
    this.mixer = new AnimationMixer(models.rider);
    const act = (name: string) => this.mixer.clipAction(models.clips.find((c) => c.name === name)!);
    this.acts = {
      gallop: act("gallop"),
      jump: act("jump"),
      duck: act("duck"),
      idle: act("idle"),
      fall: act("fall"),
    };
    for (const k of ["jump", "fall"] as const) {
      this.acts[k].setLoop(LoopOnce, 1);
      this.acts[k].clampWhenFinished = true;
    }
  }
  private fordWater!: InstancedMesh;

  private restartWorld(seed: number) {
    this.run = new Run(seed);
    this.rnd = random(seed ^ 0x5bd1e995);
    for (const f of this.things.values()) f.clear();
    this.coins.clear();
    for (let i = 0; i < 16; i++) this.fordWater.setMatrixAt(i, ZERO);
    this.fordWater.instanceMatrix.needsUpdate = true;
    this.taken.clear();
    for (const s of this.scenery) {
      s.flock.clear();
      s.next = -12;
    }
    this.motes.length = 0;
    this.place = 0;
    this.fallen = 0;
    this.shake = 0;
    this.rest = 0;
    this.grow();
  }

  /** What stands beside the trail up to the edge of the view. */
  private grow() {
    for (const s of this.scenery) {
      const { rule } = s;
      while (s.next < this.run.distance + VIEW) {
        const at = s.next;
        s.next += rule.every * (0.6 + this.rnd() * 0.8);
        if (this.rnd() > rule.share[PLACES[placeAt(Math.max(0, at))]!.key]) continue;
        const left = this.rnd() < 0.5;
        const x = (left ? -1 : 1) * (rule.from + (rule.to - rule.from) * this.rnd() ** 1.5);
        if (x > 6.5 && lakeAt(Math.max(0, at)) > 0.02) continue;
        const size = rule.size[0] + (rule.size[1] - rule.size[0]) * this.rnd();
        const turn = rule.face
          ? (left ? 0.75 : -0.75) + (this.rnd() - 0.5) * 0.5
          : this.rnd() * 6.3;
        s.flock.put(x, heightAt(x, Math.max(0, at)) - 0.05, -at, turn, size);
      }
    }
  }

  private play(name: keyof JailooGame["acts"], fade = 0.12) {
    const next = this.acts[name];
    if (this.act === next && name !== "jump") return;
    next.reset().setEffectiveWeight(1);
    if (this.act && this.act !== next) next.crossFadeFrom(this.act, fade, false);
    next.play();
    this.act = next;
  }

  private puff(n: number, x: number, y: number, z: number, color: string, power = 1, size = 0.16) {
    for (let i = 0; i < n && this.motes.length < 90; i++) {
      const full = 0.35 + Math.random() * 0.4;
      this.motes.push({
        p: new Vector3(x + (Math.random() - 0.5) * 0.5, y, z + (Math.random() - 0.5) * 0.5),
        v: new Vector3(
          (Math.random() - 0.5) * 3.4 * power,
          (0.8 + Math.random() * 2.2) * power,
          (1 + Math.random() * 3) * power,
        ),
        life: full,
        full,
        size: size * (0.6 + Math.random() * 0.8),
        color: new Color(color),
      });
    }
  }

  private tell(events: RunEvent[]) {
    const { run, sound } = this;
    const earth = `#${this.land.colors.uPath.value.getHexString()}`;
    for (const e of events) {
      if (e.type === "coin") {
        sound.coin();
        this.puff(3, e.x, e.y + 0.3, -0.4, "#ffd75a", 0.9, 0.07);
      } else if (e.type === "power") {
        sound.power();
        this.puff(
          16,
          run.x,
          run.y + 1.6,
          0,
          e.kind === "tumar" ? "#5fe0d8" : e.kind === "kymyz" ? "#fff6df" : "#e5b25a",
          1.5,
          0.12,
        );
      } else if (e.type === "saved" || e.type === "over") {
        const t = this.taken.get(e.obstacle);
        if (t && e.obstacle.kind !== "ford") t.blown = 0.0001;
        this.puff(26, run.x, 0.9, -1, e.obstacle.kind === "ford" ? "#bfeaf5" : earth, 2, 0.2);
        this.shake = this.calm ? 0 : 1;
        if (e.type === "saved") sound.saved();
        else {
          sound.over();
          this.state = "falling";
          this.fallen = 0;
          if (e.obstacle.kind !== "ford" && t) t.blown = 0;
          this.play("fall", 0.08);
        }
      } else if (e.type === "jump") {
        sound.jump();
        this.acts.jump.timeScale = 0.95;
        this.play("jump", 0.06);
        this.puff(6, run.x, 0.1, 0.6, earth);
      } else if (e.type === "land") {
        sound.land();
        this.puff(10, run.x, 0.1, 0.1, earth, 1.1);
        if (!run.ducking) this.play("gallop", 0.1);
      } else if (e.type === "duck") {
        sound.duck();
        this.play("duck", 0.08);
      } else if (e.type === "turn") sound.turn();
    }
  }

  /* ---------------- A frame ---------------- */

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    const passed = (now - this.last) / 1000;
    const dt = Math.min(0.1, passed);
    this.last = now;
    if (this.state === "paused") return;
    this.pace(Math.min(1, passed));
    this.advance(dt);
    this.draw(dt);
  };

  /**
   * Fewer points on a slow phone, in two steps; the second takes the shadows too.
   * If they gave nothing, the browser itself goes at 30 frames a second (an
   * iPhone saving its battery) and the full picture comes back.
   */
  private pace(passed: number) {
    const s = this.slow;
    s.ms += (passed * 1000 - s.ms) * 0.05;
    if (s.done || ++s.frames < 90) return;
    s.frames = 0;
    if (s.ms <= 23) return;
    if (s.scale > 0.65) {
      s.before ||= s.ms;
      s.scale *= 0.8;
    } else {
      s.done = true;
      if (s.ms < s.before * 0.85) return;
      s.scale = 1;
    }
    this.sun.castShadow = s.scale > 0.65;
    this.resize();
  }

  /** The rules go by small equal steps, whatever the screen does. */
  private advance(dt: number) {
    this.clock += dt;
    if (this.state !== "running") return;
    const STEP = 1 / 120;
    this.rest += dt;
    while (this.rest >= STEP && this.state === "running") {
      this.rest -= STEP;
      this.tell(this.run.step(STEP));
    }
    const { run, hud } = this;
    if (this.state === "running" && run.grounded) {
      if (run.ducking) this.play("duck");
      else if (this.act !== this.acts.gallop) this.play("gallop", 0.12);
    }
    hud.score = run.score;
    hud.metres = Math.floor(run.distance);
    hud.coins = run.coins;
    hud.seconds = run.time;
    hud.power = run.power;
    this.on.hud(hud);
    const place = placeAt(run.distance);
    if (place !== this.place) {
      this.place = place;
      this.on.place(PLACES[place]!.key);
    }
  }

  private settle(to: (typeof PLACES)[number]["palette"], k: number) {
    const mix = (c: Color, hex: string) => c.lerp(tmp.c.set(hex), k);
    mix(this.sky.uniforms.uTop.value, to.skyTop);
    mix(this.sky.uniforms.uLow.value, to.skyLow);
    mix(this.sky.uniforms.uSun.value, to.light);
    mix((this.scene.fog as Fog).color, to.skyLow);
    mix(this.land.colors.uGrassA.value, to.grassA);
    mix(this.land.colors.uGrassB.value, to.grassB);
    mix(this.land.colors.uPath.value, to.path);
    mix(this.sun.color, to.light);
    mix(this.air.color, to.sky);
    mix(this.air.groundColor, to.ground);
    mix(shared.uTint.value, to.tint);
    this.sun.intensity += (to.sun - this.sun.intensity) * k;
    this.air.intensity += (to.fill - this.air.intensity) * k;
    this.look.night += (to.night - this.look.night) * k;
    this.look.snow += (to.snow - this.look.snow) * k;
    this.sky.uniforms.uNight.value = this.look.night;
    for (const o of this.horizon.children) {
      const m = (o as Mesh).material as MeshLambertMaterial;
      // Far things take the colour of the air.
      if (m.name === "far")
        m.color.copy(tmp.c.set(to.ridge)).lerp(this.sky.uniforms.uLow.value, 0.12);
      else m.opacity = 0.95 - 0.75 * this.look.night;
    }
  }

  private draw(dt: number) {
    const { run, rider, camera } = this;
    const dist = run.distance;
    const moving = this.state === "running";
    shared.uDist.value = dist;
    shared.uTime.value = this.clock;
    shared.uTurn.value = Math.sin(dist * 0.0032) * 0.00042;
    this.world.position.z = dist;
    this.land.update(dist);
    this.settle(PLACES[placeAt(dist)]!.palette, 1 - Math.exp(-dt * 1.1));
    this.grow();
    this.obstacles(dt);

    // The coins turn together; those the eagle calls fly.
    const list = run.coinsAhead;
    const near = Math.min(this.coins.size, list.length);
    this.coins.mesh.count = near;
    for (let i = 0; i < near; i++) {
      const c = list[i]!;
      if (c.taken) this.coins.hide(i);
      else
        this.coins.set(
          i,
          c.x,
          c.y + 0.25 + Math.sin(this.clock * 3 + c.at) * 0.06,
          -c.at,
          this.clock * 3.2 + c.at * 0.18,
        );
    }
    this.halo.visible = false;
    for (const m of this.pickups.values()) m.visible = false;
    const p = run.powers.find((q) => !q.taken && q.at > dist - 5);
    if (p) {
      const m = this.pickups.get(p.kind)!;
      m.visible = this.halo.visible = true;
      m.position.set(p.lane * LANE, 1.5 + Math.sin(this.clock * 2.6) * 0.14, -p.at);
      m.rotation.set(p.kind === "kymyz" ? 0.35 : 0, this.clock * 1.8, 0);
      m.scale.setScalar(1.35);
      this.halo.position.copy(m.position);
      this.halo.scale.setScalar(1.15 + Math.sin(this.clock * 5) * 0.08);
    }

    // The rider: faces us before the start, then turns to the track.
    const back = this.state === "ready" ? 1 : 0;
    this.turnBack += (back - this.turnBack) * (1 - Math.exp(-dt * 6));
    const lean = MathUtils.clamp((run.lane * LANE - run.x) / LANE, -1, 1);
    rider.position.set(run.x, run.y, 0);
    rider.rotation.set(0, -lean * 0.34 + this.turnBack * 2.45, 0);
    rider.rotation.z = -lean * 0.16;
    this.acts.gallop.timeScale = 0.72 + run.speed * 0.021;
    this.acts.duck.timeScale = this.acts.gallop.timeScale;
    this.mixer.update(dt);

    if (moving && run.grounded) {
      const before = this.stride;
      this.stride = (this.stride + dt * 2 * this.acts.gallop.timeScale) % 1;
      const beat = (at: number) =>
        (before < at && this.stride >= at) || (this.stride < before && at < this.stride);
      if (beat(0.1)) this.sound.hoof(true);
      if (beat(0.28)) this.sound.hoof(false);
      if (beat(0.46)) this.sound.hoof(true);
      if (beat(0.1) || beat(0.46))
        this.puff(2, run.x, 0.1, 0.7, `#${this.land.colors.uPath.value.getHexString()}`, 0.8, 0.13);
    }

    // The powers that are on.
    const flap = this.clock * 7;
    this.eagle.visible = run.power.eagle !== undefined && this.state !== "ready";
    if (this.eagle.visible) {
      this.eagle.position.set(
        run.x * 0.85 + Math.sin(this.clock * 1.4) * 0.5,
        run.y * 0.5 + 4.1 + Math.sin(this.clock * 2.2) * 0.18,
        -1.2,
      );
      this.wings[0]!.rotation.z = Math.sin(flap) * 0.55 + 0.1;
      this.wings[1]!.rotation.z = -Math.sin(flap) * 0.55 - 0.1;
    }
    const on = run.power.tumar !== undefined;
    this.shield.visible = (on || run.untouchable) && this.state !== "ready";
    this.shield.position.set(run.x, run.y + 1.5, 0);
    (this.shield.material as MeshBasicMaterial).opacity = on
      ? 0.15 + Math.sin(this.clock * 4) * 0.04
      : Math.sin(this.clock * 30) > 0
        ? 0.28
        : 0.04;
    this.shield.scale.setScalar(on ? 1 : 1.1);

    this.particles(dt, moving ? run.speed : 0);

    for (const c of this.clouds) {
      c.position.x += dt * 1.3;
      if (c.position.x > 260) c.position.x = -260;
    }
    this.horizon.position.x = -run.x * 0.5 + Math.sin(dist * 0.0009) * 26;

    // The camera.
    if (this.state !== "ready") this.intro = Math.min(1, this.intro + dt / 1.1);
    const k = this.state === "ready" ? 0 : this.intro * this.intro * (3 - 2 * this.intro);
    const tall = MathUtils.clamp((1.25 - camera.aspect) / 0.8, 0, 1);
    const fast = (run.speed - 14) / 19;
    const px = MathUtils.lerp(0.55 - (1 - tall) * 1.05, run.x * 0.62, k);
    const py = MathUtils.lerp(2.1, 4.55 + tall * 1.15 + run.y * 0.25, k);
    const pz = MathUtils.lerp(5.9 + tall * 4.6, 7.3 + tall * 2.0, k);
    if (this.state === "falling") {
      this.fallen += dt;
      if (this.fallen > 1.15) {
        this.state = "over";
        this.on.over(this.result());
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.4);
    const sh = this.shake * this.shake * 0.28;
    camera.position.set(
      px + Math.sin(this.clock * 61) * sh,
      py + Math.cos(this.clock * 47) * sh,
      pz,
    );
    camera.lookAt(
      MathUtils.lerp(-(1 - tall) * 1.15, run.x * 0.5, k),
      MathUtils.lerp(1.6 - tall * 0.72, 1.9 + run.y * 0.12, k),
      MathUtils.lerp(0, -6.5, k),
    );
    camera.fov = MathUtils.lerp(44, 56 + fast * 9 + tall * 6, k);
    camera.updateProjectionMatrix();
    this.renderer.render(this.scene, camera);
  }

  private obstacles(dt: number) {
    const { run } = this;
    const seen = new Set(run.obstacles);
    for (const [o, t] of this.taken) {
      if (seen.has(o)) continue;
      t.flock.hide(t.slot);
      if (o.kind === "ford") this.water(t.slot, null);
      this.taken.delete(o);
    }
    for (const o of run.obstacles) {
      let t = this.taken.get(o);
      if (!t) {
        const flock = this.things.get(o.kind)!;
        const busy = new Set(
          [...this.taken.values()].filter((q) => q.flock === flock).map((q) => q.slot),
        );
        let slot = 0;
        while (busy.has(slot)) slot++;
        if (slot >= flock.size) continue;
        t = { flock, slot, blown: 0 };
        this.taken.set(o, t);
        const turn =
          o.kind === "sheep"
            ? o.at % 2 > 1
              ? 1.45
              : -1.6
            : o.kind === "boulder"
              ? (o.at % 1) - 0.5
              : 0;
        flock.set(slot, o.lane * LANE, 0, -o.at, turn);
        if (o.kind === "ford") this.water(slot, o);
      }
      if (t.blown > 0) {
        // Thrown out of the way by the tumar.
        t.blown += dt;
        const b = t.blown;
        t.flock.set(
          t.slot,
          o.lane * LANE + b * 7,
          Math.max(-3, b * 11 - b * b * 16),
          -o.at - b * 16,
          b * 5,
          1,
          -b * 6,
        );
      }
    }
  }

  private water(slot: number, o: Obstacle | null) {
    this.fordWater.setMatrixAt(slot, o ? tmp.m.makeTranslation(o.lane * LANE, 0.06, -o.at) : ZERO);
    this.fordWater.instanceMatrix.needsUpdate = true;
  }

  private particles(dt: number, speed: number) {
    const list = this.motes;
    for (let i = list.length - 1; i >= 0; i--) {
      const q = list[i]!;
      q.life -= dt;
      if (q.life <= 0) {
        list.splice(i, 1);
        continue;
      }
      q.v.y -= 5 * dt;
      q.p.addScaledVector(q.v, dt);
      q.p.z += speed * dt * 0.55;
    }
    tmp.q.identity();
    for (let i = 0; i < 90; i++) {
      const q = list[i];
      if (!q) this.dust.setMatrixAt(i, ZERO);
      else {
        this.dust.setMatrixAt(
          i,
          tmp.m.compose(
            q.p,
            tmp.q,
            tmp.s.setScalar(q.size * Math.sin((Math.PI * q.life) / q.full) * 1.3),
          ),
        );
        this.dust.setColorAt(i, q.color);
      }
    }
    this.dust.instanceMatrix.needsUpdate = true;
    if (this.dust.instanceColor) this.dust.instanceColor.needsUpdate = true;

    this.flakes.visible = this.look.snow > 0.03;
    if (!this.flakes.visible) return;
    for (let i = 0; i < this.flakeAt.length; i++) {
      const f = this.flakeAt[i]!;
      f.y -= dt * (1.6 + (i % 5) * 0.25);
      f.x += Math.sin(this.clock + i) * dt * 0.5;
      f.z += speed * dt * 0.8;
      if (f.y < 0) f.y += 13;
      if (f.z > 7) f.z -= 36;
      this.flakes.setMatrixAt(
        i,
        i < this.flakeAt.length * this.look.snow ? tmp.m.makeTranslation(f.x, f.y, f.z) : ZERO,
      );
    }
    this.flakes.instanceMatrix.needsUpdate = true;
  }

  private resize() {
    const box = (this.canvas.parentElement ?? this.canvas).getBoundingClientRect();
    if (!box.width || !box.height) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2) * this.slow.scale);
    this.renderer.setSize(box.width, box.height, false);
    this.camera.aspect = box.width / box.height;
    this.camera.updateProjectionMatrix();
    this.redraw();
  }

  /** A new size clears the picture, and in a pause no frame would draw it again. */
  private redraw() {
    if (this.state === "paused") this.draw(0);
  }
}
