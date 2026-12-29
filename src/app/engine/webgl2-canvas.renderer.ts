import type {
  BlendMode,
  CameraState,
  FloatingSelectionState,
  LayerState,
  PaperState,
  ReferencesState,
  TileRangeState,
} from '../core/models';
import { WebGL2TileCache } from './webgl2-tile-cache';

const VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

out vec2 v_uv;

void main() {
  // Fullscreen triangle (zero vertex buffer needed)
  vec2 pos = vec2(
    (gl_VertexID == 1) ? 3.0 : -1.0,
    (gl_VertexID == 2) ? 3.0 : -1.0
  );
  v_uv = pos * 0.5 + 0.5;
  gl_Position = vec4(pos, 0.0, 1.0);
}
`;

// Implements exact inverse of `sketyr_core::camera::Camera::world_to_screen`
// plus procedural world-space paper grain, adaptive infinite grid, origin axes,
// optional `512×512` tile-boundary debug overlay, and Silhouette Test backdrop.
const PAPER_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform vec2 u_viewport;
uniform vec2 u_pan;
uniform float u_zoom;
uniform float u_rotation;
uniform float u_flip_x;

uniform vec3 u_paper_color;
uniform float u_grain_enabled;
uniform float u_grain_intensity;
uniform float u_grid_enabled;
uniform float u_grid_spacing;
uniform float u_show_tile_grid;
uniform float u_tile_size;
uniform float u_silhouette_mode;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float valueNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);

  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));

  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

vec2 screenToWorld(vec2 screenPos) {
  vec2 center = u_viewport * 0.5;
  vec2 f = (screenPos - center) / max(u_zoom, 0.0001);
  vec2 r = vec2(mix(f.x, -f.x, u_flip_x), f.y);
  float s = sin(u_rotation);
  float c = cos(u_rotation);
  vec2 d = vec2(r.x * c + r.y * s, -r.x * s + r.y * c);
  return u_pan + d;
}

float gridLineAlpha(vec2 worldPos, float spacing, float lineWidthPx) {
  vec2 cell = abs(fract(worldPos / spacing - 0.5) - 0.5) * spacing;
  float distPx = min(cell.x, cell.y) * u_zoom;
  return 1.0 - smoothstep(lineWidthPx - 0.5, lineWidthPx + 0.5, distPx);
}

void main() {
  if (u_silhouette_mode > 0.5) {
    fragColor = vec4(0.9137, 0.9255, 0.9451, 1.0);
    return;
  }

  vec2 screenPos = vec2(v_uv.x * u_viewport.x, (1.0 - v_uv.y) * u_viewport.y);
  vec2 worldPos = screenToWorld(screenPos);
  vec3 color = u_paper_color;
  float luma = dot(color, vec3(0.299, 0.587, 0.114));
  float isLight = step(0.5, luma);

  if (u_grain_enabled > 0.5 && u_grain_intensity > 0.001) {
    float n1 = valueNoise(worldPos * 0.18);
    float n2 = valueNoise(worldPos * 0.55 + vec2(17.3, 9.1));
    float grain = (n1 * 0.6 + n2 * 0.4) - 0.5;
    float zoomFade = smoothstep(0.08, 0.45, u_zoom);
    float strength = mix(0.09, 0.075, isLight) * u_grain_intensity * zoomFade;
    color += vec3(grain * strength);
  }

  if (u_grid_enabled > 0.5) {
    float baseSpacing = max(u_grid_spacing, 8.0);
    float minPixelGap = 14.0;
    float rawLevel = log(minPixelGap / max(baseSpacing * u_zoom, 0.0001)) / log(4.0);
    float level = max(0.0, floor(rawLevel));
    float fade = 1.0 - clamp(rawLevel - level, 0.0, 1.0);

    float minorSpacing = baseSpacing * pow(4.0, level);
    float majorSpacing = minorSpacing * 4.0;

    float minorA = gridLineAlpha(worldPos, minorSpacing, 0.85) * 0.085 * mix(1.0, fade, step(0.0, rawLevel));
    float majorA = gridLineAlpha(worldPos, majorSpacing, 1.0) * 0.16;

    vec3 lineColor = mix(vec3(0.75, 0.82, 0.96), vec3(0.16, 0.20, 0.28), isLight);
    color = mix(color, lineColor, clamp(max(minorA, majorA), 0.0, 0.45));
  }

  float axisDistX = abs(worldPos.y) * u_zoom;
  float axisDistY = abs(worldPos.x) * u_zoom;
  float xAxis = (1.0 - smoothstep(0.6, 1.5, axisDistX)) * 0.52;
  float yAxis = (1.0 - smoothstep(0.6, 1.5, axisDistY)) * 0.52;
  color = mix(color, vec3(0.96, 0.62, 0.04), xAxis);
  color = mix(color, vec3(0.22, 0.74, 0.97), yAxis);

  float originDist = length(worldPos) * u_zoom;
  float originDot = 1.0 - smoothstep(2.5, 4.0, originDist);
  color = mix(color, mix(vec3(0.92, 0.95, 1.0), vec3(0.08, 0.10, 0.15), isLight), originDot * 0.85);

  if (u_show_tile_grid > 0.5) {
    float tileA = gridLineAlpha(worldPos, u_tile_size, 1.15);
    vec3 tileColor = mix(vec3(0.22, 0.74, 0.97), vec3(0.06, 0.48, 0.78), isLight);
    color = mix(color, tileColor, tileA * 0.48);
  }

  vec2 centeredUv = v_uv - 0.5;
  float vig = dot(centeredUv, centeredUv);
  color *= 1.0 - vig * mix(0.18, 0.06, isLight);

  fragColor = vec4(color, 1.0);
}
`;

