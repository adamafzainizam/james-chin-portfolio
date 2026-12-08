# Design brief v2: Dr. James Chin, chin specialist

Design read: Experience portfolio for studio hiring reviewers, deadpan clinical-luxury language with a working 3D surgical-planning hero. Dials: variance 8, motion 6, density 3.

## Persona
Dr. James Chin, MBBS, FRCS (Plast), Kuala Lumpur. Does one thing: chins. 14 years, 2,143 procedures. Pronounced cleft chin (mentum cleft) is the clinic mark and the signature procedure, "The Cleft".

## Principle: the interface is the craft (from the brief)
The visitor should feel his craft through the interface, not read about it. UI behaves like surgical instrumentation: millimetre ticks and calipers on measurements, dashed osteotomy cut lines as section dividers and transitions, strict symmetry, a midline everywhere (the cleft as the axis of the layout), motion that moves "bone under skin" (an element slides while its surface follows a beat later). Straight face throughout: it is simply how his interface works.

## Voice
Singular only: "I" (James speaking) or "Dr. Chin". No "we", "our", "us" in any visible text, alt text or microcopy: this is one person's portfolio, not a clinic or an agency.
Dry. Short sentences. Exact numbers. Treats the chin as the most important structure on the face and never explains why. "I do one thing. It sits 38 millimetres below the lower lip." No exclamation marks, no emoji, no em-dashes.

## Theme and palette (dark surgical theatre, one theme, light variant via prefers-color-scheme and a toggle)
- Ink `#0E1412`, Raised `#151D1A`, Line `#26322D`, Text `#E6EBE7`, Muted `#8C9A93`
- Drape green `#3F8F78` (structure, links, focus)
- Marker coral `#F0714F` (planning marks only: dashed lines, ticks, the cleft indicator, one CTA)
- Light variant: Paper `#EEF1EF` (cool, NOT cream), Ink text `#101815`, same green and coral darkened for contrast
- No purple, no beige, no brass. Single accent rule: coral is the only accent; green is structural neutral-ish.

## Type
Geist Variable (display at heavy tracking-tight, body) + Geist Mono (measurements, case codes). No serif. Emphasis by weight/italic of the same family. Inter and Instrument Serif are banned.

## Shape
One radius system: 2px on controls and cards (clinical, sharp), 999px only for the slider thumb.

## Structure (RE-SCOPED 8 Dec: this is a PORTFOLIO of James Chin's work, not a clinic website)
The assignment asks for a creative portfolio for a persona. James is a surgeon-as-sculptor; his portfolio is his body of work. Clinic mechanics (booking, pricing, procedure catalogues, patient intake) are OUT.
1. Hero: asymmetric split. Name and one deadpan line left; the 3D skull + mandible + translucent skin "studio" right, with the projection slider and play handles. Fits 100dvh. No scroll cue.
2. Selected Work: four portfolio pieces (two aesthetic, two accident reconstructions, see LORE.md) shown as projects (title, year, technique, a measured result such as "+6 mm projection", short process note), each with a before/after drag compare rendered in Blender from synthetic models (no real people), each pair carrying a deadpan consent line. GSAP horizontal pinned rail, reduced-motion falls back to a vertical list. Procedure types appear as the technique on each project, not as a service menu.
3. About: big plain-type numerals (14 years, 2,143 procedures, 0 other body parts), the single sincere line, and the logo-is-his-chin reveal.
4. Method: a short three-step strip (Measure, Plan, Move the bone) that ties to the 3D studio, no cards.
5. Contact: minimal. Email address and a three-field enquiry form ("Commission a chin"), client-side only. No booking, no self-assessment, no pricing.
6. Footer: fictional statement, repo link, theme toggle. 404 joke kept.
Cut for scope: consultation booking flow, self-assessment step, procedures catalogue section, any "clinic" language (appointments, fees, patients' reviews).

## 3D hero (Blender -> GLB -> Three.js)
Three layers, modelled in Blender: a skull (cranium + maxilla), a mandible with a prominent chin (mentum), and a translucent skin shell around both. Shape keys: `Advance`, `Retract`, `Cleft` on the mandible chin AND matching soft-tissue keys on the skin shell, plus `JawWidth`. The slider moves bone and skin together, so you see the bone move under the soft tissue. Skin shell is see-through (fresnel rim, back-face fade) so the bone reads clearly. Coral planning lines (dashed osteotomy cut line across the mentum, measurement ticks, pogonion marker) are drawn in 3D in Three.js. Mono readout: pogonion position in mm and labiomental angle derived from the key influence. Orbit with damping and limits; lazy-loaded chunk; static poster fallback; reduced motion stops auto-rotate.

Module contract (`src/hero3d/index.ts`): `mountHero(el: HTMLElement, opts): Hero` where `Hero = { setProjection(mm: number): void; setCleft(on: boolean): void; setSkin(opacity: number): void; onMeasure(cb: (m: {pogonionMm: number; labiomentalDeg: number}) => void): void; dispose(): void }`.

## Play mode (interactive editing)
Direct manipulation, not just sliders. Coral handle rings sit on the pogonion (drag forward/back = advancement/retraction), the gonial angles (drag out/in = jaw width) and the cleft (click toggles, drag depth). Sliders mirror every handle for keyboard and screen-reader users. Undo/redo, reset, and "Save my profile" (PNG of the current view with the readout). Haptic-feeling springs on release.

## Scan my face (stretch feature, on-device only)
Button "Scan my face" opens camera permission flow with a plain-language privacy line: runs in your browser, nothing uploaded or stored. MediaPipe Face Landmarker (self-hosted wasm and model in public/, no third-party requests) produces 468 landmarks; the captured frame is mapped onto the canonical face mesh as texture; that mesh replaces the generic translucent skin and the skull/mandible scale to fit its jaw width and chin height. The same chin handles then edit the visitor's own face. Honest labelling: "face-mapped from one camera frame, an estimate, not a medical scan". Fallback without camera: "Try a sample face" (a public-domain or generated synthetic image). The visitor's image never leaves the tab; closing the scan frees the camera and the texture.

Contracts:
- `src/scan/index.ts`: `startScan(host: HTMLElement): Promise<FaceMesh | null>` and `scanFromImage(img: ImageBitmap): Promise<FaceMesh | null>`, `FaceMesh = { positions: Float32Array /*468*3, metres, head-centred, front=-Y, up=+Z*/; uvs: Float32Array; indices: Uint16Array; texture: ImageBitmap; chinIdx: number[]; jawIdx: number[]; jawWidthM: number; chinHeightM: number }`.
- Extra Hero methods: `loadFace(mesh: FaceMesh): void`, `clearFace(): void`, `setHandlesVisible(on: boolean): void`, `undo(): void`, `redo(): void`, `reset(): void`, `snapshot(): Promise<Blob>`.

## Motion (every animation motivated)
Hero entry (hierarchy), slider-to-model coupling (feedback), procedure rail pin (storytelling), case stack (storytelling), button press (feedback). One marquee at most, probably none. No cursor effects.

## Humour budget (six jokes, all deadpan)
The cleft as logo and procedure; "I do one thing"; exactness about millimetres; a patient testimonial about a chin; a 404 titled "No chin found"; the footer disclaimer ("Dr. Chin is fictional. His chin is not.").

## Craft gates
360px to 4K, keyboard accessible, visible focus, reduced motion, WCAG AA, clean console, Lighthouse 90+, fonts self-hosted, 3D lazy loaded, `min-h-[100dvh]`, no hand-rolled icon SVG paths (use Phosphor), no fake-precise spec tables.
