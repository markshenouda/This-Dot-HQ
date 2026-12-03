import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/**
 * The office is built from procedural geometry, with one exception: its RC
 * cars are an imported low-poly sports car (see art/prompts.md). A designed
 * shell with a cabin, lamps and spoked wheels reads as a real toy at the size
 * the race and the pit display it.
 *
 * The model is fetched once during startup and normalised into a rig whose
 * local space follows the game's driving convention: the nose points down -Z,
 * +X is the car's right, and the tyres rest on y = 0. Every car built from the
 * rig owns its geometry and materials, so the station and floor disposers can
 * free them like any other mesh.
 */

const RC_CAR_URL = "/assets/models/rc-car.glb";
/** The player's car and the one parked in the pit share a livery. */
export const RC_PLAYER_PAINT = "#77baae";
/** The model is four units long; the office races cars a third of a metre long. */
const CAR_LENGTH = 0.36;
/** Model parts, matched by node name. */
const PARTS = {
  shell: /cube|body/i,
  rear: /back|rear/i,
  left: /front.*left/i,
  right: /front.*right/i,
} as const;
/** Where the whip antenna is mounted on the rear deck, in model units with +Z as the rear. */
const ANTENNA_MOUNT = new THREE.Vector3(0.3, 0.93, 1.52);

export interface RcCar {
  /** Place and yaw this. */
  root: THREE.Group;
  /** The shell and antenna. Roll it in corners; the wheels stay level. */
  body: THREE.Group;
  /** Spin with `rotateX(-distance / wheelRadius)`. */
  wheels: THREE.Mesh[];
  /** Front wheel pivots. Steer with `rotation.y`. */
  front: THREE.Group[];
  wheelRadius: number;
  /** Where a race number sits on the roof, relative to `body`. */
  roof: THREE.Vector3;
  /** Owned by this car. Dispose them when the car is disposed. */
  materials: THREE.Material[];
}

interface Rig {
  group: THREE.Group;
  wheelRadius: number;
  roof: THREE.Vector3;
}

interface Baked {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

let rig: Rig | null = null;
let loading: Promise<void> | null = null;

/** Resolves once the car rig is ready. Call it during startup, beside the texture load. */
export function loadRcCar(): Promise<void> {
  loading ??= new GLTFLoader()
    .loadAsync(RC_CAR_URL)
    .then(({ scene }) => {
      rig = normalise(scene);
    })
    .catch((error: unknown) => {
      loading = null;
      throw error;
    });
  return loading;
}

/** Builds one car from the loaded rig. Each call owns its geometry and materials. */
export function buildRcCar(paint: string): RcCar {
  if (!rig) throw new Error("RC car model is not loaded; await loadRcCar() first.");
  const root = rig.group.clone(true);
  const geometries = new Map<THREE.BufferGeometry, THREE.BufferGeometry>();
  const materials = new Map<THREE.Material, THREE.Material>();
  root.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.geometry = ownCopy(node.geometry, geometries);
    node.material = Array.isArray(node.material)
      ? node.material.map((material) => ownCopy(material, materials))
      : ownCopy(node.material, materials);
    node.castShadow = true;
    node.receiveShadow = true;
  });
  for (const material of materials.values()) {
    if (material.userData.paint) (material as THREE.MeshStandardMaterial).color.set(paint);
  }
  const car: RcCar = {
    root,
    body: root.getObjectByName("shell") as THREE.Group,
    wheels: [],
    front: [],
    wheelRadius: rig.wheelRadius,
    roof: rig.roof.clone(),
    materials: [...materials.values()],
  };
  root.traverse((node) => {
    if (node.userData.spin) car.wheels.push(node as THREE.Mesh);
    else if (node.userData.steer) car.front.push(node as THREE.Group);
  });
  return car;
}

/** Clones a shared resource once per car so every car can be disposed on its own. */
function ownCopy<T extends { clone(): T }>(source: T, copies: Map<T, T>): T {
  let copy = copies.get(source);
  if (!copy) {
    copy = source.clone();
    copies.set(source, copy);
  }
  return copy;
}

function bounds(geometries: readonly THREE.BufferGeometry[]): THREE.Box3 {
  const box = new THREE.Box3();
  for (const geometry of geometries) {
    geometry.computeBoundingBox();
    if (geometry.boundingBox) box.union(geometry.boundingBox);
  }
  return box;
}

/** Centre of the roof panel: the highest, upward-facing part of the shell. */
function roofAnchor(shell: readonly Baked[]): THREE.Vector3 {
  const box = bounds(shell.map((part) => part.geometry));
  const nearTop = box.max.y - (box.max.y - box.min.y) * 0.06;
  const sum = new THREE.Vector3();
  let count = 0;
  for (const { geometry } of shell) {
    const position = geometry.getAttribute("position");
    const normal = geometry.getAttribute("normal");
    for (let index = 0; index < position.count; index++) {
      if (position.getY(index) < nearTop || normal.getY(index) < 0.8) continue;
      sum.add(new THREE.Vector3(position.getX(index), 0, position.getZ(index)));
      count += 1;
    }
  }
  const roof = count ? sum.multiplyScalar(1 / count) : box.getCenter(new THREE.Vector3());
  return roof.setY(box.max.y + 0.0015);
}

