/**
 * E067: surface splatting (Botsch, Hornung, Zwicker, Kobbelt 2005; documents/rendering.md) off the layer's lifecycle.
 *
 * Three passes: a visibility pass writes the depth of the nearest splats; an attribute pass adds up each splat's weighted color and
 * its weight, for the splats within a tolerance of that depth, into a float target; a normalization pass divides one by the other and
 * writes the color and the nearest depth into the map's own framebuffer, where the depth test against the terrain and the layers
 * around it still works. This file holds the targets, the normalization program and the one piece of arithmetic the vertex shader
 * needs; the splats' own shaders are in gpu-surfels.ts, the order of passes in surfel-layer.ts. No knowledge of MapLibre.
 */

/**
 * How the clip-space depth changes with the clip-space w for a matrix `m` (column-major, local metres to clip), and how many w units
 * a metre along the camera's forward axis is. A perspective matrix gives `z = k * w + m0` for every point (the depth rows of the
 * matrix are a multiple of the w row plus a translation), so a point moved toward the eye by `d` metres keeps its screen position
 * and gets `z - k * d * wPerMetre`. `k` is the least-squares fit of the depth row's direction on the w row's.
 */
export function depthSlope(m: ArrayLike<number>): { k: number; wPerMetre: number } {
  const zx = m[2]!, zy = m[6]!, zz = m[10]!;
  const wx = m[3]!, wy = m[7]!, wz = m[11]!;
  const ww = wx * wx + wy * wy + wz * wz;
  return { k: ww > 0 ? (zx * wx + zy * wy + zz * wz) / ww : 0, wPerMetre: Math.sqrt(ww) };
}

/** The fragment weight below which a pixel is left to what lies behind the layer. */
const COVERAGE = 0.02;

const COMPOSITE_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMPOSITE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_accum;  // rgb: weighted color, a: weight
uniform sampler2D u_depth;  // the visibility pass's depth, in the target's own [0, 1] range
uniform vec2 u_range;       // the depth range the map draws this layer's depth in
out vec4 fragColor;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 a = texelFetch(u_accum, p, 0);
  if (a.a < ${COVERAGE.toFixed(3)}) discard;
  fragColor = vec4(a.rgb / a.a, 1.0);
  gl_FragDepth = u_range.x + (u_range.y - u_range.x) * texelFetch(u_depth, p, 0).r;
}`;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("createShader failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`shader compile failed: ${log}`);
  }
  return shader;
}

/**
 * The offscreen target of the first two passes (an `RGBA16F` color texture and a 24-bit depth texture of the drawing buffer's size)
 * and the program of the third. `supported` is false when the browser cannot render into half floats or the framebuffer is not
 * complete: the layer then draws the flat look. 32-bit float is not used: its blending needs `EXT_float_blend` (E064's survey).
 */
export class SurfaceTargets {
  supported = false;
  private framebuffer: WebGLFramebuffer | null = null;
  private color: WebGLTexture | null = null;
  private depth: WebGLTexture | null = null;
  private program: WebGLProgram | null = null;
  private uAccum: WebGLUniformLocation | null = null;
  private uDepth: WebGLUniformLocation | null = null;
  private uRange: WebGLUniformLocation | null = null;
  private width = 0;
  private height = 0;
  private failed = false;

  constructor(private readonly gl: WebGL2RenderingContext) {
    gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("EXT_color_buffer_half_float");
  }

  /** Make the target `width` x `height`; false if it cannot be had. Cheap when the size has not changed. */
  ensure(width: number, height: number): boolean {
    if (this.failed || width < 1 || height < 1) return false;
    if (this.supported && width === this.width && height === this.height) return true;
    const gl = this.gl;
    const bound = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null;
    this.release();
    this.color = gl.createTexture();
    this.depth = gl.createTexture();
    this.framebuffer = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, this.color);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, width, height);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, width, height);
    for (const t of [this.color, this.depth]) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.color, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depth, 0);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, bound);
    gl.bindTexture(gl.TEXTURE_2D, null);
    if (!complete) {
      this.release();
      this.failed = true;
      this.supported = false;
      return false;
    }
    this.width = width;
    this.height = height;
    this.supported = true;
    return true;
  }

  /** Bind the target for the first two passes, clear it, and set the viewport and the depth range of its own. */
  begin(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.framebuffer);
    gl.viewport(0, 0, this.width, this.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.depthRange(0, 1);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }

  /** Leave the target: the map binds its own framebuffer again after the offscreen pass; the masks go back to their defaults. */
  end(): void {
    const gl = this.gl;
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** The third pass: normalize into the framebuffer that is bound, depth-tested and depth-written in the map's range. */
  composite(): void {
    const gl = this.gl;
    if (!this.supported) return;
    if (!this.program) {
      const vs = compile(gl, gl.VERTEX_SHADER, COMPOSITE_VERTEX);
      const fs = compile(gl, gl.FRAGMENT_SHADER, COMPOSITE_FRAGMENT);
      const program = gl.createProgram();
      if (!program) throw new Error("createProgram failed");
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`program link failed: ${gl.getProgramInfoLog(program)}`);
      this.program = program;
      this.uAccum = gl.getUniformLocation(program, "u_accum");
      this.uDepth = gl.getUniformLocation(program, "u_depth");
      this.uRange = gl.getUniformLocation(program, "u_range");
    }
    const range = gl.getParameter(gl.DEPTH_RANGE) as Float32Array;
    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.color);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depth);
    gl.uniform1i(this.uAccum, 0);
    gl.uniform1i(this.uDepth, 1);
    gl.uniform2f(this.uRange, range[0]!, range[1]!);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private release(): void {
    const gl = this.gl;
    if (this.framebuffer) gl.deleteFramebuffer(this.framebuffer);
    if (this.color) gl.deleteTexture(this.color);
    if (this.depth) gl.deleteTexture(this.depth);
    this.framebuffer = this.color = this.depth = null;
    this.supported = false;
  }

  dispose(): void {
    this.release();
    if (this.program) this.gl.deleteProgram(this.program);
    this.program = null;
  }
}
