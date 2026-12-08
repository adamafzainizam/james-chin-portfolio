// Loads the Blender head. The GLB is meshopt-compressed; the decoder ships in
// the three package, so nothing is fetched from a third party.

import type { Mesh, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export const MODEL_URL = `${import.meta.env.BASE_URL}models/head.glb`;
/** Shape keys from tools/blender/keys.py, the same set on the mandible, the lower teeth and the skin. */
export const MORPHS = [
  'Advance', 'Retract', 'Cleft', 'ChinHeight', 'ChinShift',
  'GonionL_X', 'GonionL_Y', 'GonionL_Z', 'GonionR_X', 'GonionR_Y', 'GonionR_Z',
] as const;
export type MorphName = (typeof MORPHS)[number];

export interface HeadParts {
  root: Object3D;
  skull: Mesh;
  mandible: Mesh;
  skin: Mesh;
  teeth: Mesh[];
}

export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

export async function loadHead(url = MODEL_URL, signal?: AbortSignal): Promise<HeadParts> {
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const res = await fetch(url, { signal });
  if (!res.ok) throw new ModelError(`Model request failed: ${res.status}`);
  const gltf = await loader.parseAsync(await res.arrayBuffer(), '');

  const get = (name: string) => {
    const o = gltf.scene.getObjectByName(name) as Mesh | undefined;
    if (!o || !(o as Mesh).isMesh) throw new ModelError(`Model is missing the ${name} mesh`);
    return o;
  };
  const parts: HeadParts = {
    root: gltf.scene,
    skull: get('Skull'),
    mandible: get('Mandible'),
    skin: get('Skin'),
    teeth: [get('Teeth_Upper'), get('Teeth_Lower')],
  };
  for (const m of [parts.mandible, parts.skin, parts.teeth[1]]) {
    for (const k of MORPHS) {
      if (m.morphTargetDictionary?.[k] === undefined) throw new ModelError(`${m.name} has no ${k} morph target`);
    }
  }
  // The GLB's own materials are replaced; free them now.
  gltf.scene.traverse((o) => {
    const mesh = o as Mesh;
    if (mesh.isMesh) (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((x) => x.dispose());
  });
  return parts;
}