function normalise(scene: THREE.Group): Rig {
  scene.updateMatrixWorld(true);
  const nodes = new Map<THREE.Object3D, THREE.Mesh[]>();
  scene.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      const parent = node.parent ?? scene;
      nodes.set(parent, [...(nodes.get(parent) ?? []), node]);
    }
  });
  const part = (pattern: RegExp): THREE.Mesh[] => {
    const matches = [...nodes].filter(([parent]) => pattern.test(parent.name)).map(([, meshes]) => meshes);
    if (matches.length !== 1) throw new Error(`RC car model: expected one ${pattern} part, found ${matches.length}`);
    return matches[0];
  };
  // Bake each part into model space, then turn the car around: the model
  // faces +Z, while the office drives toward -Z.
  const bake = (meshes: THREE.Mesh[]): Baked[] => meshes.map((mesh) => ({
    geometry: mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).rotateY(Math.PI),
    material: mesh.material as THREE.Material,
  }));

  const shell = bake(part(PARTS.shell));
  const rear = bake(part(PARTS.rear));
  const left = bake(part(PARTS.left));
  const right = bake(part(PARTS.right));
  const wheels = [rear, left, right];
  const baked = [...shell, ...wheels.flat()];

  const size = bounds(shell.map((part) => part.geometry)).getSize(new THREE.Vector3());
  const scale = CAR_LENGTH / size.z;
  for (const { geometry } of baked) geometry.scale(scale, scale, scale);

  // Put the origin between the axles on the ground, where the race moves it.
  const front = bounds([...left, ...right].map((part) => part.geometry)).getCenter(new THREE.Vector3());
  const origin = front.add(bounds(rear.map((part) => part.geometry)).getCenter(new THREE.Vector3())).multiplyScalar(0.5);
  origin.y = bounds(baked.map((part) => part.geometry)).min.y;
  for (const { geometry } of baked) geometry.translate(-origin.x, -origin.y, -origin.z);

  for (const { material } of baked) {
    const surface = material as THREE.MeshStandardMaterial;
    switch (material.name) {
      case "White":
        // The shell is the paint. Give it the gloss of the toy bodies it replaces.
        surface.name = "rc-paint";
        surface.userData.paint = true;
        surface.roughness = 0.42;
        surface.metalness = 0.22;
        break;
      case "Windows":
        surface.roughness = 0.3;
        surface.metalness = 0.3;
        break;
      case "Headlights":
        surface.emissive.set("#ffd28a");
        surface.emissiveIntensity = 0.9;
        break;
      case "TailLights":
        surface.emissive.set("#8f2924");
        surface.emissiveIntensity = 0.7;
        break;
    }
  }

  const group = new THREE.Group();
  const add = (parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  // The shell pivots on its own centre so it can roll without moving the wheels.
  const shellGroup = new THREE.Group();
  shellGroup.name = "shell";
  const roof = roofAnchor(shell);
  shellGroup.position.y = bounds(shell.map((part) => part.geometry)).getCenter(new THREE.Vector3()).y;
  for (const { geometry, material } of shell) {
    add(shellGroup, geometry.translate(0, -shellGroup.position.y, 0), material);
  }

  // Each pivot sits on its axle, so spinning a wheel never swings it off the car.
  const pivot = (parts: readonly Baked[], steer: boolean): THREE.Group => {
    const centre = bounds(parts.map((part) => part.geometry)).getCenter(new THREE.Vector3());
    const axle = new THREE.Group();
    axle.position.copy(centre);
    axle.userData.steer = steer;
    for (const { geometry, material } of parts) {
      const mesh = add(axle, geometry.translate(-centre.x, -centre.y, -centre.z), material);
      mesh.userData.spin = true;
    }
    group.add(axle);
    return axle;
  };
  // The model joins the rear tyres into one part. Their pivot sits on the
  // shared axle at x = 0, so both spin together.
  pivot(rear, false);
  pivot(left, true);
  pivot(right, true);

  // A whip antenna is the one detail that says "radio controlled" rather than "toy car".
  const antenna = new THREE.Group();
  antenna.position.copy(ANTENNA_MOUNT).multiplyScalar(scale).sub(origin);
  antenna.position.y -= shellGroup.position.y;
  antenna.rotation.set(0.3, 0, -0.14);
  add(antenna, new THREE.CylinderGeometry(0.0018, 0.0024, 0.085, 6).translate(0, 0.0425, 0),
    new THREE.MeshStandardMaterial({ name: "rc-antenna", color: "#1c2324", roughness: 0.6 }));
  add(antenna, new THREE.SphereGeometry(0.007, 10, 8).translate(0, 0.085, 0),
    new THREE.MeshStandardMaterial({ name: "rc-antenna-tip", color: "#f4a24a", emissive: "#7a3d0a", roughness: 0.5 }));
  shellGroup.add(antenna);
  group.add(shellGroup);

  const rearBox = bounds(rear.map((part) => part.geometry));
  return {
    group,
    wheelRadius: rearBox.getSize(new THREE.Vector3()).y / 2,
    roof: roof.sub(shellGroup.position),
  };
}
