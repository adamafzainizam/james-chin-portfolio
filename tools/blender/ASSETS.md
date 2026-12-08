# Third-party assets

## ATTRIBUTION: skull and mandible

The bone in `public/models/head.glb` and the plate renders is derived from:

- Title: Visible Human Male Skull
- Source: NIH 3D, entry 3DPX-012260, https://3d.nih.gov/entries/3DPX-012260
- Submitted by: K. Browne (NIH 3D), segmented from CT data of the Visible Human Project, US National Library of Medicine
- Licence: CC BY, as listed on the entry and in its API record. The entry names no version; link the entry itself in the credit.
- File used: `vhm_skull_0-nih3d.fbx` (19,418,556 bytes, sha256 14970545363414058a163452291fce93d616a84e63efdd3dc4cbcdfd20948a8a), downloaded 9 Dec 2026
- Changes: reoriented and rescaled (vertical CT spacing corrected), mandible re-centred on the midline, tooth crowns split into separate meshes, decimated, per-vertex occlusion baked. The soft-tissue shell, shape keys, render rig and plates are original work.

Credit line for the site footer and README:

> Skull and mandible adapted from "Visible Human Male Skull" (NIH 3D, 3DPX-012260), from the NLM Visible Human Project, licensed CC BY. Modified. (link: https://3d.nih.gov/entries/3DPX-012260)

The source file is not in the repo. To rebuild, download it from the entry above into `tools/blender/source/` (git-ignored) and run the pipeline: scan.py, skin.py, keys.py, ao.py, export.py.
