// Landmark index sets on MediaPipe's 468-point canonical face mesh.
// Checked by eye on the debug overlay in src/scan/dev.html (chin set in coral,
// jaw contour in green) against the sample face and the canonical mesh.

/** Chin and menton region: the soft tissue the chin handles should move.
 *  Lower lip fold (17-18) down to menton (152) and out along the mandible to
 *  the front of the masseter (58 / 288). */
export const CHIN_IDX: number[] = [
  // midline, lip fold to menton
  17, 18, 200, 199, 175, 152,
  // inner ring around the mentum
  83, 313, 182, 406, 201, 421, 194, 418, 32, 262, 208, 428, 171, 396, 140, 369,
  // outer jaw contour around the chin
  148, 377, 176, 400, 149, 378, 150, 379, 136, 365, 172, 397, 58, 288,
];

/** Jawline contour, subject's right ear (234) round the menton (152) to the
 *  subject's left ear (454). Ordered, so it can be drawn as a polyline. */
export const JAW_IDX: number[] = [
  234, 93, 132, 58, 172, 136, 150, 149, 176, 148, 152,
  377, 400, 378, 379, 365, 397, 288, 361, 323, 454,
];

/** Named landmarks used by the geometry and the alignment guide. */
export const LM = {
  noseTip: 1,
  lowerLipCentre: 17,
  menton: 152,
  forehead: 10,
  faceRight: 234, // subject's right side, image left on an unmirrored frame
  faceLeft: 454,
  rightEyeOuter: 33, rightEyeInner: 133,
  leftEyeOuter: 263, leftEyeInner: 362,
  /** Iris centres, only present in the 478-point output. */
  rightIris: 468, leftIris: 473,
} as const;
