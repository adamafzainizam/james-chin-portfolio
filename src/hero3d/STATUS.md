# hero3d status (9 Dec 2026)

## Model (new on 9 Dec)
- Bone now comes from a CT scan: "Visible Human Male Skull", NIH 3D 3DPX-012260, CC BY (credit text and details in tools/blender/ASSETS.md). Pipeline, run in the live Blender: scan.py, skin.py, keys.py, ao.py, export.py. The source FBX lives in tools/blender/source/ (git-ignored).
- scan.py: reorients (front -Y, up +Z, metres), corrects the short vertical CT spacing (x1.15), centres the mandible on its own symmetry plane, closes the slightly open bite by 2.5 degrees about the condyles, pushes the mental protuberance forward about 2.5 mm, puts pogonion on (0,-0.102,-0.090), splits the crowns into Teeth_Upper/Lower, then voxel remesh, smoothing and decimation for a clean clay-model look (no sutures, pits or foramina, per the art direction). Skull 55k tris, mandible 17k, teeth about 3k each.
- skin.py: distance field around the bone with forensic tissue depths (glabella 5.5 mm, pogonion 11.5, mid-masseter 19 and so on), plus eyes, nose, lips, ears and neck, meshed with OpenVDB. 15k verts. Reads as a smooth mannequin shell; nose and lips are deliberately soft.
- keys.py: same four keys; the JawWidth centre follows the new gonion (about ±47 mm). No chin subdivision needed any more.
- ao.py: soft ray-cast AO plus a faint cavity term and a very gentle warm drift, on bone and teeth.
- GLB 1.4 MB (meshopt). Imported custom normals are stripped so the exporter does not split vertices.

## Web changes
- anatomy.ts: gonion targets moved to the new mandible; osteotomy side test uses the arch centre z 0.06; the midline and profile take the longest kept run across all contour pieces (the nose split the iso-line).
- materials.ts: enamel uses the baked vertex colour and sits close to the bone tone so the crown cut does not read as a seam.

## Verified (9 Dec)
- Offline check with the project's own modules (vite ssrLoadModule + GLTFLoader on the shipped GLB): all meshes and morphs load; pogonion at +10 mm moves exactly +10.0 mm in +Z (readout 38 to 48), -6 gives 32; profile 65 points, midline 204, osteotomy 161; labiomental raw 165 to 129, monotone over -6..+10.
- One browser screenshot of the dev page on the first scan import (before smoothing): head in frame, handles, ruler and readout drawn, console clean. tsc and npm run build pass.

## Not verified
- Browser checks of the final GLB (main page panel, Skin and Bone sliders, console, framing) could not be rerun: page loads were blocked by the session's permission classifier after the scan was integrated. Run them before shipping.
- Renderer look (stage.ts lighting) was not retuned this pass, since it could not be checked in a browser.

## Plates
- render_rig.py + render_set.py (Blender 5 EEVEE, exposure 0, 128 samples). Eight 1600x2000 plates in public/work as AVIF and WebP (400 KB total). Coral fracture line on revolving-door and durian 'before'. Never save head.blend after running the rig.
- Known weak spots: the chin cleft on 'midline after' is subtle; the neck shell reads as dark glass; the nose shell shows a hook in profile; the crown cut is still faintly visible up close.

---

# Earlier status (8 Dec 2026)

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
