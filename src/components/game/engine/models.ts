import {
  BufferAttribute,
  Color,
  Mesh,
  SkinnedMesh,
  type AnimationClip,
  type BufferGeometry,
  type Material,
  type MeshStandardMaterial,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";

/** The names of scripts/game/models.py. */
export type ModelName =
  | "balbal"
  | "boulder"
  | "cart"
  | "cloud_a"
  | "cloud_b"
  | "coin"
  | "eagle"
  | "fence"
  | "flower_red"
  | "flower_violet"
  | "flower_yellow"
  | "ford"
  | "gate"
  | "hill_a"
  | "hill_b"
  | "kymyz"
  | "ridge_far"
  | "ridge_far_b"
  | "rock_a"
  | "rock_b"
  | "sheep"
  | "spruce_a"
  | "spruce_b"
  | "tuft"
  | "tumar"
  | "wing_l"
  | "wing_r"
  | "yurt"
  // of «Отара»
  | "ewe"
  | "kochkor"
  | "mark"
  | "taigan"
  | "wolf";

export type Models = {
  geometry: Record<ModelName, BufferGeometry>;
  /** With its skins as Blender wrote them: dress() makes one that can be drawn. */
  rider: Object3D;
  clips: AnimationClip[];
};
/** Leaves a part of a model out (null), or gives it another colour. */
export type Look = (material: string) => string | null | undefined;

/** A colour of a material becomes the colour of its points: a model is drawn in one go. */
function painted(mesh: Mesh, look?: Look): BufferGeometry {
  const g = mesh.geometry.clone();
  const m = mesh.material as MeshStandardMaterial;
  const c = new Color(look?.(m.name) ?? m.color);
  const n = g.attributes["position"]!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute("color", new BufferAttribute(colors, 3));
  return g;
}

function onePiece(o: Object3D): BufferGeometry {
  // The wings hang on the eagle, and are models of their own.
  const own = (c: Object3D): c is Mesh =>
    (c as Mesh).isMesh && !(o.name === "eagle" && c.name.startsWith("wing"));
  const parts = (o as Mesh).isMesh ? [o as Mesh] : o.children.filter(own);
  const g = mergeGeometries(parts.map((p) => painted(p)));
  if (!g) throw new Error(`The model ${o.name} has parts of different make`);
  return g;
}

/** A rider of its own bones, drawn in one go. */
export function dress(rider: Object3D, material: Material, look?: Look): Object3D {
  const one = clone(rider);
  const skins: SkinnedMesh[] = [];
  one.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) skins.push(o as SkinnedMesh);
  });
  const worn = skins.filter((s) => look?.((s.material as Material).name) !== null);
  const whole = new SkinnedMesh(mergeGeometries(worn.map((s) => painted(s, look)))!, material);
  whole.castShadow = true;
  whole.frustumCulled = false;
  const first = skins[0]!;
  first.parent!.add(whole);
  whole.bind(first.skeleton, first.bindMatrix);
  for (const s of skins) s.removeFromParent();
  return one;
}

export async function loadModels(url: string): Promise<Models> {
  const gltf = await new GLTFLoader().loadAsync(url);
  const geometry = {} as Models["geometry"];
  let rider: Object3D | null = null;
  const take = (o: Object3D) => {
    if (o.name === "Rider") rider = o;
    else geometry[o.name as ModelName] = onePiece(o);
  };
  for (const o of gltf.scene.children) take(o);
  // The wings hang on the eagle.
  for (const name of ["wing_l", "wing_r"]) {
    const wing = gltf.scene.getObjectByName(name);
    if (wing) take(wing);
  }
  if (!rider) throw new Error("No rider among the models");
  return { geometry, rider, clips: gltf.animations };
}
