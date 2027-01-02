import {
  AdditiveBlending,
  AnimationMixer,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Fog,
  Group,
  HemisphereLight,
  IcosahedronGeometry,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  RingGeometry,
  Vector2,
  Vector3,
  type AnimationAction,
  type AnimationClip,
  type BufferGeometry,
  type IUniform,
  type Material,
  type Object3D,
} from "three";
import { makeSky } from "../engine/land";
import { dress, loadModels, type Look, type ModelName } from "../engine/models";
import { random } from "../engine/rules";
import { Stage } from "../engine/stage";
import {
  bigger,
  FIELD,
  GROVES,
  LAKE,
  NOBODY,
  Otara,
  reach,
  ROCKS,
  SHEEP_MAX,
  STRAY,
  YURTS,
  type OtaraEvent,
  type Shepherd,
} from "./rules";

export type RivalKey = "bakyt" | "aigul" | "asan" | "apendi" | "aldar" | "gulnara" | "nurlan";
export type Who = "me" | RivalKey;
export type OtaraResult = {
  score: number;
  sheep: number;
  best: number;
  place: number;
  taken: number;
  seconds: number;
  why: "sunset" | "lost";
  by: Who | null;
};
export type OtaraHud = {
  sheep: number;
  score: number;
  place: number;
  day: number;
  dashWait: number;
  kymyz: number;
  dog: number;
  safe: number;
  rank: { who: Who; n: number }[];
};
export type OtaraEvents = {
  /** Every frame; the object is the same one, do not keep it. */
  hud(h: OtaraHud): void;
  tell(e: OtaraEvent, who: Who | null): void;
  over(r: OtaraResult): void;
  paused(): void;
};
/** The words that hang over the field. */
export type OtaraTexts = { names: Record<RivalKey, string>; stole: string; robbed: string };

/** In the order of the shepherds of the rules; the first is Kochkor. */
const PEOPLE: { who: Who; mark: string; look?: Look }[] = [
  { who: "me", mark: "#12b5ab" },
  { who: "bakyt", mark: "#e23b2e", look: wear("#c2402f", "#4b2f22", "kalpak") },
  { who: "aigul", mark: "#9a55d6", look: wear("#7d49b5", "#d9d2c8", "elechek") },
  { who: "asan", mark: "#2f6be0", look: wear("#2f5fb0", "#8d8f93", "kalpak", true) },
  { who: "apendi", mark: "#ff8a1f", look: wear("#dd8322", "#7a6a58", "kalpak", true) },
  { who: "aldar", mark: "#23242c", look: wear("#2d2f3a", "#b07a3c", "kalpak") },
  { who: "gulnara", mark: "#f04f9c", look: wear("#d94a8c", "#8a4526", "elechek") },
  { who: "nurlan", mark: "#f2cf1d", look: wear("#d8b41e", "#26201f", "kalpak") },
];

function wear(chapan: string, horse: string, hat: "kalpak" | "elechek", beard = false): Look {
  const dark = `#${new Color(horse).multiplyScalar(0.72).getHexString()}`;
  return (m) => {
    if (m === "beard") return beard ? undefined : null;
    if (m.startsWith("kalpak")) return hat === "kalpak" ? undefined : null;
    if (m.startsWith("elechek") || m === "braid_long") return hat === "elechek" ? undefined : null;
    if (m === "chapan") return chapan;
    if (m === "coat") return horse;
    if (m === "coat_dark") return dark;
    return undefined;
  };
}

/** The colours of the day: from a red sunrise to a violet dusk. */
type Hour = {
  at: number;
  top: string;
  low: string;
  light: string;
  sky: string;
  ground: string;
  a: string;
  b: string;
  sun: number;
  fill: number;
};
const HOURS: Hour[] = [
  {
    at: 0,
    top: "#5f9fe0",
    low: "#ffd9b5",
    light: "#ffd3a0",
    sky: "#ffe3cc",
    ground: "#8f9a58",
    a: "#72ae44",
    b: "#9fcb55",
    sun: 2.5,
    fill: 1.25,
  },
  {
    at: 0.16,
    top: "#1d84d8",
    low: "#cfeef5",
    light: "#fff0cf",
    sky: "#cfeaff",
    ground: "#8ea654",
    a: "#76b641",
    b: "#a0cd55",
    sun: 2.7,
    fill: 1.5,
  },
  {
    at: 0.66,
    top: "#1f7fd2",
    low: "#dcf0ea",
    light: "#fff0cf",
    sky: "#cfeaff",
    ground: "#8ea654",
    a: "#7ab441",
    b: "#a8cc55",
    sun: 2.7,
    fill: 1.45,
  },
  {
    at: 0.86,
    top: "#3a69ae",
    low: "#ffb26b",
    light: "#ffb066",
    sky: "#ffdcc0",
    ground: "#8f8a4a",
    a: "#79a448",
    b: "#a8b850",
    sun: 2.3,
    fill: 1.25,
  },
  {
    at: 1,
    top: "#1a2250",
    low: "#d06a88",
    light: "#ffa48c",
    sky: "#b9bdf0",
    ground: "#5c7480",
    a: "#5f9468",
    b: "#84ab72",
    sun: 1.5,
    fill: 1.5,
  },
];

/** Trodden ways between the yurts and the water. */
const TRAILS = [
  [36, -25, -12, 10],
  [-50, -34, -30, 4],
  [14, 58, -16, 27],
  [38, -22, 16, 58],
] as const;

