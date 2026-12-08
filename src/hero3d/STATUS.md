# hero3d status (9 Dec 2026, late)

## Fixed in this pass (user feedback)
- Skin and Bone sliders: each changes only its own layer, smoothly, at any combination. Draw order is explicit: renderOrder 1 skin far layer (back faces and front faces beyond the head centre), 2 a depth-only pass of skull, mandible and teeth at every Bone value, 3 bone and teeth colour (always in the transparent pass, faded by opacity alone, no flag flips), 10 skin near layer, 20+ overlay. The near and far split is a `layer` option of shellMaterial; the studio feeds uCenterDepth every frame. Also fixed: Skin could get stuck at 0 for good (the entry-beat test read 0 as not yet entered).
- Teeth at Bone 0: the teeth materials were already fading; the visible "teeth" were the skin shell wrapping the teeth through an open mouth slit. skin.py now seals the interior (flood fill through free space at least 2.2 mm from the surface, then grown back), so no inner surface lines the mouth, nose or orbits.
- Teeth: closed solids from the jaw's distance field (scan.py), crowns 0.15 mm proud of the bone, roots 1.85 mm inside it, blurred for smooth crowns. The bite is closed by a rotation about the condyles plus a 7 mm backward slide (the CT mouth was open, condyles forward): overbite 1.75 mm, overjet 2.4 mm. Teeth_Lower carries the mandible's four keys with the same weights and shares its influence array in the studio.
- Soft tissue rebuilt (skin.py): tissue depths re-placed on the bone, a closing pass that fills temple and cheek hollows (chin held out so it stays on the bone), eyes with lids, a wedge nose with tip and nostril wings, lips with a closed mouth line, an ear, a floor of the mouth that joins jaw and neck, a tapered neck that slopes back with no side lumps, at least 4.5 mm of cover everywhere (0 bone vertices outside the shell). Shell shader: warm tone, softer fresnel, faint slice lines.
- Chin cleft: wider and deeper on the skin (5.5 mm, local subdivision at the chin so the groove spans about 400 vertices), slightly stronger on the bone.
- Selected Work plates: the `<img>` had no sizing (the frame showed the top-left of a 1600x2000 image). Fixed in style.css; all eight plates re-rendered with the whole head and neck, coral reference marks, no clipped highlights. Front pairs start the divider at 30% (WorkPair.start).

## Verified (Chrome, dev server, 9 Dec)
- Slider grid Skin x Bone at 0, 25, 50, 100: no popping, no holes, each slider independent; also after Projection +10.
- Projection +10: pogonion vertex moves +10.00 mm in +Z (101.93 to 111.93 mm), readout 38.0 to 48.0, labiomental 116.4. Lower teeth share the mandible influences.
- Chin cleft switch works; groove visible on the hero chin up close and on the Midline after plate.
- Work section at desktop width and at 390 px (iframe): plates fill the frame, chin and marks visible, no horizontal overflow.
- Console clean on load. tsc and npm run build pass. GLB 1.58 MB.

## Not verified / known
- Real mobile device and other browsers. Window resizing in Chrome did not apply, so mobile was checked in a 390 px iframe.
- The face is sound in profile and three-quarter; the front view still reads as a simplified clay head (lids are heavy, nose a little narrow).
- The Midline after plate renders the chin cleft at 1.6x the hero's key strength so it reads at page size.
- Face scan layer (face.ts) still draws all faces in one pass (layer 'all'); it was not retested.

## Pipeline (run in the live Blender, in order)
scan.py, skin.py, keys.py (re-runnable), ao.py, export.py. Plates: render_rig.py then render_set.py render_all(); flatten onto #0E1512 and encode (ffmpeg libwebp q80, libaom-av1 crf 32). Never save head.blend after the render rig.

---

# Earlier status (9 Dec 2026)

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
