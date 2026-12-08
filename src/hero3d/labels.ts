// Small mono labels for the planning overlay: canvas text on a sprite that
// keeps a constant on-screen size. Text is drawn at device resolution so it
// stays crisp at DPR 2.

import { CanvasTexture, LinearFilter, Sprite, SpriteMaterial, SRGBColorSpace, Vector2 } from 'three';

const FONT_FAMILY = '"Geist Mono", ui-monospace, Menlo, monospace';

export class Label {
  readonly sprite: Sprite;
  private canvas = document.createElement('canvas');
  private ctx = this.canvas.getContext('2d')!;
  private texture: CanvasTexture;
  private text = '';
  private cssW = 0;
  private cssH = 0;

  /**
   * @param anchor sprite centre, 0..1 in each axis (0,0 = bottom-left at the point)
   */
  constructor(private px: number, private color: string, anchor = new Vector2(0.5, 0.5), private weight = 500) {
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.minFilter = LinearFilter;
    this.texture.generateMipmaps = false;
    const material = new SpriteMaterial({
      map: this.texture, transparent: true, depthTest: false, depthWrite: false, sizeAttenuation: false,
    });
    this.sprite = new Sprite(material);
    this.sprite.center.copy(anchor);
    this.sprite.renderOrder = 30;
  }

  get value() { return this.text; }

  set(text: string, color = this.color, dpr = Math.min(2, devicePixelRatio || 1)) {
    if (text === this.text && color === this.color) return;
    this.text = text;
    this.color = color;
    const font = `${this.weight} ${this.px * dpr}px ${FONT_FAMILY}`;
    this.ctx.font = font;
    const w = Math.ceil(this.ctx.measureText(text).width) + 4 * dpr;
    const h = Math.ceil(this.px * 1.3 * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      // A resized canvas needs a new GPU texture of the new size.
      this.texture.dispose();
    }
    const g = this.ctx;
    g.clearRect(0, 0, w, h);
    g.font = font;
    g.fillStyle = color;
    g.textBaseline = 'middle';
    g.fillText(text, 2 * dpr, h / 2);
    this.texture.needsUpdate = true;
    this.cssW = w / dpr;
    this.cssH = h / dpr;
  }

  /** Keep the label `cssW x cssH` pixels on screen for a camera of this fov and viewport height. */
  fit(fovDeg: number, viewportH: number) {
    const k = (2 * Math.tan((fovDeg * Math.PI) / 360)) / viewportH;
    this.sprite.scale.set(this.cssW * k, this.cssH * k, 1);
  }

  dispose() {
    this.texture.dispose();
    this.sprite.material.dispose();
  }
}
