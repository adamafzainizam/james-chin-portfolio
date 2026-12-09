# hero3d status (10 Dec 2026)

## Mirrored gonions and slider control (commits 1113ffb, 465e597)
- The gonions are one mirrored pair in state, history and speech (axes gx out/in, gy up/down, gz forward/back; the GLB's per-side keys both take the same value, no re-export). Dragging or keying either ring moves both.
- Selection: click a ring (no drag), Enter on a focused handle, or the panel's None / Chin / Gonions / Chin cleft control. Escape, a tap on empty space or None clears it. Selected rings are filled and emphasised.
- The panel shows a slider per axis of the selection (Chin: Height, Shift, with Projection staying the top slider; Gonions: Width, Up/down, Forward/back; Chin cleft: Depth 0 to 3.5 mm, the switch sets 2 mm). Two-way bound, one undo step per gesture, 0.5 mm steps (Shift 0.25), double-click to zero, zero tick, plain aria-valuetext.
- Verified in Chrome: picker, Enter on the canvas, a click on a gonion ring; sliders move bone, skin and lower teeth; a gonion drag mirrors (both gonions at x ±53.3 mm) and the sliders follow; undo, redo, reset; cleft slider and switch stay in step; console clean; 390 px iframe: sliders in the collapsed sheet, no horizontal overflow. tsc and build pass.
- Not done: humanizer pass on the new labels and announcements; real touch device; at 390 px the bigonial label overlaps the gonion label.

# hero3d status (10 Dec 2026, early)

## Done this pass (commits 96f1300, dd61681, 49377e1)
- Face scan removed completely (src/scan, face.ts, public/mediapipe, @mediapipe/tasks-vision, scan CSS and icons, README lines).
- Shape keys (tools/blender/keys.py), same order on Mandible, Teeth_Lower, Skin: Advance (10 mm), Retract (6 mm), Cleft, ChinHeight, ChinShift, GonionL_X/Y/Z, GonionR_X/Y/Z (10 mm each at influence 1). JawWidth is gone. The skin takes the bone's displacement field (KD neighbours, fade past 14 mm of tissue, relaxed), except Retract, which has a soft-tissue key so a setback flattens the labiomental fold. Ray-parity test: 0 mandible or lower-teeth vertices outside the skin at every tested extreme combination.
- Shipped ranges (src/hero3d/history.ts RANGE): projection -12..+16, height -8..+8 (+ is longer), shift -6..+6 (+ is his left), each gonion x -12..+12 (out), y -8..+8 (up), z -8..+8 (forward). Soft ends (rubberband), snap 0.5 mm on release, flick throw capped at 3 mm.
- Studio: every handle follows the pointer across its three axes (minimum-norm inverse of the screen Jacobian); orbit is blocked while a handle is held. Keyboard: the canvas is the chin; two focusable targets ride over the gonion rings. Left/right forward/back (follows the screen), up/down vertical, PageUp/PageDown sideways, Shift quarter mm, Home neutral, C chin cleft; aria-live summaries. Undo, redo and reset cover every axis. Bigonial span and label in the overlay while a gonion is held or moved.
- Panel: Height, Shift, Bigonial line under the head readout; slider -12..+16 with honest scale. Labiomental now tracks lip and chin points from neutral (monotone -12..+16: 156.9 to 117.3); poster table in src/lib/profile.ts matches; Method copy reads 128.0 at +6.
- Leaner face (skin.py depths: infraorbital 5, zygoma 6.5, buccal 13.5, canine 11.5, masseter 15, smaller and lower masseter and buccal pads). Bone fully covered (min 4.1 mm).
- Framing: wide view offset moved so the chin and ruler clear the panel.
- Plates: all eight re-rendered with the new face. Revolving Door before: deviated jaw, displaced fragment, swelling, jagged coral line. Durian before: three fragments, dent, two coral lines, 3 mm back and 3 mm short; after is neutral, so the dot moves exactly 3.0 mm (solve_projection in render_set.py). Six Millimetres solved to exactly 6.0 mm. Coral marks re-tuned (strength 1.0) so they stay coral under AgX.
- GLB 1.95 MB (meshopt, deltas under 0.05 mm zeroed).

## Verified in Chrome (dev server)
- Console clean on load and after interaction; all resources from localhost:5199 only; GLB loads.
- Slider +10 gives pogonion 48.0, labiomental 121.7; Skin and Bone sliders, Reset, Handles toggle work. Gonion drag and keyboard on the left gonion work with announcements; undo and redo restore all axes. Front view with both gonions out 10 mm: jaw angles visibly flare, skin follows, bigonial 112.5 mm.

## Not verified / open
- Drags are very sensitive on a small head (1:1 under the cursor, about 2 px per mm): judge on a real mouse and on touch.
- Extreme combinations distort a lot (requested ranges); faceting shows in Blender solid view at extremes (the web uses base normals, so less so).
- Midline plate renders the chin cleft at 1.6x key strength (skin groove about 8.8 mm, bone 3.8 mm) while the copy says 2.0 mm depth: needs a decision (copy or plate).
- Not done from the brief: humanizer pass on new copy (keyboard help sentence, readout labels), plates checked side by side on the page and at 390 px, mobile panel height check, light theme and reduced-motion recheck, 404, Lighthouse/perf numbers, placeholder list (james@jameschin.example, github.com placeholder link in footer), dist is 3.3 MB and hero3d chunk 735 kB triggers the Vite large-chunk warning.
- Blender session holds the render rig: never save head.blend now (saved before the rig, after export).

## Pipeline (run in the live Blender, in order)
scan.py, skin.py, keys.py (re-runnable; the skin chin subdivision runs once per skin mesh), ao.py, export.py. Plates: render_rig.py then render_set.py render_all(); flatten onto #0E1512 and encode (ffmpeg libwebp q80, libaom-av1 crf 32 still-picture).

---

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
8. Blender: the zygomatic arch reads as a detached sausage, the ramus/condyle sits away from the skull, and the skin is lumpy at the ears and jaw.
