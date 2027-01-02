import {
  Color,
  Mesh,
  MeshLambertMaterial,
  PlaneGeometry,
  ShaderMaterial,
  SphereGeometry,
  BackSide,
  type IUniform,
  type Material,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { PLACE_LENGTH, PLACES } from "./places";

/**
 * The land under the rider. The mesh stays with the camera and steps by whole
 * cells, so its points keep to the places of the world; heights and colours
 * come from the distance. `heightAt` is the same formula as in the shader: what
 * stands on the land is put by it.
 */
export const shared = {
  /** Metres passed. */
  uDist: { value: 0 } as IUniform<number>,
  /** The earth is round, and a little to a side. */
  uBend: { value: 0.0011 } as IUniform<number>,
  uTurn: { value: 0 } as IUniform<number>,
  uTime: { value: 0 } as IUniform<number>,
  uTint: { value: new Color("#ffffff") } as IUniform<Color>,
};

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const ROUND = PLACE_LENGTH * PLACES.length;
const LAKE_FROM = PLACE_LENGTH * PLACES.findIndex((p) => p.palette.lake > 0);

/** 0…1: how much of the lake is here, s metres along the track. */
export function lakeAt(s: number) {
  const k = s % ROUND;
  return (
    smooth(LAKE_FROM, LAKE_FROM + 70, k) *
    (1 - smooth(LAKE_FROM + PLACE_LENGTH - 70, LAKE_FROM + PLACE_LENGTH, k))
  );
}

export function heightAt(x: number, s: number) {
  const lake = lakeAt(s);
  const side = Math.abs(x);
  const k = smooth(5.2, 46, side);
  const wave = 3.4 + 2.3 * Math.sin(x * 0.11 + s * 0.043) + 1.9 * Math.sin(s * 0.027 - x * 0.05);
  const small = 0.16 * Math.sin(x * 1.3 + s * 0.7) * smooth(4.4, 8, side);
  const shore = lake * smooth(8, 20, x);
  return (k * wave * 2.1 + small) * (1 - shore) - shore * 2.2;
}

const LAKE = /* glsl */ `
  float lakeAt(float s) {
    float k = mod(s, ${ROUND}.0);
    return smoothstep(${LAKE_FROM}.0, ${LAKE_FROM + 70}.0, k) * (1.0 - smoothstep(${LAKE_FROM + PLACE_LENGTH - 70}.0, ${LAKE_FROM + PLACE_LENGTH}.0, k));
  }`;
const HEIGHT = /* glsl */ `${LAKE}
  float heightAt(float x, float s) {
    float lake = lakeAt(s);
    float side = abs(x);
    float k = smoothstep(5.2, 46.0, side);
    float wave = 3.4 + 2.3 * sin(x * 0.11 + s * 0.043) + 1.9 * sin(s * 0.027 - x * 0.05);
    float small = 0.16 * sin(x * 1.3 + s * 0.7) * smoothstep(4.4, 8.0, side);
    float shore = lake * smoothstep(8.0, 20.0, x);
    return (k * wave * 2.1 + small) * (1.0 - shore) - shore * 2.2;
  }`;

/** Everything bends down with the distance, so the world comes from behind a hill. */
const BEND = /* glsl */ `
  #include <project_vertex>
  {
    float away = max(0.0, -mvPosition.z - 9.0);
    mvPosition.y -= away * away * uBend;
    mvPosition.x += away * away * uTurn;
    gl_Position = projectionMatrix * mvPosition;
  }`;

type Patch = (shader: WebGLProgramParametersWithUniforms) => void;

/** Gives a material the bend, and what else the patch adds. */
export function bent<M extends Material>(material: M, key = "bent", patch?: Patch): M {
  material.onBeforeCompile = (shader) => {
    shader.uniforms["uBend"] = shared.uBend;
    shader.uniforms["uTurn"] = shared.uTurn;
    shader.uniforms["uTint"] = shared.uTint;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uBend;\nuniform float uTurn;")
      .replace("#include <project_vertex>", BEND);
    patch?.(shader);
  };
  material.customProgramCacheKey = () => key;
  return material;
}

/** For the models: the place's own light on them. */
export const tinted: Patch = (shader) => {
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", "#include <common>\nuniform vec3 uTint;")
    .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= uTint;");
};

const CELL = 2.5;
const LENGTH = 230;

export function makeLand() {
  const colors = {
    uGrassA: { value: new Color() },
    uGrassB: { value: new Color() },
    uPath: { value: new Color() },
  };
  const g = new PlaneGeometry(150, LENGTH, 64, LENGTH / CELL);
  g.rotateX(-Math.PI / 2);
  // Closer points near the track, wider away from it.
  const p = g.attributes["position"]!;
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / 75;
    p.setX(i, Math.sign(u) * (Math.abs(u) * 16 + Math.abs(u) ** 3 * 59));
  }
  const m = bent(new MeshLambertMaterial({ flatShading: true }), "land", (shader) => {
    Object.assign(shader.uniforms, colors, { uDist: shared.uDist });
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>\nuniform float uDist;\nvarying vec2 vLand;\nvarying float vLake;\n${HEIGHT}`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vec4 here = modelMatrix * vec4(position, 1.0);
        vLand = vec2(here.x, uDist - here.z);
        transformed.y += heightAt(vLand.x, vLand.y);
        vLake = lakeAt(vLand.y);`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uGrassA; uniform vec3 uGrassB; uniform vec3 uPath;
        varying vec2 vLand; varying float vLake;
        float hash(vec2 p) { p = mod(p, 512.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float value(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
        }`,
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          float side = abs(vLand.x);
          float wide = value(vLand * 0.09), fine = value(vLand * 0.9);
          vec3 grass = mix(uGrassA, uGrassB, smoothstep(0.25, 0.8, wide * 0.75 + fine * 0.25));
          // The trail: three ruts of hoofs, its edge is uneven.
          float edge = 4.15 + (value(vec2(vLand.y * 0.35, sign(vLand.x) * 7.0)) - 0.5) * 1.1 + (fine - 0.5) * 0.5;
          float trail = 1.0 - smoothstep(edge - 0.25, edge + 0.35, side);
          float lane = abs(mod(vLand.x + 1.2, 2.4) - 1.2);
          float rut = (1.0 - smoothstep(0.25, 0.75, lane)) * (0.55 + 0.45 * fine);
          vec3 earth = uPath * (0.90 + 0.14 * fine) * (1.0 - 0.10 * rut);
          // Between the lanes some grass stays: one sees where to ride.
          float tuft = smoothstep(1.02, 1.16, lane) * step(side, 2.4) * smoothstep(0.35, 0.6, value(vLand * vec2(3.0, 0.8)));
          earth = mix(earth, grass * 0.96, tuft * 0.75);
          vec3 sand = mix(uPath, vec3(1.0, 0.92, 0.74), 0.5);
          grass = mix(grass, sand, vLake * smoothstep(7.0, 10.0, vLand.x));
          diffuseColor.rgb = mix(grass, earth, trail);
        }`,
      );
  });
  const mesh = new Mesh(g, m);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    colors,
    update(dist: number) {
      mesh.position.z = -LENGTH / 2 + 14 + (dist % CELL);
    },
  };
}