const ZERO = new Matrix4().makeScale(0, 0, 0);
const UP = new Vector3(0, 1, 0);
const SIDE = new Vector3(1, 0, 0);
const tmp = {
  m: new Matrix4(),
  q: new Quaternion(),
  lean: new Quaternion(),
  p: new Vector3(),
  s: new Vector3(),
  c: new Color(),
  v: new Vector3(),
};
const WOOLS = [
  "#ffffff",
  "#ffffff",
  "#f6ead6",
  "#fff7ea",
  "#ffffff",
  "#e9dcc4",
  "#8b6a52",
  "#4a403c",
];

/** The pasture is flat where one rides; hills stand round it. */
function heightAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  const k = MathUtils.smoothstep(r, FIELD + 3, FIELD + 60);
  const wave = 8 + 4 * Math.sin(x * 0.06 + 1) + 4 * Math.sin(z * 0.05 - x * 0.02);
  return k * wave * 1.5;
}

/** Many copies of one model, written anew each frame. */
class Crowd {
  readonly mesh: InstancedMesh;
  n = 0;
  constructor(
    g: BufferGeometry,
    material: Material,
    readonly size: number,
    shadow: boolean,
  ) {
    this.mesh = new InstancedMesh(g, material, size);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.castShadow = shadow;
    this.mesh.frustumCulled = false;
    for (let i = 0; i < size; i++) this.mesh.setMatrixAt(i, ZERO);
  }
  add(x: number, y: number, z: number, turn: number, scale = 1, lean = 0, color?: Color) {
    if (this.n >= this.size) return;
    tmp.q.setFromAxisAngle(UP, turn);
    if (lean) tmp.q.multiply(tmp.lean.setFromAxisAngle(SIDE, lean));
    this.mesh.setMatrixAt(this.n, tmp.m.compose(tmp.p.set(x, y, z), tmp.q, tmp.s.setScalar(scale)));
    if (color) this.mesh.setColorAt(this.n, color);
    this.n++;
  }
  put(m: Matrix4) {
    this.mesh.setMatrixAt(this.n++, m);
  }
  done() {
    this.mesh.count = this.n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.n = 0;
  }
}

type Figure = {
  group: Group;
  mixer: AnimationMixer;
  gallop: AnimationAction;
  idle: AnimationAction;
  ring: Mesh<RingGeometry, MeshBasicMaterial>;
  color: Color;
  label: HTMLElement | null;
  name: HTMLElement | null;
  count: HTMLElement | null;
  say: number;
};

export class OtaraGame extends Stage {
  run = new Otara(1);

  private air = new HemisphereLight("#fff", "#888", 1.4);
  private sky = makeSky();
  private horizon = new Group();
  private ridges!: MeshLambertMaterial;
  private grass = {
    uTime: { value: 0 } as IUniform<number>,
    uA: { value: new Color() } as IUniform<Color>,
    uB: { value: new Color() } as IUniform<Color>,
  };
  private water = { uTime: { value: 0 } as IUniform<number>, uSky: { value: new Color() } };
  /** What stands still, and the part of the field it was last laid out for. */
  private stills: { crowd: Crowd; at: Matrix4[]; low: boolean }[] = [];
  private laid = { x0: 0, x1: 0, z0: 0, z1: 0 };
  private paint = new MeshLambertMaterial({ vertexColors: true, side: DoubleSide });
  private ewes!: Crowd;
  private kings!: Crowd;
  private marks!: Crowd;
  private wolves!: Crowd;
  private dogs!: Crowd;
  private bowls!: Crowd;
  private halos!: Crowd;
  private dust!: Crowd;
  private motes: { p: Vector3; v: Vector3; life: number; full: number; size: number; c: Color }[] =
    [];
  private beam!: Mesh<CylinderGeometry, MeshBasicMaterial>;
  private lamps: Mesh<PlaneGeometry, MeshBasicMaterial>[] = [];
  private figures: Figure[] = [];
  private arrows: { king: HTMLElement; wolf: HTMLElement } | null = null;
  private wools = WOOLS.map((c) => new Color(c));
  private white = new Color("#ffffff");
  private gold = new Color("#ffd94a");
  private red = new Color("#ff2f1f");
  private ray = new Raycaster();
  private view = { x0: -60, x1: 60, z0: -60, z1: 60 };
  private intro = 0;
  private far = 30;
  private shake = 0;
  private bleat = 0;
  private step = 0;
  private rest = 0;
  private ended = 0;
  /** The day is over, its card comes in `wait` seconds. */
  private wait = 0;
  private end: OtaraResult | null = null;
  private hud: OtaraHud = {
    sheep: 0,
    score: 0,
    place: 8,
    day: 0,
    dashWait: 0,
    kymyz: 0,
    dog: 0,
    safe: 0,
    rank: [],
  };

  constructor(
    canvas: HTMLCanvasElement,
    /** Names and arrows over the picture go here. */
    private over: HTMLElement,
    private on: OtaraEvents,
    private texts: OtaraTexts,
    private calm = false,
  ) {
    super(canvas, () => on.paused());
  }

  async load(common: string, own: string) {
    const [a, b] = await Promise.all([loadModels(common), loadModels(own)]);
    // The page was left meanwhile: nothing may begin after dispose().
    if (this.gone) return;
    const geometry = { ...a.geometry, ...b.geometry };
    this.build(geometry);
    PEOPLE.forEach((p, i) => this.figure(i, p.look ? b.rider : a.rider, p.look ? b : a));
    this.reset(1);
    this.light(0);
    this.open();
  }

  /* ---------------- What the page calls ---------------- */

