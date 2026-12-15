import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { StationActivity } from "./StationActivity";

type Paint = (context: CanvasRenderingContext2D, width: number, height: number) => void;

export function group(parent?: THREE.Group, x = 0, y = 0, z = 0) {
  const node = new THREE.Group();
  node.position.set(x, y, z);
  parent?.add(node);
  return node;
}

export function workshopGeometry(station: StationActivity) {
  const surface = station.color(0xffffff, { roughness: 0.86, flatShading: true, vertexColors: true, toneMapped: false });

  function piece(parent: THREE.Group, geometry: THREE.BufferGeometry, color: string, x: number, y: number, z: number) {
    const count = geometry.attributes.position.count;
    const rgb = new THREE.Color(color);
    const colors = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) rgb.toArray(colors, i * 3);
    geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return station.mesh(geometry, surface, x, y, z, parent);
  }

  // Bake the solids into one draw per selectable object. Printed details keep their own textures.
  function assemble(draw: (root: THREE.Group) => void) {
    const root = group();
    draw(root);
    root.updateMatrixWorld();
    const parts: THREE.BufferGeometry[] = [];
    const prints: THREE.Mesh[] = [];
    root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material !== surface) {
        prints.push(node);
        return;
      }
      const geometry = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
      parts.push(geometry.applyMatrix4(node.matrixWorld));
    });
    const merged = mergeGeometries(parts);
    for (const part of parts) part.dispose();
    const result = group();
    const solid = station.mesh(merged, surface, 0, 0, 0, result);
    solid.castShadow = false;
    for (const print of prints) result.attach(print);
    return result;
  }

  function box(p: THREE.Group, color: string, x: number, y: number, z: number, w: number, h: number, d: number) {
    return piece(p, new THREE.BoxGeometry(w, h, d), color, x, y, z);
  }

  // Horizontal profiles use x/z coordinates, upright signs and handles use x/y.
  function extrude(p: THREE.Group, color: string, outline: number[][], depth: number,
    x: number, y: number, z: number, bevel: number, flat = true) {
    const shape = new THREE.Shape(outline.map(([u, v]) => new THREE.Vector2(u, flat ? -v : v)));
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelSegments: 1,
      bevelThickness: bevel,
      bevelSize: bevel,
    });
    geometry.translate(0, 0, -depth / 2);
    if (flat) geometry.rotateX(-Math.PI / 2);
    return piece(p, geometry, color, x, y, z);
  }

  function rounded(w: number, h: number, r: number) {
    const points: number[][] = [];
    for (let corner = 0; corner < 4; corner++) {
      const x = (corner === 0 || corner === 3 ? 1 : -1) * (w / 2 - r);
      const y = (corner < 2 ? 1 : -1) * (h / 2 - r);
      for (let i = 0; i <= 3; i++) {
        const angle = (corner * Math.PI) / 2 + (i * Math.PI) / 6;
        points.push([x + r * Math.cos(angle), y + r * Math.sin(angle)]);
      }
    }
    return points;
  }

  function slab(p: THREE.Group, color: string, x: number, y: number, z: number,
    w: number, h: number, d: number, radius: number, bevel: number) {
    return extrude(p, color, rounded(w - bevel * 2, d - bevel * 2, radius), h - bevel * 2, x, y, z, bevel);
  }

  function face(p: THREE.Group, color: string, x: number, y: number, z: number,
    w: number, h: number, d: number, radius: number, bevel = 0.8) {
    return extrude(p, color, rounded(w - bevel * 2, h - bevel * 2, radius), d - bevel * 2, x, y, z, bevel, false);
  }

  function cylinder(p: THREE.Group, color: string, x: number, y: number, z: number,
    top: number, bottom: number, height: number, segments = 16) {
    return piece(p, new THREE.CylinderGeometry(top, bottom, height, segments), color, x, y, z);
  }

  function disk(p: THREE.Group, color: string, x: number, y: number, z: number, r: number, h: number, segments = 16) {
    const mesh = cylinder(p, color, x, y, z, r, r, h, segments);
    mesh.rotation.x = Math.PI / 2;
    return mesh;
  }

  function ring(p: THREE.Group, color: string, x: number, y: number, z: number, r: number, thickness: number, scale = 1, segments = 20) {
    const mesh = piece(p, new THREE.TorusGeometry(r, thickness, 6, segments), color, x, y, z);
    mesh.rotation.x = Math.PI / 2;
    mesh.scale.y = scale;
  }

  function cord(p: THREE.Group, color: string, points: number[][], r: number) {
    const path = new THREE.CatmullRomCurve3(points.map((point) => new THREE.Vector3(...point)));
    piece(p, new THREE.TubeGeometry(path, points.length * 2, r, 5, false), color, 0, 0, 0);
  }

  function decal(p: THREE.Group, x: number, y: number, z: number, w: number, h: number, paint: Paint, flat = false) {
    const scale = Math.min(3, 1024 / w);
    const map = station.texture(Math.ceil(scale * w), Math.ceil(scale * h), (ctx) => {
      ctx.scale(scale, scale);
      paint(ctx, w, h);
    });
    const material = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false });
    station.own(material);
    const print = station.mesh(new THREE.PlaneGeometry(w, h), material, x, y, z, p);
    if (flat) print.rotation.x = -Math.PI / 2;
    print.castShadow = false;
    return print;
  }

  return { piece, assemble, box, extrude, slab, face, cylinder, disk, ring, cord, decal };
}
