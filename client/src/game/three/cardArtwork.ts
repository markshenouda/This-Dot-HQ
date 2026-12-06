import * as THREE from "three";

const loader = new THREE.TextureLoader();

export function loadCardArtwork(path: string, onLoad: (texture: THREE.Texture) => void): void {
  loader.load(`${import.meta.env.BASE_URL}${path.slice(1)}`, (texture) => {
    texture.colorSpace = THREE.SRGBColorSpace;
    onLoad(texture);
  });
}
