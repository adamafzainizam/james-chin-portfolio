# James Chin

A portfolio site for the fictional Dr. James Chin, a Kuala Lumpur surgeon who treats chins only. The centrepiece is a 3D planning studio: move the chin with the projection slider or the handles and the bone and the soft tissue move together, with pogonion distance and lip angle shown in millimetres and degrees.

Live site: https://jchin.vercel.app

## Run it

```
npm install
npm run dev      # http://localhost:5173
npm run build    # type check and production build
```

## How it is built

- Vite and TypeScript, no framework. Three.js for the studio, GSAP for scroll motion.
- `src/hero3d` is the planning studio: morph targets, measurement overlay, handles, keyboard control.
- `tools/blender` holds the Blender scripts that build the head: the CT scan clean-up, the soft-tissue shell, the shape keys, the baked shading, the GLB export and the case images.

## Credits

- Skull and mandible adapted from "Visible Human Male Skull" (NIH 3D, entry 3DPX-012260), from the NLM Visible Human Project, licensed CC BY. Modified: reoriented, rescaled, decimated and smoothed. The soft-tissue shell, shape keys, rig, interface and case images are original work. Source details and the change list are in `tools/blender/ASSETS.md`.
- Typefaces: Geist and Geist Mono. Icons: Phosphor. Libraries: Three.js, GSAP.

Dr. Chin and his practice are invented. Any resemblance to a real surgeon is a coincidence.
