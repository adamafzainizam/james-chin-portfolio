// Bone, enamel and the translucent soft-tissue shell.
//
// The shell is a MeshPhysicalMaterial with a small fragment injection rather
// than a hand-written ShaderMaterial, so it keeps three's lighting, morph
// targets and colour management for free. What the injection adds:
// - fresnel alpha: nearly clear face-on, a lit rim at grazing angles, so the
//   bone always reads through and the silhouette still reads as a head;
// - back faces drawn much fainter than front faces (the studio draws them as a
//   separate BackSide pass before the bone, the front faces after it);
// - a height fade so the neck dissolves instead of ending in a cut;
// - fine horizontal contour lines from screen-space derivatives, like slices
//   of a scan, with no texture.

import {
  Color, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, type Material, type Side, type Texture,
  type WebGLProgramParametersWithUniforms,
} from 'three';

/**
 * Depth-only pass for the bone. Drawn before the bone's colour pass, it leaves
 * the nearest bone surface in the depth buffer at every opacity, so a faded
 * skull reads as one clean layer (no inner walls, no far side of the jaw) and
 * the depth the skin and the overlay test against never changes with the
 * Bone slider.
 */
export function depthOnlyMaterial() {
  return new MeshBasicMaterial({ colorWrite: false, depthWrite: true, depthTest: true });
}

export type ShellUniforms = {
  uOpacity: { value: number };
  uRim: { value: Color };
  uLine: { value: Color };
  uFadeLow: { value: number };
  uFadeHigh: { value: number };
  uLineStep: { value: number };
};

export function boneMaterial() {
  return new MeshPhysicalMaterial({
    color: new Color(0.84, 0.79, 0.69),
    vertexColors: true, // baked ambient occlusion from tools/blender/ao.py (COLOR_0)
    roughness: 0.5,
    metalness: 0,
    clearcoat: 0.18,
    clearcoatRoughness: 0.45,
    sheen: 0.35,
    sheenRoughness: 0.7,
    sheenColor: new Color(1, 0.94, 0.86),
    specularIntensity: 0.45,
    // Always in the transparent pass, after the depth-only pass: see depthOnlyMaterial.
    transparent: true,
    depthWrite: false,
  });
}

export function enamelMaterial() {
  return new MeshPhysicalMaterial({
    color: new Color(0.88, 0.85, 0.78), // close to the bone, so the crown cut on the scan does not read as a seam
    vertexColors: true, // baked occlusion, as on the bone
    roughness: 0.26,
    clearcoat: 0.6,
    clearcoatRoughness: 0.18,
    specularIntensity: 0.6,
    transparent: true,
    depthWrite: false,
  });
}

/**
 * The soft-tissue shell. With `map`, it becomes the visitor's face-mapped skin:
 * the photo replaces the flat tone and a per-vertex `edge` attribute (1 inside,
 * 0 at the open rim) fades the mesh out towards its boundary.
 */
export function shellMaterial(opts: { map?: Texture; edgeFade?: boolean; side?: Side; uniforms?: ShellUniforms } = {}) {
  const uniforms: ShellUniforms = opts.uniforms ?? {
    uOpacity: { value: 0.6 },
    uRim: { value: new Color('#7FB8A4') },
    uLine: { value: new Color('#C9DDD5') },
    uFadeLow: { value: -0.168 },
    uFadeHigh: { value: -0.112 },
    uLineStep: { value: 0.008 },
  };
  const m = new MeshPhysicalMaterial({
    color: opts.map ? new Color(1, 1, 1) : new Color(0.62, 0.47, 0.41),
    map: opts.map ?? null,
    roughness: 0.42,
    metalness: 0,
    sheen: 0.6,
    sheenRoughness: 0.5,
    sheenColor: new Color(0.9, 0.7, 0.62),
    specularIntensity: 0.35,
    transparent: true,
    depthWrite: false,
    side: opts.side ?? DoubleSide,
  });
  const edge = !!opts.edgeFade;
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => `hero-shell-${edge ? 'edge' : 'plain'}`;
  m.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHeroPos;
        ${edge ? 'attribute float edge; varying float vEdge;' : ''}`)
      .replace('#include <project_vertex>', `#include <project_vertex>
        vHeroPos = transformed;
        ${edge ? 'vEdge = edge;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vHeroPos;
        ${edge ? 'varying float vEdge;' : ''}
        uniform float uOpacity, uFadeLow, uFadeHigh, uLineStep;
        uniform vec3 uRim, uLine;`)
      .replace('#include <opaque_fragment>', `
        {
          float ndv = abs(dot(normalize(normal), normalize(vViewPosition)));
          float fres = pow(1.0 - ndv, 2.2);
          // Slices every uLineStep metres of height, one pixel wide at any zoom.
          float s = vHeroPos.y / uLineStep;
          float w = fwidth(s);
          float slice = 1.0 - smoothstep(0.0, w * 1.2, abs(fract(s - 0.5) - 0.5));
          slice *= smoothstep(2.5, 0.6, w); // drop the lines where they would alias into a fill
          float o = uOpacity;
          float a = o * (0.1 + 0.9 * fres) + o * o * 0.62 + slice * 0.07 * o;
          outgoingLight = mix(outgoingLight, uRim, fres * 0.5) + uRim * fres * 0.25 + uLine * slice * 0.08;
          a *= gl_FrontFacing ? 1.0 : 0.32;
          a *= smoothstep(uFadeLow, uFadeHigh, vHeroPos.y);
          ${edge ? 'a *= smoothstep(0.0, 1.0, vEdge);' : ''}
          diffuseColor.a = clamp(a, 0.0, 1.0);
        }
        #include <opaque_fragment>`);
  };
  return m as MeshPhysicalMaterial & { userData: { uniforms: ShellUniforms } };
}

export function disposeMaterial(m: Material | Material[]) {
  for (const x of Array.isArray(m) ? m : [m]) {
    for (const v of Object.values(x)) if (v && typeof v === 'object' && 'isTexture' in v) (v as Texture).dispose();
    x.dispose();
  }
}
