# James Chin

A portfolio site for the fictional Dr. James Chin, a Kuala Lumpur surgeon who treats chins only. The centrepiece is a 3D planning studio: move the chin with the projection slider or the handles and the bone and the soft tissue move together, with pogonion distance and lip angle shown in millimetres and degrees.

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # type check and production build
```

## How it is built

- Vite and TypeScript, no framework. Three.js for the studio, GSAP for scroll motion.
- `src/hero3d` is the planning studio: morph targets, measurement overlay, handles, keyboard control.
- `src/scan` is an optional face mapping panel. It runs in the browser with the model and runtime served from this site, and it loads only when the panel opens.
- `tools/blender` holds the Blender scripts that build the head: the scan clean-up, the soft-tissue shell, the shape keys, the baked shading, the GLB export and the case images.

## Credits

- Skull and mandible adapted from "Visible Human Male Skull" (NIH 3D, entry 3DPX-012260), from the NLM Visible Human Project, licensed CC BY. Modified: reoriented, rescaled, decimated and smoothed. The soft-tissue shell, shape keys, rig, interface and case images are original work. Source details and the change list are in `tools/blender/ASSETS.md`.
- Face mapping sample: marble portrait head of a woman, Roman, early 3rd century CE, The Metropolitan Museum of Art, public domain.
- Typefaces: Geist and Geist Mono. Icons: Phosphor. Libraries: Three.js, GSAP, MediaPipe Tasks Vision.

Dr. Chin and his practice are invented. Any resemblance to a real surgeon is a coincidence.
