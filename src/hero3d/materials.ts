// Bone, enamel and the translucent soft-tissue shell.
//
// The shell is a MeshPhysicalMaterial with a small fragment injection rather
// than a hand-written ShaderMaterial, so it keeps three's lighting, morph
// targets and colour management for free. What the injection adds:
// - fresnel alpha: lighter face-on, denser and warmer at grazing angles, so the
//   bone reads through and the silhouette still reads as a head;
// - back faces and the far side drawn much fainter than the near front faces
//   (the studio draws them as a 'far' layer before the bone, the near front
//   faces as a 'near' layer after it);
// - a height fade so the neck dissolves instead of ending in a cut;
// - very faint horizontal contour lines from screen-space derivatives, like
//   slices of a scan, with no texture.

import {
  Color, DoubleSide, MeshBasicMaterial, MeshPhysicalMaterial, type Material, type Texture,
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
  /** view-space distance from the camera to the head centre; splits near and far layers */
  uCenterDepth: { value: number };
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
 *
 * `layer` splits the shell around the bone: 'far' keeps back faces and front
 * faces beyond the head centre (the far ear, the inside of the far cheek) and is
 * drawn before the bone; 'near' keeps only the near front faces and is drawn
 * after it. Without it the material draws every face (the face-scan layer).
 */
export function shellMaterial(opts: { map?: Texture; edgeFade?: boolean; layer?: 'near' | 'far'; uniforms?: ShellUniforms } = {}) {
  const uniforms: ShellUniforms = opts.uniforms ?? {
    uOpacity: { value: 0.6 },
    uCenterDepth: { value: 1 },
    uRim: { value: new Color('#E9C2AC') },
    uLine: { value: new Color('#F2DCCF') },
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
    side: DoubleSide,
    forceSinglePass: !!opts.layer,
  });
  const edge = !!opts.edgeFade;
  const layer = opts.layer ?? 'all';
  m.userData.uniforms = uniforms;
  m.customProgramCacheKey = () => `hero-shell-${edge ? 'edge' : 'plain'}-${layer}`;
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
        uniform float uOpacity, uFadeLow, uFadeHigh, uLineStep, uCenterDepth;
        uniform vec3 uRim, uLine;`)
      .replace('#include <opaque_fragment>', `
        {
          bool nearLayer = gl_FrontFacing && vViewPosition.z < uCenterDepth;
          ${layer === 'near' ? 'if (!nearLayer) discard;' : layer === 'far' ? 'if (nearLayer) discard;' : ''}
          float ndv = abs(dot(normalize(normal), normalize(vViewPosition)));
          float fres = pow(1.0 - ndv, 2.2);
          // Slices every uLineStep metres of height, one pixel wide at any zoom.
          float s = vHeroPos.y / uLineStep;
          float w = fwidth(s);
          float slice = 1.0 - smoothstep(0.0, w * 1.2, abs(fract(s - 0.5) - 0.5));
          slice *= smoothstep(2.5, 0.6, w); // drop the lines where they would alias into a fill
          float o = uOpacity;
          // A soft, warm wax: a body that builds with opacity, a gentle edge, and slice lines kept
          // as a faint texture rather than a glassy wireframe.
          float a = o * (0.2 + 0.5 * fres) + o * o * 0.5 + slice * 0.025 * o;
          outgoingLight = mix(outgoingLight, uRim, fres * 0.22) + uRim * fres * 0.06 + uLine * slice * 0.03;
          a *= ${layer === 'all' ? 'gl_FrontFacing' : 'nearLayer'} ? 1.0 : 0.32;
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