  start(seed: number) {
    if (this.state === "loading") return;
    this.intro = this.state === "ready" ? 0 : 1;
    this.reset(seed);
    this.state = "running";
    this.sound.wake();
  }
  /** On the pause too: keys let go meanwhile lead nowhere after it. */
  steer(x: number, z: number) {
    if (this.state === "running" || this.state === "paused") this.run.steer(x, z);
  }
  dash() {
    if (this.state === "running") this.run.dash();
  }
  /** What a day that is left before its end has gathered. */
  unfinished(): OtaraResult | null {
    if (this.state === "falling") return this.end;
    const on = this.state === "running" || this.state === "paused";
    return on && this.run.points > 0 ? this.result("lost", null) : null;
  }
  override dispose() {
    super.dispose();
    this.over.replaceChildren();
  }

  private result(why: "sunset" | "lost", by: Who | null): OtaraResult {
    const { points, me, place, taken, time } = this.run;
    return {
      score: points,
      sheep: me.flock.length,
      best: me.best,
      place,
      taken,
      seconds: time,
      why,
      by,
    };
  }

  private reset(seed: number) {
    this.run = new Otara(seed);
    this.rest = 0;
    this.ended = 0;
    this.shake = 0;
    this.motes = [];
    for (const f of this.figures) f.say = 0;
  }

  /* ---------------- The scene ---------------- */