/** The lake of Issyk-Kul to the right of the trail. */
export function makeLake() {
  const g = new PlaneGeometry(150, LENGTH, 20, 46);
  g.rotateX(-Math.PI / 2);
  const color = { value: new Color("#2b9cc4") };
  const m = bent(
    new MeshLambertMaterial({ color: "#ffffff", transparent: true }),
    "lake",
    (shader) => {
      Object.assign(shader.uniforms, { uDist: shared.uDist, uTime: shared.uTime, uWater: color });
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>\nuniform float uDist;\nvarying vec2 vLand;\nvarying float vLake;${LAKE}`,
        )
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\nvec4 here = modelMatrix * vec4(position, 1.0);\nvLand = vec2(here.x, uDist - here.z);\nvLake = lakeAt(vLand.y);",
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nuniform vec3 uWater; uniform float uTime;\nvarying vec2 vLand;\nvarying float vLake;",
        )
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
        float shore = vLand.x - 12.6 - 0.5 * sin(vLand.y * 0.21) - 0.25 * sin(uTime * 1.1 + vLand.y * 0.09);
        float wave = sin(vLand.x * 0.9 + sin(vLand.y * 0.35 + uTime) * 1.6 - uTime * 1.4) * sin(vLand.y * 0.55 + uTime * 0.7);
        diffuseColor.rgb = mix(vec3(0.45, 0.86, 0.84), uWater, smoothstep(0.0, 16.0, shore));
        diffuseColor.rgb += 0.22 * smoothstep(0.72, 0.95, wave);
        diffuseColor.rgb = mix(vec3(1.0), diffuseColor.rgb, smoothstep(0.0, 0.5, shore));
        diffuseColor.a = smoothstep(-0.1, 0.1, shore) * smoothstep(0.55, 0.95, vLake);`,
        );
    },
  );
  const mesh = new Mesh(g, m);
  mesh.position.set(87, -0.55, -LENGTH / 2 + 14);
  mesh.frustumCulled = false;
  return mesh;
}

export function makeSky() {
  const uniforms = {
    uTop: { value: new Color() },
    uLow: { value: new Color() },
    uSun: { value: new Color() },
    uNight: { value: 0 },
    uTime: shared.uTime,
  };
  const mesh = new Mesh(
    new SphereGeometry(420, 32, 20),
    new ShaderMaterial({
      uniforms,
      side: BackSide,
      depthWrite: false,
      fog: false,
      vertexShader:
        "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: /* glsl */ `
        uniform vec3 uTop, uLow, uSun; uniform float uNight, uTime; varying vec3 vDir;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main() {
          vec3 d = normalize(vDir);
          vec3 c = mix(uLow, uTop, smoothstep(-0.06, 0.42, d.y));
          float a = max(0.0, dot(d, normalize(vec3(-0.42, 0.34, -0.84))));
          c += uSun * (pow(a, 60.0) * 0.22 * (1.0 - uNight) + smoothstep(0.9988, 0.9993, a) * 0.9 + pow(a, 9.0) * 0.05);
          if (uNight > 0.01) {
            vec2 g = vec2(atan(d.x, -d.z) * 46.0, d.y * 60.0); vec2 i = floor(g); float h = hash(i);
            float s = step(0.86, h) * smoothstep(0.34, 0.0, length(fract(g) - 0.5 - 0.3 * (vec2(hash(i + 3.0), hash(i + 7.0)) - 0.5)));
            c += s * uNight * (0.55 + 0.45 * sin(uTime * 2.0 + h * 90.0)) * smoothstep(0.02, 0.25, d.y);
          }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }),
  );
  mesh.frustumCulled = false;
  mesh.renderOrder = -10;
  return { mesh, uniforms };
}
