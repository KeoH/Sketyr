export interface TileCacheEntry {
  key: string;
  texture: WebGLTexture;
  lastUsedFrame: number;
}

/**
 * LRU GPU texture cache for `512×512` premultiplied RGBA8 canvas tiles.
 * Wired as the foundation for Phase 1 incremental `texSubImage2D` dirty-rect uploads.
 */
export class WebGL2TileCache {
  private readonly entries = new Map<string, TileCacheEntry>();
  private frameCounter = 0;

  constructor(
    private readonly gl: WebGL2RenderingContext | null,
    readonly tileSize = 512,
    readonly maxEntries = 256,
  ) {}

  static makeKey(layerIdx: number, tx: number, ty: number): string {
    return `${layerIdx}:${tx}:${ty}`;
  }

  get size(): number {
    return this.entries.size;
  }

  beginFrame(): void {
    this.frameCounter += 1;
  }

  has(key: string): boolean {
    return this.entries.has(key);
  }

  touch(key: string): TileCacheEntry | null {
    const entry = this.entries.get(key);
    if (!entry) return null;
    entry.lastUsedFrame = this.frameCounter;
    // Refresh insertion order to keep most-recently-used at the tail.
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry;
  }

  ensureTile(key: string): TileCacheEntry | null {
    const existing = this.touch(key);
    if (existing) return existing;
    if (!this.gl) return null;

    const texture = this.gl.createTexture();
    if (!texture) return null;

    this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MIN_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_MAG_FILTER, this.gl.LINEAR);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_S, this.gl.CLAMP_TO_EDGE);
    this.gl.texParameteri(this.gl.TEXTURE_2D, this.gl.TEXTURE_WRAP_T, this.gl.CLAMP_TO_EDGE);
    this.gl.texImage2D(
      this.gl.TEXTURE_2D,
      0,
      this.gl.RGBA8,
      this.tileSize,
      this.tileSize,
      0,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      null,
    );

    const entry: TileCacheEntry = {
      key,
      texture,
      lastUsedFrame: this.frameCounter,
    };
    this.entries.set(key, entry);
    this.pruneToMax(this.maxEntries);
    return entry;
  }

  uploadSubRect(
    key: string,
    x: number,
    y: number,
    width: number,
    height: number,
    pixels: ArrayBufferView,
  ): boolean {
    if (!this.gl) return false;
    const entry = this.ensureTile(key);
    if (!entry) return false;

    this.gl.bindTexture(this.gl.TEXTURE_2D, entry.texture);
    this.gl.texSubImage2D(
      this.gl.TEXTURE_2D,
      0,
      x,
      y,
      width,
      height,
      this.gl.RGBA,
      this.gl.UNSIGNED_BYTE,
      pixels,
    );
    return true;
  }

  /**
   * Zero-copy sub-rectangle upload directly from a full `tileSize×tileSize` RGBA8
   * buffer (e.g. a live view into WASM linear memory) using WebGL2 unpack parameters.
   */
  uploadSubRectFromTileBuffer(
    key: string,
    x: number,
    y: number,
    width: number,
    height: number,
    fullTilePixels: ArrayBufferView,
  ): boolean {
    if (!this.gl) return false;
    if (
      width <= 0 ||
      height <= 0 ||
      x < 0 ||
      y < 0 ||
      x + width > this.tileSize ||
      y + height > this.tileSize
    ) {
      return false;
    }

    const entry = this.ensureTile(key);
    if (!entry) return false;

    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, entry.texture);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, this.tileSize);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, x);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
    try {
      gl.texSubImage2D(
        gl.TEXTURE_2D,
        0,
        x,
        y,
        width,
        height,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        fullTilePixels,
      );
    } finally {
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    }
    return true;
  }

  evict(key: string): boolean {
    const entry = this.entries.get(key);
    if (!entry) return false;
    this.entries.delete(key);
    this.gl?.deleteTexture(entry.texture);
    return true;
  }

  /** Evicts least-recently-used textures until cache size <= `limit`. Returns evicted count. */
  pruneToMax(limit: number): number {
    const target = Math.max(0, limit);
    let evicted = 0;
    for (const [key, entry] of this.entries) {
      if (this.entries.size <= target) break;
      this.entries.delete(key);
      this.gl?.deleteTexture(entry.texture);
      evicted += 1;
    }
    return evicted;
  }

  keys(): string[] {
    return Array.from(this.entries.keys());
  }

  dispose(): void {
    for (const entry of this.entries.values()) {
      this.gl?.deleteTexture(entry.texture);
    }
    this.entries.clear();
  }
}
