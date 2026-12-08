# Design brief: Dr. James Chin, chin specialist

Fictional. Straight-faced. The humour lives in the commitment, never in winking.

## Persona
Dr. James Chin, MBBS, FRCS (Plast). Kuala Lumpur surgeon who does one thing: chins (genioplasty and mentoplasty). Fourteen years, ~2,100 cases, zero other body parts, on purpose. He has a pronounced cleft chin (mentum cleft). It is the clinic's logo, his signature procedure ("The Cleft", a carefully preserved or created midline dimple) and the reason patients trust him. Never reference any cartoon character.

## Voice
Dry clinical luxury. Short sentences. Precise numbers. Treats the chin as the most important structure on the face and never explains why. Sample: "We do one thing. It is 38 millimetres below the lower lip." No exclamation marks. No emoji.

## Palette (no purple, no neon gradients)
- Paper `#F1EDE4`, Ink `#14201E`, Drape green `#2F6F5E`, Marker coral `#E2664B` (surgical skin-marking lines), Bone `#D9D2C3`.
- Coral is used only for planning marks: dashed incision lines, measurement ticks, the cleft indicator.

## Type
Instrument Serif (display, large, tight) · Inter Tight (body) · Geist Mono (measurements, labels, case numbers).

## Structure
1. **Hero:** big serif name, live 3D mandible (Three.js). Slider "Projection, mm" (-6 to +10) advances/retracts the chin; mono readout updates (pogonion position, labiomental angle). Cleft toggle.
2. **Practice:** backstory in numbers (years, cases, millimetres). One deadpan paragraph about the cleft.
3. **Procedures:** Advancement, Reduction, Sliding genioplasty, Cleft refinement ("The Cleft"). Each a card with a tiny profile diagram that morphs on hover/focus.
4. **Case files:** 4 cases, fictional initials only, profile silhouettes (SVG, generated), before/after slider, short clinical notes.
5. **Consultation:** a mock booking form (no backend, fully client-side) with a "Profile self-assessment" step.
6. **Footer:** small fictional-clinic disclaimer, built-with note, repo link.

## 3D
Stylised low-poly/wireframe mandible, lit like a surgical planning view; coral planning marks drawn over it. Slider moves chin vertices with smooth falloff; cleft is a vertex displacement at the midline, toggleable. Orbit controls with limits; auto-rotate stops on interaction; static fallback image if WebGL is unavailable.

## Craft requirements
Responsive (360px to 4K), keyboard accessible with visible focus, `prefers-reduced-motion` respected, WCAG AA contrast, no console errors, Lighthouse perf target 90+, fonts self-hosted, 3D chunk lazy-loaded, no stock templates.

## Humour budget
Keep to a handful of precise jokes: the cleft as logo and procedure, "we do one thing", measurement obsession, a testimonial about a chin, a 404 titled "No chin found". Everything else plays serious.