const TILE_VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

out vec2 v_uv;

uniform vec2 u_viewport;
uniform vec2 u_pan;
uniform float u_zoom;
uniform float u_rotation;
uniform float u_flip_x;
uniform vec2 u_tile_origin;
uniform float u_tile_size;

void main() {
  vec2 corners[6] = vec2[6](
    vec2(0.0, 0.0),
    vec2(1.0, 0.0),
    vec2(0.0, 1.0),
    vec2(0.0, 1.0),
    vec2(1.0, 0.0),
    vec2(1.0, 1.0)
  );
  vec2 uv = corners[gl_VertexID];
  v_uv = uv;

  vec2 worldPos = u_tile_origin + uv * u_tile_size;
  vec2 d = worldPos - u_pan;
  float s = sin(u_rotation);
  float c = cos(u_rotation);
  vec2 r = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  vec2 f = vec2(mix(r.x, -r.x, u_flip_x), r.y);
  vec2 screenPos = u_viewport * 0.5 + f * u_zoom;

  vec2 ndc = vec2(
    (screenPos.x / max(u_viewport.x, 1.0)) * 2.0 - 1.0,
    1.0 - (screenPos.y / max(u_viewport.y, 1.0)) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

const TILE_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_tile_tex;
uniform float u_layer_opacity;
uniform float u_premultiply;

void main() {
  vec4 tex = texture(u_tile_tex, v_uv);
  if (u_premultiply > 0.5) {
    float a = tex.a * u_layer_opacity;
    fragColor = vec4(tex.rgb * a, a);
  } else {
    fragColor = tex * u_layer_opacity;
  }
}
`;

const FLOATING_VERTEX_SHADER_SRC = `#version 300 es
precision highp float;

out vec2 v_uv;

uniform vec2 u_viewport;
uniform vec2 u_pan;
uniform float u_zoom;
uniform float u_rotation;
uniform float u_flip_x;

uniform vec2 u_sel_origin;
uniform vec2 u_sel_size;
uniform vec2 u_sel_pivot;
uniform vec2 u_sel_translate;
uniform vec2 u_sel_scale;
uniform float u_sel_rotation;
uniform vec2 u_sel_flip;

void main() {
  vec2 corners[6] = vec2[6](
    vec2(0.0, 0.0),
    vec2(1.0, 0.0),
    vec2(0.0, 1.0),
    vec2(0.0, 1.0),
    vec2(1.0, 0.0),
    vec2(1.0, 1.0)
  );
  vec2 uv = corners[gl_VertexID];
  v_uv = uv;

  vec2 localWorld = u_sel_origin + uv * u_sel_size;
  vec2 d0 = (localWorld - u_sel_pivot) * u_sel_scale * u_sel_flip;
  float sr = sin(u_sel_rotation);
  float cr = cos(u_sel_rotation);
  vec2 r0 = vec2(d0.x * cr - d0.y * sr, d0.x * sr + d0.y * cr);
  vec2 worldPos = u_sel_pivot + u_sel_translate + r0;

  vec2 d = worldPos - u_pan;
  float s = sin(u_rotation);
  float c = cos(u_rotation);
  vec2 r = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  vec2 f = vec2(mix(r.x, -r.x, u_flip_x), r.y);
  vec2 screenPos = u_viewport * 0.5 + f * u_zoom;

  vec2 ndc = vec2(
    (screenPos.x / max(u_viewport.x, 1.0)) * 2.0 - 1.0,
    1.0 - (screenPos.y / max(u_viewport.y, 1.0)) * 2.0
  );
  gl_Position = vec4(ndc, 0.0, 1.0);
}
`;

// Matches `sketyr_core::compositor` 1:1 (Blue Pencil, Clipping Mask, W3C blend modes, Silhouette).
const COMPOSITE_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_backdrop;
uniform sampler2D u_layer;
uniform sampler2D u_clip_mask;

uniform float u_layer_opacity;
uniform int u_blend_mode; // 0=normal, 1=multiply, 2=screen, 3=overlay
uniform float u_clip_enabled;
uniform float u_clip_base_opacity;
uniform float u_bp_enabled;
uniform vec3 u_bp_color;
uniform float u_bp_strength;
uniform float u_silhouette_mode;

float blendCh(int mode, float b, float s) {
  if (mode == 1) return b * s;
  if (mode == 2) return b + s - b * s;
  if (mode == 3) return (b < 0.5) ? (2.0 * b * s) : (1.0 - 2.0 * (1.0 - b) * (1.0 - s));
  return s;
}

void main() {
  vec4 dst = texture(u_backdrop, v_uv);
  vec4 src = texture(u_layer, v_uv);

  if (src.a <= 0.0001) {
    fragColor = dst;
    return;
  }

  // Non-destructive Blue Pencil tint
  if (u_silhouette_mode < 0.5 && u_bp_enabled > 0.5 && u_bp_strength > 0.001) {
    vec3 straight = clamp(src.rgb / src.a, 0.0, 1.0);
    float luma = dot(straight, vec3(0.299, 0.587, 0.114));
    vec3 tinted = mix(u_bp_color, vec3(1.0), luma * 0.55);
    vec3 outStraight = mix(straight, tinted, u_bp_strength);
    src.rgb = outStraight * src.a;
  }

  float factor = u_layer_opacity;
  if (u_clip_enabled > 0.5) {
    float maskA = texture(u_clip_mask, v_uv).a * u_clip_base_opacity;
    factor *= maskA;
  }

  src *= factor;
  float sa = clamp(src.a, 0.0, 1.0);
  if (sa <= 0.0001) {
    fragColor = dst;
    return;
  }

  if (u_silhouette_mode > 0.5) {
    vec3 sil = vec3(0.0667, 0.0745, 0.0941) * sa;
    float outA = sa + dst.a * (1.0 - sa);
    fragColor = vec4(sil + dst.rgb * (1.0 - sa), outA);
    return;
  }

  float da = clamp(dst.a, 0.0, 1.0);
  float outA = sa + da * (1.0 - sa);

  if (u_blend_mode == 0 || da <= 0.0001) {
    fragColor = vec4(src.rgb + dst.rgb * (1.0 - sa), outA);
    return;
  }

  vec3 b = clamp(dst.rgb / da, 0.0, 1.0);
  vec3 s = clamp(src.rgb / sa, 0.0, 1.0);
  vec3 blended = vec3(
    blendCh(u_blend_mode, b.r, s.r),
    blendCh(u_blend_mode, b.g, s.g),
    blendCh(u_blend_mode, b.b, s.b)
  );
  vec3 outRgb = (1.0 - da) * src.rgb + (1.0 - sa) * dst.rgb + (sa * da) * blended;
  fragColor = vec4(outRgb, outA);
}
`;

const BLIT_FRAGMENT_SHADER_SRC = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_tex;

void main() {
  fragColor = texture(u_tex, v_uv);
}
`;

interface FboTarget {
  fbo: WebGLFramebuffer;
  texture: WebGLTexture;
}

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) / 255,
      parseInt(clean.slice(2, 4), 16) / 255,
      parseInt(clean.slice(4, 6), 16) / 255,
    ];
  }
  return [0x2f / 255, 0x7d / 255, 0xe1 / 255];
}

function blendModeToInt(mode: BlendMode): number {
  switch (mode) {
    case 'multiply':
      return 1;
    case 'screen':
      return 2;
    case 'overlay':
      return 3;
    default:
      return 0;
  }
}

function resolveClipBaseIndex(layers: LayerState[], index: number): number | null {
  if (index <= 0 || !layers[index]?.clippingMask) return null;
  for (let i = index - 1; i >= 0; i--) {
    if (!layers[i].clippingMask) return i;
  }
  return null;
}

export interface TileProvider {
  drainDirtyTiles(): Int32Array | number[];
  getAllocatedVisibleTiles(layerIdx: number, range: TileRangeState): Int32Array | number[];
  getTilePixelsView(layerIdx: number, tx: number, ty: number): Uint8Array | null;
  getTilePixelsViewByUid?(layerUid: number, tx: number, ty: number): Uint8Array | null;
  tileRange: TileRangeState;
  layerCount: number;
  layers?: LayerState[];
  activeLayerIndex?: number;
  floatingSelection?: FloatingSelectionState | null;
  floatingRevision?: number;
  getFloatingSelectionPixelsView?: () => Uint8Array | null;
  references?: ReferencesState;
  referenceBitmaps?: Map<string, ImageBitmap>;
}

export interface RenderParams {
  camera: CameraState;
  paper: PaperState;
  showTileGrid: boolean;
  tileSize: number;
  silhouetteTest?: boolean;
  tileProvider?: TileProvider;
}

export class WebGL2CanvasRenderer {
  private gl: WebGL2RenderingContext | null = null;
  private quadVao: WebGLVertexArrayObject | null = null;

  private paperProgram: WebGLProgram | null = null;
  private paperUniforms: Record<string, WebGLUniformLocation | null> = {};

  private tileProgram: WebGLProgram | null = null;
  private tileUniforms: Record<string, WebGLUniformLocation | null> = {};

  private floatingProgram: WebGLProgram | null = null;
  private floatingUniforms: Record<string, WebGLUniformLocation | null> = {};

  private compositeProgram: WebGLProgram | null = null;
  private compositeUniforms: Record<string, WebGLUniformLocation | null> = {};

  private blitProgram: WebGLProgram | null = null;
  private blitUniforms: Record<string, WebGLUniformLocation | null> = {};

  private accumA: FboTarget | null = null;
  private accumB: FboTarget | null = null;
  private layerFbo: FboTarget | null = null;
  private baseClipFbo: FboTarget | null = null;
  private fboWidth = 0;
  private fboHeight = 0;

  private floatingTex: WebGLTexture | null = null;
  private lastFloatingRev = -1;
  private referenceTextures = new Map<string, WebGLTexture>();
  private tileCache: WebGL2TileCache | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private rafId: number | null = null;
  private pendingParams: RenderParams | null = null;
  private cssWidth = 1;
  private cssHeight = 1;
  private dpr = 1;

  private contextLostHandler = (e: Event) => {
    e.preventDefault();
  };
  private contextRestoredHandler = () => {
    this.tileCache?.dispose();
    this.tileCache = this.gl ? new WebGL2TileCache(this.gl, 512, 256) : null;
    this.floatingTex = null;
    this.lastFloatingRev = -1;
    this.referenceTextures.clear();
    this.disposeFbos();
    this.initPipeline();
    if (this.pendingParams) {
      this.requestRender(this.pendingParams);
    }
  };

  readonly initialized: boolean;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly onResize?: (width: number, height: number) => void,
  ) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      desynchronized: true,
      preserveDrawingBuffer: false,
    });
    if (!gl) {
      this.initialized = false;
      return;
    }

    this.gl = gl;
    this.tileCache = new WebGL2TileCache(gl, 512, 256);
    this.initialized = this.initPipeline();

    canvas.addEventListener('webglcontextlost', this.contextLostHandler);
    canvas.addEventListener('webglcontextrestored', this.contextRestoredHandler);

    this.updateCanvasSize();
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.updateCanvasSize();
        if (this.pendingParams) {
          this.requestRender(this.pendingParams);
        }
      });
      this.resizeObserver.observe(canvas);
    }
  }

  get cache(): WebGL2TileCache | null {
    return this.tileCache;
  }

  get width(): number {
    return this.cssWidth;
  }

  get height(): number {
    return this.cssHeight;
  }

  requestRender(params: RenderParams): void {
    this.pendingParams = params;
    if (this.rafId !== null) return;
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      if (this.pendingParams) {
        this.renderNow(this.pendingParams);
      }
    });
  }

  private renderNow(params: RenderParams): void {
    const gl = this.gl;
    if (
      !gl ||
      !this.quadVao ||
      !this.paperProgram ||
      !this.tileProgram ||
      !this.compositeProgram ||
      !this.blitProgram
    ) {
      return;
    }

    this.ensureFbos(this.canvas.width, this.canvas.height);
    if (!this.accumA || !this.accumB || !this.layerFbo || !this.baseClipFbo) return;
    let readFbo: FboTarget = this.accumA;
    let writeFbo: FboTarget = this.accumB;

    this.tileCache?.beginFrame();
    const provider = params.tileProvider;

    // 1. Sync dirty tiles from WASM linear memory (keyed by stable layer UID)
    if (provider && this.tileCache) {
      const dirty = provider.drainDirtyTiles();
      for (let i = 0; i + 7 < dirty.length; i += 8) {
        const layerUid = dirty[i];
        const tx = dirty[i + 1];
        const ty = dirty[i + 2];
        const x = dirty[i + 3];
        const y = dirty[i + 4];
        const w = dirty[i + 5];
        const h = dirty[i + 6];
        const present = dirty[i + 7];
        const key = WebGL2TileCache.makeKey(layerUid, tx, ty);

        if (present === 0) {
          this.tileCache.evict(key);
        } else {
          const view = provider.getTilePixelsViewByUid
            ? provider.getTilePixelsViewByUid(layerUid, tx, ty)
            : provider.getTilePixelsView(layerUid, tx, ty);
          if (view) {
            this.tileCache.uploadSubRectFromTileBuffer(key, x, y, w, h, view);
          }
        }
      }
    }

    // Sync floating reference textures
    if (provider?.referenceBitmaps) {
      this.syncReferenceBitmaps(provider.referenceBitmaps);
    }

    // Sync floating selection texture if present
    if (provider?.floatingSelection) {
      const sel = provider.floatingSelection;
      const rev = provider.floatingRevision ?? 0;
      if (!this.floatingTex || rev !== this.lastFloatingRev) {
        const view = provider.getFloatingSelectionPixelsView?.();
        if (view) {
          if (!this.floatingTex) {
            this.floatingTex = gl.createTexture();
          }
          if (this.floatingTex) {
            gl.bindTexture(gl.TEXTURE_2D, this.floatingTex);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
            gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
            gl.texImage2D(
              gl.TEXTURE_2D,
              0,
              gl.RGBA8,
              sel.width,
              sel.height,
              0,
              gl.RGBA,
              gl.UNSIGNED_BYTE,
              view,
            );
            this.lastFloatingRev = rev;
          }
        }
      }
    }

    const silMode = params.silhouetteTest ? 1.0 : 0.0;
    const refs = provider?.references;

    // 2. Render Paper background into readFbo
    gl.bindFramebuffer(gl.FRAMEBUFFER, readFbo.fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.paperProgram);
    gl.bindVertexArray(this.quadVao);

    gl.uniform2f(this.paperUniforms['u_viewport'], this.cssWidth, this.cssHeight);
    gl.uniform2f(this.paperUniforms['u_pan'], params.camera.panX, params.camera.panY);
    gl.uniform1f(this.paperUniforms['u_zoom'], params.camera.zoom);
    gl.uniform1f(this.paperUniforms['u_rotation'], params.camera.rotationRad);
    gl.uniform1f(this.paperUniforms['u_flip_x'], params.camera.flipX ? 1.0 : 0.0);

    const [pr, pg, pb] = params.paper.colorRgba;
    gl.uniform3f(this.paperUniforms['u_paper_color'], pr, pg, pb);
    gl.uniform1f(this.paperUniforms['u_grain_enabled'], params.paper.grainEnabled ? 1.0 : 0.0);
    gl.uniform1f(this.paperUniforms['u_grain_intensity'], params.paper.grainIntensity);
    gl.uniform1f(this.paperUniforms['u_grid_enabled'], params.paper.gridEnabled ? 1.0 : 0.0);
    gl.uniform1f(this.paperUniforms['u_grid_spacing'], params.paper.gridSpacing);
    gl.uniform1f(this.paperUniforms['u_show_tile_grid'], params.showTileGrid ? 1.0 : 0.0);
    gl.uniform1f(this.paperUniforms['u_tile_size'], params.tileSize);
    gl.uniform1f(this.paperUniforms['u_silhouette_mode'], silMode);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // Optional references BELOW sketch layers
    if (refs && refs.visible && !refs.aboveLayers) {
      this.drawReferences(params.camera, refs);
    }

    // 3. Composite every visible layer bottom-to-top using ping-pong FBOs
    const layers = provider?.layers ?? [];
    const activeLayerIdx = provider?.activeLayerIndex ?? 0;
    let cachedClipBaseIdx = -1;

    if (provider) {
      const count = layers.length > 0 ? layers.length : provider.layerCount;
      for (let idx = 0; idx < count; idx++) {
        const meta = layers[idx];
        if (meta && (!meta.visible || meta.opacity <= 0.001)) {
          continue;
        }

        const clipBaseIdx = meta ? resolveClipBaseIndex(layers, idx) : null;
        let clipBaseOpacity = 1.0;
        if (clipBaseIdx !== null) {
          const baseMeta = layers[clipBaseIdx];
          if (!baseMeta || !baseMeta.visible || baseMeta.opacity <= 0.001) {
            continue;
          }
          clipBaseOpacity = baseMeta.opacity;
          if (cachedClipBaseIdx !== clipBaseIdx) {
            this.renderLayerToFbo(
              this.baseClipFbo,
              clipBaseIdx,
              baseMeta.uid,
              params,
              provider,
              clipBaseIdx === activeLayerIdx,
            );
            cachedClipBaseIdx = clipBaseIdx;
          }
        }

        const uid = meta ? meta.uid : idx + 1;
        this.renderLayerToFbo(
          this.layerFbo,
          idx,
          uid,
          params,
          provider,
          idx === activeLayerIdx,
        );

        // Composite layerFbo over readFbo into writeFbo
        gl.bindFramebuffer(gl.FRAMEBUFFER, writeFbo.fbo);
        gl.viewport(0, 0, this.canvas.width, this.canvas.height);
        gl.disable(gl.BLEND);
        gl.useProgram(this.compositeProgram);
        gl.bindVertexArray(this.quadVao);

        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, readFbo.texture);
        gl.uniform1i(this.compositeUniforms['u_backdrop'], 0);

        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, this.layerFbo.texture);
        gl.uniform1i(this.compositeUniforms['u_layer'], 1);

        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, this.baseClipFbo.texture);
        gl.uniform1i(this.compositeUniforms['u_clip_mask'], 2);

        gl.uniform1f(this.compositeUniforms['u_layer_opacity'], meta ? meta.opacity : 1.0);
        gl.uniform1i(
          this.compositeUniforms['u_blend_mode'],
          meta ? blendModeToInt(meta.blendMode) : 0,
        );
        gl.uniform1f(this.compositeUniforms['u_clip_enabled'], clipBaseIdx !== null ? 1.0 : 0.0);
        gl.uniform1f(this.compositeUniforms['u_clip_base_opacity'], clipBaseOpacity);

        const bp = meta?.bluePencilTint;
        const [br, bg, bb] = parseHexRgb(bp?.color ?? '#2f7de1');
        gl.uniform1f(this.compositeUniforms['u_bp_enabled'], bp?.enabled ? 1.0 : 0.0);
        gl.uniform3f(this.compositeUniforms['u_bp_color'], br, bg, bb);
        gl.uniform1f(this.compositeUniforms['u_bp_strength'], bp?.strength ?? 1.0);
        gl.uniform1f(this.compositeUniforms['u_silhouette_mode'], silMode);

        gl.drawArrays(gl.TRIANGLES, 0, 3);

        // Swap ping-pong buffers
        const tmp = readFbo;
        readFbo = writeFbo;
        writeFbo = tmp;
      }
    }

    // 4. Blit final accumulated scene to screen
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.useProgram(this.blitProgram);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, readFbo.texture);
    gl.uniform1i(this.blitUniforms['u_tex'], 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // 5. Optional references ABOVE sketch layers (unaffected by Silhouette Test)
    if (refs && refs.visible && refs.aboveLayers) {
      this.drawReferences(params.camera, refs);
    }
  }

  private renderLayerToFbo(
    target: FboTarget,
    layerIdx: number,
    layerUid: number,
    params: RenderParams,
    provider: TileProvider,
    includeFloatingSelection: boolean,
  ): void {
    const gl = this.gl;
    if (!gl || !this.tileCache || !this.tileProgram || !this.quadVao) return;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.tileProgram);
    gl.bindVertexArray(this.quadVao);

    gl.uniform2f(this.tileUniforms['u_viewport'], this.cssWidth, this.cssHeight);
    gl.uniform2f(this.tileUniforms['u_pan'], params.camera.panX, params.camera.panY);
    gl.uniform1f(this.tileUniforms['u_zoom'], params.camera.zoom);
    gl.uniform1f(this.tileUniforms['u_rotation'], params.camera.rotationRad);
    gl.uniform1f(this.tileUniforms['u_flip_x'], params.camera.flipX ? 1.0 : 0.0);
    gl.uniform1f(this.tileUniforms['u_tile_size'], params.tileSize);
    gl.uniform1f(this.tileUniforms['u_layer_opacity'], 1.0);
    gl.uniform1f(this.tileUniforms['u_premultiply'], 0.0);
    gl.uniform1i(this.tileUniforms['u_tile_tex'], 0);
    gl.activeTexture(gl.TEXTURE0);

    const visibleCoords = provider.getAllocatedVisibleTiles(layerIdx, provider.tileRange);
    for (let i = 0; i + 1 < visibleCoords.length; i += 2) {
      const tx = visibleCoords[i];
      const ty = visibleCoords[i + 1];
      const key = WebGL2TileCache.makeKey(layerUid, tx, ty);
      let entry = this.tileCache.touch(key);
      if (!entry) {
        const view = provider.getTilePixelsViewByUid
          ? provider.getTilePixelsViewByUid(layerUid, tx, ty)
          : provider.getTilePixelsView(layerIdx, tx, ty);
        if (!view) continue;
        if (
          !this.tileCache.uploadSubRectFromTileBuffer(
            key,
            0,
            0,
            params.tileSize,
            params.tileSize,
            view,
          )
        ) {
          continue;
        }
        entry = this.tileCache.touch(key);
        if (!entry) continue;
      }

      gl.bindTexture(gl.TEXTURE_2D, entry.texture);
      gl.uniform2f(
        this.tileUniforms['u_tile_origin'],
        tx * params.tileSize,
        ty * params.tileSize,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    // Active floating selection renders on the active layer so it respects layer opacity/tint/clipping.
    const sel = includeFloatingSelection ? provider.floatingSelection ?? null : null;
    if (sel && this.floatingTex && this.floatingProgram) {
      gl.useProgram(this.floatingProgram);
      gl.bindVertexArray(this.quadVao);
      gl.bindTexture(gl.TEXTURE_2D, this.floatingTex);
      gl.uniform2f(this.floatingUniforms['u_viewport'], this.cssWidth, this.cssHeight);
      gl.uniform2f(this.floatingUniforms['u_pan'], params.camera.panX, params.camera.panY);
      gl.uniform1f(this.floatingUniforms['u_zoom'], params.camera.zoom);
      gl.uniform1f(this.floatingUniforms['u_rotation'], params.camera.rotationRad);
      gl.uniform1f(this.floatingUniforms['u_flip_x'], params.camera.flipX ? 1.0 : 0.0);
      gl.uniform1f(this.floatingUniforms['u_layer_opacity'], 1.0);
      gl.uniform1f(this.floatingUniforms['u_premultiply'], 0.0);
      gl.uniform1i(this.floatingUniforms['u_tile_tex'], 0);
      gl.uniform2f(this.floatingUniforms['u_sel_origin'], sel.originX, sel.originY);
      gl.uniform2f(this.floatingUniforms['u_sel_size'], sel.width, sel.height);
      gl.uniform2f(this.floatingUniforms['u_sel_pivot'], sel.pivotX, sel.pivotY);
      gl.uniform2f(this.floatingUniforms['u_sel_translate'], sel.transform.tx, sel.transform.ty);
      gl.uniform2f(this.floatingUniforms['u_sel_scale'], sel.transform.scaleX, sel.transform.scaleY);
      gl.uniform1f(this.floatingUniforms['u_sel_rotation'], sel.transform.rotationRad);
      gl.uniform2f(
        this.floatingUniforms['u_sel_flip'],
        sel.transform.flipX ? -1.0 : 1.0,
        sel.transform.flipY ? -1.0 : 1.0,
      );
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.disable(gl.BLEND);
  }

  private drawReferences(camera: CameraState, refs: ReferencesState): void {
    const gl = this.gl;
    if (!gl || !this.floatingProgram || !this.quadVao || refs.items.length === 0) return;

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.floatingProgram);
    gl.bindVertexArray(this.quadVao);
    gl.activeTexture(gl.TEXTURE0);

    gl.uniform2f(this.floatingUniforms['u_viewport'], this.cssWidth, this.cssHeight);
    gl.uniform2f(this.floatingUniforms['u_pan'], camera.panX, camera.panY);
    gl.uniform1f(this.floatingUniforms['u_zoom'], camera.zoom);
    gl.uniform1f(this.floatingUniforms['u_rotation'], camera.rotationRad);
    gl.uniform1f(this.floatingUniforms['u_flip_x'], camera.flipX ? 1.0 : 0.0);
    gl.uniform1i(this.floatingUniforms['u_tile_tex'], 0);
    gl.uniform1f(this.floatingUniforms['u_premultiply'], 1.0);

    for (const ref of refs.items) {
      if (!ref.visible || ref.opacity <= 0.001) continue;
      const tex = this.referenceTextures.get(ref.id);
      if (!tex) continue;

      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1f(this.floatingUniforms['u_layer_opacity'], ref.opacity);
      gl.uniform2f(
        this.floatingUniforms['u_sel_origin'],
        ref.x - ref.width * 0.5,
        ref.y - ref.height * 0.5,
      );
      gl.uniform2f(this.floatingUniforms['u_sel_size'], ref.width, ref.height);
      gl.uniform2f(this.floatingUniforms['u_sel_pivot'], ref.x, ref.y);
      gl.uniform2f(this.floatingUniforms['u_sel_translate'], 0.0, 0.0);
      gl.uniform2f(this.floatingUniforms['u_sel_scale'], ref.scale, ref.scale);
      gl.uniform1f(this.floatingUniforms['u_sel_rotation'], ref.rotationRad);
      gl.uniform2f(this.floatingUniforms['u_sel_flip'], ref.flipX ? -1.0 : 1.0, 1.0);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    gl.disable(gl.BLEND);
  }

  private syncReferenceBitmaps(bitmaps: Map<string, ImageBitmap>): void {
    const gl = this.gl;
    if (!gl) return;

    for (const [id, tex] of this.referenceTextures) {
      if (!bitmaps.has(id)) {
        gl.deleteTexture(tex);
        this.referenceTextures.delete(id);
      }
    }

    for (const [id, bmp] of bitmaps) {
      if (this.referenceTextures.has(id)) continue;
      const tex = gl.createTexture();
      if (!tex) continue;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
      this.referenceTextures.set(id, tex);
    }
  }

  private ensureFbos(width: number, height: number): void {
    if (!this.gl) return;
    if (this.accumA && this.fboWidth === width && this.fboHeight === height) {
      return;
    }
    this.disposeFbos();
    this.accumA = this.createFbo(width, height);
    this.accumB = this.createFbo(width, height);
    this.layerFbo = this.createFbo(width, height);
    this.baseClipFbo = this.createFbo(width, height);
    this.fboWidth = width;
    this.fboHeight = height;
  }

  private createFbo(width: number, height: number): FboTarget | null {
    const gl = this.gl;
    if (!gl) return null;
    const texture = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!texture || !fbo) return null;

    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      width,
      height,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      null,
    );

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fbo, texture };
  }

  private disposeFbos(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const target of [this.accumA, this.accumB, this.layerFbo, this.baseClipFbo]) {
      if (target) {
        gl.deleteFramebuffer(target.fbo);
        gl.deleteTexture(target.texture);
      }
    }
    this.accumA = null;
    this.accumB = null;
    this.layerFbo = null;
    this.baseClipFbo = null;
    this.fboWidth = 0;
    this.fboHeight = 0;
  }

  private updateCanvasSize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.cssWidth = Math.max(1, Math.round(rect.width));
    this.cssHeight = Math.max(1, Math.round(rect.height));
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    const pixelW = Math.max(1, Math.round(this.cssWidth * this.dpr));
    const pixelH = Math.max(1, Math.round(this.cssHeight * this.dpr));
    if (this.canvas.width !== pixelW || this.canvas.height !== pixelH) {
      this.canvas.width = pixelW;
      this.canvas.height = pixelH;
    }
    this.onResize?.(this.cssWidth, this.cssHeight);
  }

  private initPipeline(): boolean {
    const gl = this.gl;
    if (!gl) return false;

    this.quadVao = gl.createVertexArray();

    const paper = this.linkProgram(VERTEX_SHADER_SRC, PAPER_FRAGMENT_SHADER_SRC, [
      'u_viewport',
      'u_pan',
      'u_zoom',
      'u_rotation',
      'u_flip_x',
      'u_paper_color',
      'u_grain_enabled',
      'u_grain_intensity',
      'u_grid_enabled',
      'u_grid_spacing',
      'u_show_tile_grid',
      'u_tile_size',
      'u_silhouette_mode',
    ]);
    if (!paper) return false;
    this.paperProgram = paper.program;
    this.paperUniforms = paper.uniforms;

    const tile = this.linkProgram(TILE_VERTEX_SHADER_SRC, TILE_FRAGMENT_SHADER_SRC, [
      'u_viewport',
      'u_pan',
      'u_zoom',
      'u_rotation',
      'u_flip_x',
      'u_tile_origin',
      'u_tile_size',
      'u_tile_tex',
      'u_layer_opacity',
      'u_premultiply',
    ]);
    if (!tile) return false;
    this.tileProgram = tile.program;
    this.tileUniforms = tile.uniforms;

    const floating = this.linkProgram(FLOATING_VERTEX_SHADER_SRC, TILE_FRAGMENT_SHADER_SRC, [
      'u_viewport',
      'u_pan',
      'u_zoom',
      'u_rotation',
      'u_flip_x',
      'u_sel_origin',
      'u_sel_size',
      'u_sel_pivot',
      'u_sel_translate',
      'u_sel_scale',
      'u_sel_rotation',
      'u_sel_flip',
      'u_tile_tex',
      'u_layer_opacity',
      'u_premultiply',
    ]);
    if (!floating) return false;
    this.floatingProgram = floating.program;
    this.floatingUniforms = floating.uniforms;

    const composite = this.linkProgram(VERTEX_SHADER_SRC, COMPOSITE_FRAGMENT_SHADER_SRC, [
      'u_backdrop',
      'u_layer',
      'u_clip_mask',
      'u_layer_opacity',
      'u_blend_mode',
      'u_clip_enabled',
      'u_clip_base_opacity',
      'u_bp_enabled',
      'u_bp_color',
      'u_bp_strength',
      'u_silhouette_mode',
    ]);
    if (!composite) return false;
    this.compositeProgram = composite.program;
    this.compositeUniforms = composite.uniforms;

    const blit = this.linkProgram(VERTEX_SHADER_SRC, BLIT_FRAGMENT_SHADER_SRC, ['u_tex']);
    if (!blit) return false;
    this.blitProgram = blit.program;
    this.blitUniforms = blit.uniforms;

    return true;
  }

  private linkProgram(
    vsSrc: string,
    fsSrc: string,
    uniformNames: string[],
  ): { program: WebGLProgram; uniforms: Record<string, WebGLUniformLocation | null> } | null {
    const gl = this.gl;
    if (!gl) return null;

    const vs = this.compileShader(gl.VERTEX_SHADER, vsSrc);
    const fs = this.compileShader(gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) return null;

    const program = gl.createProgram();
    if (!program) return null;

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error('Sketyr WebGL2 program link error:', gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }

    const uniforms: Record<string, WebGLUniformLocation | null> = {};
    for (const name of uniformNames) {
      uniforms[name] = gl.getUniformLocation(program, name);
    }
    return { program, uniforms };
  }

  private compileShader(type: number, source: string): WebGLShader | null {
    const gl = this.gl;
    if (!gl) return null;
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error('Sketyr WebGL2 shader compile error:', gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  dispose(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.canvas.removeEventListener('webglcontextlost', this.contextLostHandler);
    this.canvas.removeEventListener('webglcontextrestored', this.contextRestoredHandler);
    this.tileCache?.dispose();
    this.disposeFbos();
    if (this.gl) {
      for (const tex of this.referenceTextures.values()) {
        this.gl.deleteTexture(tex);
      }
      this.referenceTextures.clear();
      if (this.floatingTex) this.gl.deleteTexture(this.floatingTex);
      if (this.quadVao) this.gl.deleteVertexArray(this.quadVao);
      for (const p of [
        this.paperProgram,
        this.tileProgram,
        this.floatingProgram,
        this.compositeProgram,
        this.blitProgram,
      ]) {
        if (p) this.gl.deleteProgram(p);
      }
    }
    this.quadVao = null;
    this.paperProgram = null;
    this.tileProgram = null;
    this.floatingProgram = null;
    this.compositeProgram = null;
    this.blitProgram = null;
    this.floatingTex = null;
    this.lastFloatingRev = -1;
    this.gl = null;
  }
}
