import { describe, expect, it, vi } from 'vitest';
import { WebGL2TileCache } from './webgl2-tile-cache';

function createMockGl() {
  let nextId = 1;
  return {
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    RGBA8: 0x8058,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    UNPACK_ROW_LENGTH: 0x0cf2,
    UNPACK_SKIP_PIXELS: 0x0cf4,
    UNPACK_SKIP_ROWS: 0x0cf3,
    createTexture: vi.fn(() => ({ id: nextId++ }) as unknown as WebGLTexture),
    bindTexture: vi.fn(),
    pixelStorei: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    texSubImage2D: vi.fn(),
    deleteTexture: vi.fn(),
  } as unknown as WebGL2RenderingContext;
}

describe('WebGL2TileCache', () => {
  it('formats layer-tile keys consistently including negative coords', () => {
    expect(WebGL2TileCache.makeKey(0, -1, 3)).toBe('0:-1:3');
  });

  it('evicts least-recently-used tiles when exceeding maxEntries', () => {
    const gl = createMockGl();
    const cache = new WebGL2TileCache(gl, 512, 3);

    cache.beginFrame();
    cache.ensureTile('0:0:0');
    cache.ensureTile('0:1:0');
    cache.ensureTile('0:2:0');

    // Touch oldest entry so '0:1:0' becomes LRU.
    cache.beginFrame();
    cache.touch('0:0:0');

    cache.ensureTile('0:3:0');
    expect(cache.size).toBe(3);
    expect(cache.has('0:1:0')).toBe(false);
    expect(cache.keys()).toEqual(['0:2:0', '0:0:0', '0:3:0']);
    expect(gl.deleteTexture).toHaveBeenCalledTimes(1);

    cache.dispose();
    expect(cache.size).toBe(0);
    expect(gl.deleteTexture).toHaveBeenCalledTimes(4);
  });

  it('uploads sub-rectangles via texSubImage2D and supports explicit eviction', () => {
    const gl = createMockGl();
    const cache = new WebGL2TileCache(gl, 512, 8);
    const data = new Uint8Array(16);

    expect(cache.uploadSubRect('0:-1:0', 10, 20, 2, 2, data)).toBe(true);
    expect(gl.texSubImage2D).toHaveBeenCalledTimes(1);
    expect(cache.evict('0:-1:0')).toBe(true);
    expect(cache.evict('0:-1:0')).toBe(false);
  });

  it('uploads sub-rects zero-copy from a full tile buffer and resets unpack params', () => {
    const gl = createMockGl();
    const cache = new WebGL2TileCache(gl, 512, 8);
    const fullBuffer = new Uint8Array(512 * 512 * 4);

    expect(cache.uploadSubRectFromTileBuffer('0:0:0', 500, 10, 20, 20, fullBuffer)).toBe(false);
    expect(cache.uploadSubRectFromTileBuffer('0:0:0', 16, 32, 64, 48, fullBuffer)).toBe(true);

    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_ROW_LENGTH, 512);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_SKIP_PIXELS, 16);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_SKIP_ROWS, 32);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_ROW_LENGTH, 0);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_SKIP_PIXELS, 0);
    expect(gl.pixelStorei).toHaveBeenCalledWith(gl.UNPACK_SKIP_ROWS, 0);
    expect(gl.texSubImage2D).toHaveBeenCalledWith(
      gl.TEXTURE_2D,
      0,
      16,
      32,
      64,
      48,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      fullBuffer,
    );
  });
});
