# hero3d status (8 Dec 2026, stopped early at the lead's request)

## Works (index.ts is the real implementation; the stub and data-stub are gone)
- Loads public/models/head.glb (meshopt). Bone, enamel and a translucent skin shell (fresnel alpha, faint back faces, neck fade, derivative contour lines) go on the meshes. Lights: key, rim, kick and hemisphere, plus a procedural RoomEnvironment through PMREM. No network requests besides the GLB.
- Morphs: projection -6..+10 mm becomes Advance/Retract, with cleft and jaw width driven by interruptible springs. Bone and skin take the same influences.
- Overlay (Line2, CSS-pixel widths): osteotomy iso-line from the Advance weights, moved-block edge and step marks, caliper, millimetre ruler with mono sprite labels, midline, handle rings (pogonion, both gonions, cleft callout).
- Handle drags use pointer capture and turn orbit off while active. Release projects momentum, snaps to 0.5 mm and hands velocity to the spring. The cleft responds to a click.
- Keyboard on the canvas (role=slider): arrows, Shift for 0.25 mm, PageUp/PageDown, Home/End, and C. An aria-live element announces changes.
- Undo/redo and reset; onMeasure; onState; snapshot (PNG with readout).
- Orbit has damping and limits. Plain wheel scrolls the page; ctrl/cmd+wheel zooms. A pendulum idles until the first interaction and is off under reduced motion.
- Rendering is on demand and pauses offscreen or in a hidden tab. Resizing, context loss/restore, dispose, and WebGL-unavailable (dataset.webgl='unavailable' plus a hero:unavailable event) are handled.
- The canvas is appended after the first frame, then dataset.ready='true' is set.

## Verified
- tsc and `npm run build` pass. The headless SwiftShader run is console-clean after removing a compileAsync warning, and the CPU frame cost is about 1.6 ms.
- One screenshot viewed (neutral, default view). Landmarks are correct: pogonion (0,-89.9,102) mm, gonions at ±60 mm, Advance moves +Z.

## Rough or unverified, next steps in order
1. Framing: the head is too large and the skull top is cut off. In stage.ts set ORBIT_TARGET.y to about -0.02 and the frame() radius to about 0.19.
2. Bone looks blown out: lower key intensity and exposure, and make the colour less pink.
3. Skin contour lines are too dense and strong: set uLineStep to about 0.008 and cut the slice weight.
4. The labiomental raw neutral value is 160 deg (offset to 132). Check that it is monotone in -6..+10.
5. Overlay layout: the readout overlaps the cleft callout. Lower the ruler (pogY-0.036), right-anchor the readout, and give the caliper and ruler depthTest false. The midline was not visible: check its colour and opacity.
6. Screenshots not yet taken: +10, -6, cleft on, skin 0.2/0.9, side and three-quarter views (use host.__studio.view(az, polar) on dev.html).
7. loadFace (face.ts) compiles but has never been run. Test it with src/scan's sample face.
8. Blender: the zygomatic arch reads as a detached sausage, the ramus/condyle sits away from the skull, and the skin is lumpy at the ears and jaw.