  private build(models: Record<ModelName, BufferGeometry>) {
    const { scene } = this;
    scene.add(this.sky.mesh, this.horizon, this.air, this.sun, this.sun.target);
    scene.fog = new Fog("#fff", 60, 260);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.normalBias = 0.06;
    scene.add(this.meadow(), this.lake());

    const far = new MeshLambertMaterial({ vertexColors: true, flatShading: true, fog: false });
    this.ridges = far;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.2;
      const m = new Mesh(models[i % 2 ? "ridge_far" : "ridge_far_b"], far);
      m.position.set(Math.cos(a) * 300, -52, Math.sin(a) * 300);
      m.scale.setScalar(2.4 + (i % 3) * 0.35);
      m.rotation.y = -a + Math.PI / 2;
      this.horizon.add(m);
    }
    const white = new MeshLambertMaterial({
      vertexColors: true,
      fog: false,
      emissive: "#ffffff",
      emissiveIntensity: 0.22,
    });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2 + 0.7;
      const c = new Mesh(models[i % 2 ? "cloud_a" : "cloud_b"], white);
      c.position.set(Math.cos(a) * 250, 72 + ((i * 37) % 40), Math.sin(a) * 250);
      c.rotation.y = -a + Math.PI / 2;
      c.scale.setScalar(5 + (i % 3) * 1.6);
      this.horizon.add(c);
    }

    this.plant(models);
    const crowd = (name: ModelName, n: number, shadow = true, m: Material = this.paint) => {
      const c = new Crowd(models[name], m, n, shadow);
      scene.add(c.mesh);
      return c;
    };
    this.ewes = crowd("ewe", SHEEP_MAX);
    this.kings = crowd("kochkor", 12);
    // The paint of the owner: a little out of the wool, so it needs no shadow.
    this.marks = crowd("mark", SHEEP_MAX, false);
    this.wolves = crowd("wolf", 8);
    this.dogs = crowd("taigan", 12);
    this.bowls = crowd("kymyz", 4);
    const glow = new MeshBasicMaterial({
      transparent: true,
      opacity: 0.75,
      side: DoubleSide,
      depthWrite: false,
    });
    const halo = new RingGeometry(1.5, 1.75, 40).rotateX(-Math.PI / 2);
    this.halos = new Crowd(halo, glow, 16, false);
    this.dust = new Crowd(
      new IcosahedronGeometry(1, 0),
      new MeshLambertMaterial({ transparent: true, opacity: 0.85 }),
      170,
      false,
    );
    this.beam = new Mesh(
      new CylinderGeometry(1.5, 1.9, 26, 24, 1, true).translate(0, 13, 0),
      new MeshBasicMaterial({
        color: "#fff0b0",
        transparent: true,
        opacity: 0.35,
        side: DoubleSide,
        depthWrite: false,
        blending: AdditiveBlending,
        alphaMap: fade(),
      }),
    );
    scene.add(this.halos.mesh, this.dust.mesh, this.beam);

    const arrow = (kind: string) => {
      const el = document.createElement("i");
      el.className = `otara-arrow otara-arrow-${kind}`;
      this.over.append(el);
      return el;
    };
    this.over.replaceChildren();
    this.arrows = { king: arrow("king"), wolf: arrow("wolf") };
  }

  private meadow() {
    const g = new PlaneGeometry(520, 520, 130, 130).rotateX(-Math.PI / 2);
    const p = g.attributes["position"]!;
    for (let i = 0; i < p.count; i++) p.setY(i, heightAt(p.getX(i), p.getZ(i)));
    g.computeVertexNormals();
    const m = new MeshLambertMaterial();
    const camps = YURTS.map((y) => `camp(p, vec2(${y.x.toFixed(1)}, ${y.z.toFixed(1)}))`);
    const trails = TRAILS.map(
      ([a, b, c, d]) => `trail(p, vec2(${a}.0, ${b}.0), vec2(${c}.0, ${d}.0))`,
    );
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.grass);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vAt;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position.xz;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          /* glsl */ `#include <common>
          uniform vec3 uA; uniform vec3 uB; uniform float uTime; varying vec2 vAt;
          float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
          float value(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
          }
          float trail(vec2 p, vec2 a, vec2 b) {
            p += vec2(value(p * 0.09), value(p.yx * 0.09 + 5.0)) * 9.0 - 4.5;
            vec2 d = b - a; float t = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0);
            return 1.0 - smoothstep(0.5, 1.9, distance(p, a + d * t) + value(p * 1.1) * 0.9);
          }
          float camp(vec2 p, vec2 c) { return 1.0 - smoothstep(4.2, 7.5, distance(p, c) + value(p * 0.9) * 2.0); }`,
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `#include <color_fragment>
          {
            vec2 p = vAt;
            float big = value(p * 0.045 + 7.0);
            float mid = value(p * 0.17 + 3.0);
            float fine = value(p * 1.6);
            vec3 c = mix(uA, uB, smoothstep(0.25, 0.8, big * 0.62 + mid * 0.38));
            c *= 0.93 + 0.13 * step(0.5, value(p * 0.5 + 11.0)) * mid + 0.08 * fine;
            vec3 earth = vec3(0.56, 0.42, 0.25) * (0.9 + 0.2 * fine);
            float bare = ${camps.join(" + ")};
            float shore = distance(p, vec2(${LAKE.x.toFixed(1)}, ${LAKE.z.toFixed(1)})) + value(p * 0.6) * 1.4;
            bare += 1.0 - smoothstep(${(LAKE.r + 0.8).toFixed(1)}, ${(LAKE.r + 3.4).toFixed(1)}, shore);
            bare += 0.75 * max(max(${trails[0]}, ${trails[1]}), max(${trails[2]}, ${trails[3]}));
            c = mix(c, earth, clamp(bare, 0.0, 1.0) * 0.72);
            // The shadows of clouds go over the pasture.
            float cloud = value(p * 0.021 + uTime * vec2(0.016, 0.009)) * 0.7 + value(p * 0.06 + uTime * vec2(0.03, 0.02)) * 0.3;
            diffuseColor.rgb = c * (1.0 - 0.24 * smoothstep(0.52, 0.66, cloud));
          }`,
        );
    };
    const mesh = new Mesh(g, m);
    mesh.receiveShadow = true;
    return mesh;
  }

  private lake() {
    const m = new MeshLambertMaterial();
    m.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.water);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 vAt;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position.xz;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform float uTime; uniform vec3 uSky; varying vec2 vAt;",
        )
        .replace(
          "#include <color_fragment>",
          /* glsl */ `#include <color_fragment>
          {
            float r = length(vAt) / ${LAKE.r.toFixed(1)};
            vec3 c = mix(vec3(0.02, 0.27, 0.42), vec3(0.10, 0.52, 0.60), smoothstep(0.35, 1.0, r));
            c = mix(c, uSky, 0.22);
            float w = sin(vAt.x * 1.7 + uTime * 1.1) * sin(vAt.y * 2.1 - uTime * 0.9 + sin(vAt.x * 0.7));
            c += smoothstep(0.82, 0.97, w) * 0.28;
            float foam = smoothstep(0.045, 0.0, abs(r - 0.955 - 0.018 * sin(uTime * 0.9 + atan(vAt.y, vAt.x) * 5.0)));
            diffuseColor.rgb = mix(c, vec3(0.93, 0.98, 0.98), foam * 0.8);
          }`,
        );
    };
    const mesh = new Mesh(new CircleGeometry(LAKE.r, 64).rotateX(-Math.PI / 2), m);
    mesh.position.set(LAKE.x, 0.05, LAKE.z);
    mesh.receiveShadow = true;
    return mesh;
  }

  /** What stands still: the forest round the field, grass, flowers, yurts, stones. */
  private plant(models: Record<ModelName, BufferGeometry>) {
    const rnd = random(21);
    const still = (name: ModelName, n: number, shadow: boolean, at: (i: number) => number[]) => {
      const crowd = new Crowd(models[name], this.paint, n, shadow);
      const all: Matrix4[] = [];
      for (let i = 0; i < n; i++) {
        const [x = 0, z = 0, turn = 0, size = 1] = at(i);
        tmp.q.setFromAxisAngle(UP, turn);
        all.push(
          new Matrix4().compose(tmp.p.set(x, heightAt(x, z), z), tmp.q, tmp.s.setScalar(size)),
        );
      }
      crowd.mesh.receiveShadow = shadow;
      this.stills.push({ crowd, at: all, low: !shadow });
      this.scene.add(crowd.mesh);
    };
    const round = (from: number, to: number) => {
      const a = rnd() * Math.PI * 2;
      const r = from + rnd() * (to - from);
      return [Math.cos(a) * r, Math.sin(a) * r, rnd() * 6, 0.85 + rnd() * 0.6];
    };
    const dry = () => {
      for (;;) {
        const a = rnd() * Math.PI * 2;
        const r = Math.sqrt(rnd()) * (FIELD + 6);
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r + 2) continue;
        if ([...YURTS, ...GROVES].some((y) => Math.hypot(x - y.x, z - y.z) < y.r + 1.5)) continue;
        return [x, z, rnd() * 6, 1.3 + rnd() * 1.3];
      }
    };
    still("spruce_a", 170, true, () => round(FIELD + 4, FIELD + 62));
    still("spruce_b", 130, true, () => round(FIELD + 2.5, FIELD + 50));
    still("spruce_a", GROVES.length * 4, true, (i) => {
      const g = GROVES[i >> 2]!;
      const a = i * 1.57 + (i >> 2);
      const r = i % 4 ? g.r * 0.62 : 0;
      return [g.x + Math.cos(a) * r, g.z + Math.sin(a) * r, i, 0.62 + rnd() * 0.3];
    });
    still("rock_a", 34, true, () => round(FIELD + 2, FIELD + 34));
    still("tuft", 1100, false, dry);
    still("flower_red", 230, false, dry);
    still("flower_yellow", 230, false, dry);
    still("flower_violet", 190, false, dry);
    still("yurt", YURTS.length, true, (i) => {
      const y = YURTS[i]!;
      // The door looks to the middle of the pasture.
      return [y.x, y.z, Math.atan2(-y.x, -y.z), 1];
    });
    still("rock_b", ROCKS.length, true, (i) => {
      const r = ROCKS[i]!;
      return [r.x, r.z, i * 1.7, r.r * 1.05];
    });
    still("balbal", 3, true, (i) => {
      const r = ROCKS[i * 2]!;
      return [r.x + r.r + 0.5, r.z + 1, Math.atan2(-r.x, -r.z), 1.25];
    });
    const warm = new MeshBasicMaterial({
      map: glowMap(),
      color: "#ffb04a",
      blending: AdditiveBlending,
      transparent: true,
      depthWrite: false,
      opacity: 0,
    });
    for (const y of YURTS) {
      // A pool of light on the grass by the door.
      const s = new Mesh(new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), warm);
      const k = 1 - (y.r + 0.6) / Math.hypot(y.x, y.z);
      s.position.set(y.x * k, 0.12, y.z * k);
      s.scale.setScalar(13);
      this.lamps.push(s);
      this.scene.add(s);
    }
  }

  private figure(i: number, rider: Object3D, from: { clips: AnimationClip[] }) {
    const p = PEOPLE[i]!;
    const body = dress(rider, this.paint, p.look);
    const group = new Group();
    group.add(body);
    this.scene.add(group);
    const mixer = new AnimationMixer(body);
    const clip = (name: string) => mixer.clipAction(from.clips.find((c) => c.name === name)!);
    const gallop = clip("gallop");
    const idle = clip("idle");
    gallop.play();
    idle.play();
    const ring = new Mesh(
      new RingGeometry(0.975, 1, 96).rotateX(-Math.PI / 2),
      new MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      }),
    );
    ring.position.y = 0.09;
    this.scene.add(ring);
    let label: HTMLElement | null = null;
    let name: HTMLElement | null = null;
    let count: HTMLElement | null = null;
    if (p.who !== "me") {
      label = document.createElement("div");
      label.className = "otara-label";
      name = document.createElement("span");
      count = document.createElement("b");
      label.style.setProperty("--own", p.mark);
      label.append(name, count);
      this.over.append(label);
    }
    this.figures.push({
      group,
      mixer,
      gallop,
      idle,
      ring,
      color: new Color(p.mark),
      label,
      name,
      count,
      say: 0,
    });
  }

  /* ---------------- A frame ---------------- */

  protected advance(dt: number) {
    if (this.state === "over") {
      this.ended += dt;
      return;
    }
    if (this.state === "falling") {
      // The end is seen before the card covers it, and the hand leaves «Чү!».
      this.settle(dt);
      this.wait -= dt;
      if (this.wait <= 0) {
        this.state = "over";
        this.on.over(this.end!);
      }
      return;
    }
    if (this.state !== "running") return;
    this.intro = Math.min(1, this.intro + dt / 1.5);
    const STEP = 1 / 60;
    this.rest += dt;
    while (this.rest >= STEP && this.state === "running") {
      this.rest -= STEP;
      this.run.step(STEP);
      for (const e of this.run.events) this.tell(e);
      this.run.events.length = 0;
    }
    const { run, hud } = this;
    const { me } = run;
    hud.sheep = me.flock.length;
    hud.score = run.points;
    hud.place = run.place;
    hud.day = run.day;
    hud.dashWait = me.dashWait;
    hud.kymyz = me.kymyz;
    hud.dog = me.dog;
    hud.safe = me.safe;
    hud.rank = run.ranking().map((s) => ({ who: PEOPLE[s.i]!.who, n: s.flock.length }));
    this.on.hud(hud);
  }

  /** The day is over: whoever was on the way comes to a stand. */
  private settle(dt: number) {
    const { shepherds, sheep } = this.run;
    const k = Math.exp(-dt * 4);
    for (const all of [shepherds, sheep])
      for (const a of all) {
        a.vx *= k;
        a.vz *= k;
        a.x += a.vx * dt;
        a.z += a.vz * dt;
      }
  }

  private tell(e: OtaraEvent) {
    const { sound, run } = this;
    const { me } = run;
    let who: Who | null = null;
    switch (e.type) {
      case "join":
        sound.coin();
        if (this.clock > this.bleat) {
          this.bleat = this.clock + 0.9;
          sound.baa();
        }
        this.puff(e.x, e.z, 3, this.white, 2);
        break;
      case "steal": {
        who = PEOPLE[e.from]!.who;
        sound.coin();
        const f = this.figures[e.from]!;
        if (f.say < this.clock - 3) f.say = this.clock + 1.6;
        f.label?.style.setProperty("--say", JSON.stringify(this.texts.robbed));
        const s = run.shepherds[e.from]!;
        this.puff((s.x + me.x) / 2, (s.z + me.z) / 2, 2, f.color, 3);
        break;
      }
      case "lost": {
        who = PEOPLE[e.to]!.who;
        sound.hoof(true);
        const f = this.figures[e.to]!;
        if (f.say < this.clock - 3) f.say = this.clock + 1.6;
        f.label?.style.setProperty("--say", JSON.stringify(this.texts.stole));
        this.shake = Math.max(this.shake, 0.25);
        break;
      }
      case "bite":
        sound.saved();
        sound.baa(0.09);
        this.shake = 0.7;
        this.puff(e.x, e.z, 14, this.white, 5);
        break;
      case "scared":
        sound.power();
        this.puff(e.x, e.z, 10, tmp.c.set("#d8c79a"), 4);
        break;
      case "hunted":
      case "dusk":
        sound.howl();
        break;
      case "taigan":
        sound.bark();
        break;
      case "kymyz":
      case "king":
        sound.power();
        break;
      case "kingTaken":
        who = PEOPLE[e.by]!.who;
        if (who === "me") sound.power();
        break;
      case "dash":
        sound.jump();
        this.puff(me.x, me.z, 16, tmp.c.set("#cdb684"), 4);
        break;
      case "over": {
        who = e.by < 0 ? null : PEOPLE[e.by]!.who;
        if (e.why === "sunset") sound.power();
        else sound.over();
        this.state = "falling";
        this.wait = 1.3;
        this.end = this.result(e.why, who);
        break;
      }
    }
    this.on.tell(e, who);
  }

  private puff(x: number, z: number, n: number, color: Color, speed: number) {
    if (this.calm) n = Math.ceil(n / 4);
    for (let i = 0; i < n && this.motes.length < this.dust.size; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = speed * (0.4 + Math.random() * 0.8);
      const full = 0.45 + Math.random() * 0.4;
      this.motes.push({
        p: new Vector3(x, 0.4 + Math.random() * 0.6, z),
        v: new Vector3(Math.cos(a) * v, 1.6 + Math.random() * 2, Math.sin(a) * v),
        life: full,
        full,
        size: 0.16 + Math.random() * 0.2,
        c: color.clone(),
      });
    }
  }

  /** The light of an hour, 0…1 of the day. */
  private light(day: number) {
    let i = HOURS.findIndex((h) => h.at >= day);
    if (i < 1) i = 1;
    const a = HOURS[i - 1]!;
    const b = HOURS[i]!;
    const k = MathUtils.clamp((day - a.at) / (b.at - a.at), 0, 1);
    const mix = (c: Color, x: string, y: string) => c.set(x).lerp(tmp.c.set(y), k);
    mix(this.sky.uniforms.uTop.value, a.top, b.top);
    mix(this.sky.uniforms.uLow.value, a.low, b.low);
    mix(this.sky.uniforms.uSun.value, a.light, b.light);
    mix((this.scene.fog as Fog).color, a.low, b.low);
    mix(this.grass.uA.value, a.a, b.a);
    mix(this.grass.uB.value, a.b, b.b);
    mix(this.sun.color, a.light, b.light);
    mix(this.air.color, a.sky, b.sky);
    mix(this.air.groundColor, a.ground, b.ground);
    this.water.uSky.value.copy(this.sky.uniforms.uLow.value);
    // Far things take the colour of the air.
    this.ridges.emissive.copy(this.sky.uniforms.uLow.value).multiplyScalar(0.42);
    this.ridges.color.setScalar(0.62);
    this.sun.intensity = MathUtils.lerp(a.sun, b.sun, k);
    this.air.intensity = MathUtils.lerp(a.fill, b.fill, k);
    this.sky.uniforms.uNight.value = MathUtils.smoothstep(day, 0.93, 1) * 0.8;
    const lamp = MathUtils.smoothstep(day, 0.78, 0.95);
    for (const s of this.lamps) s.material.opacity = lamp * 0.85;
  }

  protected draw(dt: number) {
    const { run, camera } = this;
    const { me } = run;
    this.water.uTime.value = this.grass.uTime.value = this.clock;
    const day = this.state === "ready" ? 0.1 : run.day;
    this.light(day);
    this.look(dt, day);
    this.lay();
    this.riders(dt);
    this.flocks();
    this.beasts();
    this.motesFly(dt);

    // The king's light stands over it until somebody has it.
    const king = run.sheep.find((s) => s.king && s.owner === STRAY);
    this.beam.visible = !!king;
    if (king) {
      this.beam.position.set(king.x, 0, king.z);
      this.beam.material.opacity = 0.34 + 0.1 * Math.sin(this.clock * 3);
    }
    this.point(this.arrows?.king, king);
    let wolf: { x: number; z: number } | undefined;
    for (const w of run.wolves) if (w.state === "hunt" && w.prey === 0) wolf = w;
    this.point(this.arrows?.wolf, wolf);
    this.sky.mesh.position.set(me.x, 0, me.z);
    this.horizon.position.set(me.x * 0.6, 0, me.z * 0.6);
    this.renderer.render(this.scene, camera);
  }

  /** The camera: beside the shepherd at the start, then over the flock, higher as it grows. */
  private look(dt: number, day: number) {
    const { camera, run } = this;
    const { me } = run;
    const t = this.intro * this.intro * (3 - 2 * this.intro);
    const tall = camera.aspect < 0.8;
    const fov = tall ? 56 : 44;
    const half = Math.tan(MathUtils.degToRad(fov / 2));
    const r = reach(me.flock.length);
    const wide = (r * 2 + (tall ? 15 : 26)) / (2 * half * camera.aspect);
    const high = (r * 2 + (tall ? 20 : 17)) / (2 * half * 0.9);
    const want = Math.max(wide, high);
    this.far += (want - this.far) * (dt ? 1 - Math.exp(-dt * 1.2) : 0);
    const pitch = MathUtils.degToRad(tall ? 58 : 52);
    const at = tmp.v.set(me.x + me.vx * 0.22, 0.6, me.z + me.vz * 0.22);
    const end = new Vector3(
      at.x,
      at.y + Math.sin(pitch) * this.far,
      at.z + Math.cos(pitch) * this.far,
    );
    // Beside the shepherd: the card of the start stands to the left, or below on a phone.
    const spin = this.calm ? 0 : Math.sin(this.clock * 0.16) * 0.14;
    const front = me.turn + 0.55 + spin;
    const near = tall ? 9.4 : 8.2;
    const begin = new Vector3(me.x + Math.sin(front) * near, 2.5, me.z + Math.cos(front) * near);
    const side = tall ? 0 : 2.2;
    const face = new Vector3(
      me.x - Math.cos(front) * side,
      tall ? 0.7 : 1.9,
      me.z + Math.sin(front) * side,
    );
    camera.position.lerpVectors(begin, end, t);
    camera.fov = MathUtils.lerp(tall ? 52 : 40, fov, t);
    camera.updateProjectionMatrix();
    camera.lookAt(face.lerp(at, t));
    if (this.shake > 0 && !this.calm) {
      this.shake = Math.max(0, this.shake - dt * 2);
      camera.position.x += Math.sin(this.clock * 71) * this.shake * 0.35;
      camera.position.y += Math.sin(this.clock * 57) * this.shake * 0.25;
    }
    camera.updateMatrixWorld();
    const fog = this.scene.fog as Fog;
    fog.near = MathUtils.lerp(70, this.far * 1.7, t);
    fog.far = MathUtils.lerp(300, this.far * 1.7 + 170, t);

    // What of the ground is seen.
    const v = this.view;
    v.x0 = v.z0 = Infinity;
    v.x1 = v.z1 = -Infinity;
    for (const [x, y] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      this.ray.setFromCamera(new Vector2(x, y), camera);
      const { origin, direction } = this.ray.ray;
      const l = direction.y < -0.05 ? Math.min(150, -origin.y / direction.y) : 150;
      const gx = origin.x + direction.x * l;
      const gz = origin.z + direction.z * l;
      v.x0 = Math.min(v.x0, gx);
      v.x1 = Math.max(v.x1, gx);
      v.z0 = Math.min(v.z0, gz);
      v.z1 = Math.max(v.z1, gz);
    }

    // The sun goes from the east to the west; its shadows are long at both ends.
    const a = Math.PI * (0.1 + 0.8 * day);
    const rise = Math.sin(a) * 1.25 + 0.12;
    const size = Math.min(75, Math.max(14, Math.max(v.x1 - v.x0, v.z1 - v.z0) / 2));
    const cx = MathUtils.lerp(me.x, (v.x0 + v.x1) / 2, t);
    const cz = MathUtils.lerp(me.z, (v.z0 + v.z1) / 2, t);
    const box = this.sun.shadow.camera;
    if (Math.abs(box.right - size) > size * 0.06) {
      Object.assign(box, { left: -size, right: size, top: size, bottom: -size, near: 1, far: 260 });
      box.updateProjectionMatrix();
    }
    this.sun.target.position.set(cx, 0, cz);
    this.sun.position
      .set(Math.cos(a), rise, 0.42)
      .normalize()
      .multiplyScalar(120)
      .add(this.sun.target.position);
    this.sun.target.updateMatrixWorld();
  }

  /** Only what is near the picture is drawn: a phone need not know of the far side of the field. */
  private lay() {
    const { view: v, laid: l } = this;
    const far = Math.max(
      Math.abs(v.x0 - l.x0),
      Math.abs(v.x1 - l.x1),
      Math.abs(v.z0 - l.z0),
      Math.abs(v.z1 - l.z1),
    );
    if (far < 4) return;
    Object.assign(l, v);
    const eye = this.camera.position;
    for (const { crowd, at, low } of this.stills) {
      for (const m of at) {
        const x = m.elements[12]!;
        const z = m.elements[14]!;
        // The long shadows of the evening come from afar; a flower at the very lens is a blot.
        if (!this.seen(x, z, low ? 5 : 18)) continue;
        if (low && Math.hypot(x - eye.x, z - eye.z) < 4.6 && eye.y < 6) continue;
        crowd.put(m);
      }
      crowd.done();
    }
  }

  private seen(x: number, z: number, room: number) {
    const v = this.view;
    return x > v.x0 - room && x < v.x1 + room && z > v.z0 - room && z < v.z1 + room;
  }

  private riders(dt: number) {
    const { run, figures } = this;
    const mine = run.me.flock.length;
    const box = this.canvas.getBoundingClientRect();
    run.shepherds.forEach((s, i) => {
      const f = figures[i]!;
      const n = s.flock.length;
      const r = reach(n);
      const here = s.away <= 0 && this.seen(s.x, s.z, r + 3);
      f.group.visible = here && !(i === 0 && this.run.over === "lost" && !n && this.ended > 9);
      f.ring.visible = here && this.intro > 0.5;
      if (here) {
        const v = Math.hypot(s.vx, s.vz);
        f.group.position.set(s.x, 0, s.z);
        // The models look to −Z.
        f.group.rotation.y = s.turn + Math.PI;
        const go = MathUtils.clamp(v / 4, 0, 1);
        f.gallop.setEffectiveWeight(go);
        f.idle.setEffectiveWeight(1 - go);
        f.gallop.setEffectiveTimeScale(0.55 + v * 0.085);
        f.mixer.update(dt);
        const safe = s.safe > 0 && i > 0;
        const m = f.ring.material;
        if (i === 0) m.color.copy(f.color);
        else if (!safe && bigger(n, mine)) m.color.set("#ff3b2f");
        else if (!safe && bigger(mine, n)) m.color.set("#ffe066");
        else m.color.set("#ffffff");
        m.opacity = s.safe > 0 ? 0.35 + 0.3 * Math.sin(this.clock * 9) : i === 0 ? 0.75 : 0.6;
        f.ring.position.set(s.x, 0.09, s.z);
        f.ring.scale.setScalar(r + 0.4);
        if (v > 5 && Math.random() < dt * (s.dash > 0 ? 60 : 14) && this.state === "running")
          this.puff(s.x, s.z, 1, tmp.c.set("#cdb684"), 1);
      }
      if (i === 0 && this.state === "running") {
        const v = Math.hypot(s.vx, s.vz);
        this.step += dt * v * 0.42;
        if (this.step > 1 && v > 2) {
          this.step %= 1;
          this.sound.hoof(Math.random() < 0.3);
        }
      }
      if (!f.label || !f.name || !f.count) return;
      const p = tmp.v.set(s.x, 4.1, s.z).project(this.camera);
      const shown =
        here &&
        this.state !== "ready" &&
        this.intro > 0.9 &&
        Math.abs(p.x) < 1.1 &&
        Math.abs(p.y) < 1.1;
      f.label.hidden = !shown;
      if (!shown) return;
      const says = this.clock < f.say;
      f.label.classList.toggle("otara-says", says);
      const kind = s.safe > 0 ? "" : bigger(n, mine) ? "danger" : bigger(mine, n) ? "prey" : "";
      if (f.label.dataset["kind"] !== kind) f.label.dataset["kind"] = kind;
      const name = this.texts.names[PEOPLE[i]!.who as RivalKey];
      if (f.name.textContent !== name) f.name.textContent = name;
      const shownN = String(n);
      if (f.count.textContent !== shownN) f.count.textContent = shownN;
      const x = ((p.x + 1) / 2) * box.width;
      const y = ((1 - p.y) / 2) * box.height;
      f.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    });
  }

  private flocks() {
    const { run, ewes, kings, marks } = this;
    run.sheep.forEach((s, id) => {
      if (s.owner === NOBODY || !this.seen(s.x, s.z, 1.5)) return;
      const moving = Math.hypot(s.vx, s.vz) > 0.5;
      const y = moving ? Math.abs(Math.sin(s.hop)) * 0.2 : 0;
      const lean = moving ? Math.cos(s.hop) * 0.1 : 0;
      const size = s.king ? 1.5 : 0.92 + ((id * 7) % 10) * 0.022;
      // The models look to −Z.
      const turn = s.turn + Math.PI;
      if (s.king) kings.add(s.x, y, s.z, turn, size, lean);
      else ewes.add(s.x, y, s.z, turn, size, lean, this.wools[id % this.wools.length]!);
      if (s.owner >= 0) marks.add(s.x, y, s.z, turn, size, lean, this.figures[s.owner]!.color);
    });
    ewes.done();
    kings.done();
    marks.done();
  }

  private beasts() {
    const { run } = this;
    for (const w of run.wolves) {
      const fast = w.state !== "prowl";
      const k = Math.sin(w.stride * (fast ? 0.85 : 1.6));
      this.wolves.add(
        w.x,
        Math.max(0, k) * (fast ? 0.34 : 0.07),
        w.z,
        w.turn + Math.PI,
        1.28,
        (fast ? 0.16 : 0.04) * k,
      );
      if (w.state === "hunt")
        this.halos.add(w.x, 0.1, w.z, 0, 0.95 + 0.15 * Math.sin(this.clock * 14), 0, this.red);
    }
    for (const g of run.gifts) {
      if (!g.here) continue;
      const bob = 0.35 + 0.15 * Math.sin(this.clock * 3);
      if (g.kind === "kymyz") this.bowls.add(g.x, bob, g.z, this.clock * 1.4, 1.5);
      else this.dogs.add(g.x, 0, g.z, this.clock * 0.9, 1.3);
      this.halos.add(g.x, 0.1, g.z, 0, 1 + 0.12 * Math.sin(this.clock * 4), 0, this.gold);
    }
    // A taigan runs round the flock it keeps.
    for (const s of run.shepherds) if (s.dog > 0 && s.away <= 0) this.guard(s);
    this.wolves.done();
    this.dogs.done();
    this.bowls.done();
    this.halos.done();
  }
  private guard(s: Shepherd) {
    const r = reach(s.flock.length) + 1.7;
    const a = this.clock * (9 / r);
    const k = Math.sin(this.clock * 9);
    this.dogs.add(
      s.x + Math.cos(a) * r,
      Math.max(0, k) * 0.3,
      s.z + Math.sin(a) * r,
      -a + Math.PI,
      1.3,
      k * 0.14,
    );
  }

  private motesFly(dt: number) {
    this.motes = this.motes.filter((m) => (m.life -= dt) > 0);
    for (const m of this.motes) {
      m.v.y -= 7 * dt;
      m.p.addScaledVector(m.v, dt);
      if (m.p.y < 0.1) m.p.y = 0.1;
      this.dust.add(m.p.x, m.p.y, m.p.z, m.life * 4, m.size * (m.life / m.full), 0, m.c);
    }
    this.dust.done();
  }

  /** An arrow at the edge of the picture to what is out of it. */
  private point(el: HTMLElement | undefined, at: { x: number; z: number } | undefined) {
    if (!el) return;
    let show = !!at && this.state === "running" && this.intro >= 1;
    if (at && show) {
      const p = tmp.v.set(at.x, 1, at.z).project(this.camera);
      const behind = p.z > 1;
      const x = behind ? -p.x : p.x;
      const y = behind ? -p.y : p.y;
      if (!behind && Math.abs(x) < 0.94 && Math.abs(y) < 0.94) show = false;
      else {
        const k = 0.84 / Math.max(Math.abs(x), Math.abs(y));
        const a = Math.atan2(-(y * 1) / this.camera.aspect, x);
        el.style.left = `${(x * k + 1) * 50}%`;
        el.style.top = `${(1 - y * k) * 50}%`;
        el.style.setProperty("--turn", `${a}rad`);
      }
    }
    el.hidden = !show;
  }
}

/** White below, nothing above: the light over the king. */
function fade() {
  const c = document.createElement("canvas");
  c.width = 2;
  c.height = 64;
  const d = c.getContext("2d")!;
  const g = d.createLinearGradient(0, 0, 0, 64);
  g.addColorStop(0, "#000");
  g.addColorStop(1, "#fff");
  d.fillStyle = g;
  d.fillRect(0, 0, 2, 64);
  return new CanvasTexture(c);
}
function glowMap() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const d = c.getContext("2d")!;
  const g = d.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,.45)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  d.fillStyle = g;
  d.fillRect(0, 0, 64, 64);
  return new CanvasTexture(c);
}
