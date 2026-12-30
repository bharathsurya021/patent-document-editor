/** Minimal TrueType reader: which characters a font has, and how wide they are. */
export class FontFile {
  private readonly view: DataView;
  private readonly tables = new Map<string, number>();
  private readonly glyphs = new Map<number, number>();
  private readonly unitsPerEm: number;
  private readonly metricCount: number;

  constructor(base64: string) {
    const bytes = Uint8Array.from(atob(base64), (character) => character.charCodeAt(0));
    this.view = new DataView(bytes.buffer);
    for (let i = 0; i < this.view.getUint16(4); i++) {
      const record = 12 + i * 16;
      const tag = String.fromCharCode(...bytes.subarray(record, record + 4));
      this.tables.set(tag, this.view.getUint32(record + 8));
    }
    this.unitsPerEm = this.view.getUint16(this.table('head') + 18);
    this.metricCount = this.view.getUint16(this.table('hhea') + 34);
    this.readCharacterMap();
  }

  has(character: string): boolean {
    return this.glyphs.has(character.codePointAt(0) ?? -1);
  }

  /** Width of `text` at the given size, without kerning. */
  widthOf(text: string, size: number): number {
    let units = 0;
    for (const character of text) {
      const glyph = this.glyphs.get(character.codePointAt(0) ?? -1) ?? 0;
      units += this.view.getUint16(this.table('hmtx') + Math.min(glyph, this.metricCount - 1) * 4);
    }
    return (units / this.unitsPerEm) * size;
  }

  private table(tag: string): number {
    const offset = this.tables.get(tag);
    if (offset === undefined) throw new Error(`Font has no ${tag} table`);
    return offset;
  }

  private readCharacterMap() {
    const cmap = this.table('cmap');
    for (let i = 0; i < this.view.getUint16(cmap + 2); i++) {
      const at = cmap + this.view.getUint32(cmap + 4 + i * 8 + 4);
      const format = this.view.getUint16(at);
      if (format === 4) this.readSegments(at);
      if (format === 12) this.readGroups(at);
    }
  }

  private readSegments(at: number) {
    const { view } = this;
    const size = view.getUint16(at + 6);
    const [ends, starts, deltas, offsets] = [at + 14, at + 16 + size, at + 16 + size * 2, at + 16 + size * 3];
    for (let i = 0; i < size; i += 2) {
      const start = view.getUint16(starts + i);
      const end = view.getUint16(ends + i);
      const delta = view.getUint16(deltas + i);
      const offset = view.getUint16(offsets + i);
      for (let code = start; code <= end && code !== 0xffff; code++) {
        const raw = offset ? view.getUint16(offsets + i + offset + (code - start) * 2) : code;
        const glyph = offset && raw === 0 ? 0 : (raw + delta) & 0xffff;
        if (glyph) this.glyphs.set(code, glyph);
      }
    }
  }

  private readGroups(at: number) {
    for (let i = 0; i < this.view.getUint32(at + 12); i++) {
      const group = at + 16 + i * 12;
      const start = this.view.getUint32(group);
      const first = this.view.getUint32(group + 8);
      for (let code = start; code <= this.view.getUint32(group + 4); code++) {
        this.glyphs.set(code, first + code - start);
      }
    }
  }
}
