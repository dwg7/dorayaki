/**
 * GPU resources for splats: shader program, buffer upload, draw call.
 *
 * Deliberately simple: one instanced quad per splat. A splat with a
 * preferred orientation is drawn as its 2-sigma ellipse, in the plane of
 * its two longer axes (the quad's corners are `centre ± axisU ± axisV`
 * and fragments outside the unit circle are discarded). A splat with no
 * preferred orientation ("round") is drawn as a camera-facing disc.
 * Two-sided Lambert shading from a fixed light: the sign of a splat's axis
 * carries no meaning. No knowledge of MapLibre. Input is a Surfel Block's 12-byte records as they are (PackedBlock in
 * src/surfel-block.ts), decoded in the vertex shader: the GPU holds 12 bytes per splat.
 */
import { classPaletteArray } from "./class-palette.js";
import { cameraAxes } from "./splat-instances.js";
import { depthSlope } from "./surface-splat.js";

/**
 * Color grade of the stored splat colors, before shading (`?vivid=`, E023): brightness, contrast around mid gray, then
 * saturation, in the order of the CSS filters used to find the values. `u_vivid` 0 leaves the colors as stored; 1 is
 * brightness 1.35, contrast 1.2, saturation 1.6; the three move linearly with it. The point cloud's colors are dark
 * (mean RGB about 70 of 255 in Kawazu), so the render looks dull without it.
 */
const GRADE_GLSL = `uniform float u_vivid;      // 0: the colors as stored; 1: brightness 1.35, contrast 1.2, saturation 1.6
vec3 grade(vec3 c) {
  c *= 1.0 + 0.35 * u_vivid;
  c = (c - 0.5) * (1.0 + 0.2 * u_vivid) + 0.5;
  float l = dot(c, vec3(0.213, 0.715, 0.072));
  return clamp(mix(vec3(l), c, 1.0 + 0.6 * u_vivid), 0.0, 1.0);
}`;

/**
 * Deterministic per-splat irregularity (`?jitter=`, E024): on a regular voxel grid, equal discs in a diagonal lattice look
 * mechanical. A hash of the instance index moves each splat inside its own plane by up to `u_jitter / 2` of its semi-axes
 * and enlarges it by up to `u_jitter / 2`; it never shrinks one, so no gap opens. 0 draws the splats as stored. The same
 * index gives the same offsets in every pass and every frame.
 */
const JITTER_GLSL = `uniform float u_jitter;     // 0: the splats as stored; 1: up to half a semi-axis of shift and 50 % of growth
vec3 jitterHash(uint n) {
  n = (n ^ 61u) ^ (n >> 16u);
  n *= 9u;
  n ^= n >> 4u;
  n *= 0x27d4eb2du;
  n ^= n >> 15u;
  uint m = n * 747796405u + 2891336453u;
  m = ((m >> ((m >> 28u) + 4u)) ^ m) * 277803737u;
  return vec3(float(n & 1023u), float((n >> 10u) & 1023u), float(m & 1023u)) / 1023.0;
}`;

const FRAGMENT_SHADER = `#version 300 es
precision highp float;
in vec2 v_corner;
in vec3 v_color;
uniform float u_soft;       // 1: Gaussian-feathered, blended pass (the soft look); 0: opaque
uniform float u_falloff;    // exponent of the Gaussian falloff over the quad (soft pass)
uniform float u_surface;    // E067, surface splatting: 0 off; 1 visibility pass (depth only); 2 attribute pass (weighted color, weight)
uniform float u_surface_falloff; // exponent of the Gaussian weight over the quad in the attribute pass (4 by default; 2 is a Gaussian out to 2 sigma)
uniform float u_core;       // E068, the stochastic pass: the radius (in the quad's units) inside which every fragment is kept; 0: off
in float v_seed;            // per splat, for the stochastic pass's threshold
in float v_gain;            // E091: area before over area after the screen-space low-pass (1: none), the attribute pass's weight keeps the splat's energy
out vec4 fragColor;
void main() {
  float r2 = dot(v_corner, v_corner);
  if (r2 > 1.0) discard;
  if (u_surface > 1.5) {
    float w = exp(-u_surface_falloff * r2) * v_gain;
    fragColor = vec4(v_color * w, w);
    return;
  }
  if (u_surface > 0.5) { fragColor = vec4(0.0); return; }
  if (u_core > 0.0) {
    // E068, stochastic alpha: the soft look's opacity as the chance of keeping the fragment, so one pass with depth writes draws it
    // without any order. The threshold is interleaved gradient noise of the pixel, shifted for each splat.
    float a = r2 <= u_core * u_core ? 1.0 : 0.95 * exp(-u_falloff * r2);
    float threshold = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + v_seed);
    if (a <= threshold) discard;
    fragColor = vec4(v_color, 1.0);
    return;
  }
  if (u_soft > 0.5) {
    // Gaussian weight of the distance from the centre (r2 = 1 at the quad's edge), premultiplied.
    float a = 0.95 * exp(-u_falloff * r2);
    if (a < 0.02) discard;
    fragColor = vec4(v_color * a, a);
  } else {
    fragColor = vec4(v_color, 1.0); // opaque, so already premultiplied
  }
}`;

/**
 * Vertex shader that decodes the 12-byte records (RECORD_FIELDS in src/surfel-block.ts; `u_scale_base` the block's
 * scaleLog2Min). The decoding mirrors splat-instances.ts for the drawing and the codec for the fields. A splat is round
 * when its largest and smallest scale codes differ by at most 3 (a ratio below 1.5 at 6 steps per octave).
 */
const VERTEX_SHADER = `#version 300 es
precision highp float;
precision highp int;
uniform mat4 u_matrix;
uniform mat2 u_xy;          // tile-local (x, y) -> metres (east, south): diag(width) for a map tile, a parallelogram for an EqualTiles tile
uniform float u_has_warp;   // 1: add u_warp, the correction from the flat frame to the exact projection (EqualTiles, frame.ts frameWarp)
uniform vec2 u_warp[9];     // metres (east, south) at x, y in {0, 0.5, 1}, x index times 3 plus y index
uniform float u_min_radius;
uniform float u_extent;
uniform vec3 u_light;
uniform vec3 u_right;
uniform vec3 u_up;
uniform float u_shade;      // 1: the fixed two-sided Lambert shading; 0: the colors as stored (no shading)
${GRADE_GLSL}
${JITTER_GLSL}
uniform uvec4 u_hide_mask;  // bit c of the 128 bits: skip the splats of class code c (E021)
uniform float u_has_class;  // 1: the tile has class codes (a_class)
uniform float u_class_color; // 1: color by class instead of the stored color
uniform float u_tilt_color;  // 0: off; 1: hue by slope of the normal; 2: hue by aspect (axial), saturation by slope
// HSV to RGB, h in turns.
vec3 hsv(float h, float s, float v) {
  vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
  return v * mix(vec3(1.0), k, s);
}
// Color by the tilt of a splat's normal n (east, south, up), keeping the stored brightness l as the value so texture survives.
// A round splat has no normal: grey. The normal's sign means nothing (format.md), so the slope uses |n.z| and the aspect is axial
// (a direction and its opposite get the same hue: the azimuth is doubled).
vec3 tiltColor(vec3 n, bool round, float l) {
  float v = 0.35 + 0.65 * l;
  if (round) return vec3(v * 0.8);
  n = normalize(n);
  float slope = acos(clamp(abs(n.z), 0.0, 1.0)) / 1.5707963; // 0 flat, 1 vertical
  if (u_tilt_color < 1.5) return hsv(0.62 * (1.0 - slope), 0.85, v); // blue flat, green and yellow slopes, red walls
  float az = atan(n.x, -n.y); // from north, clockwise
  return hsv(fract(az / 3.1415927), smoothstep(0.05, 0.5, slope), v); // full color from 45 degrees, white when flat
}
uniform vec3 u_palette[128]; // color of class code c (class-palette.ts)
uniform float u_provenance; // 1: an inferred tile part under ?look=provenance; a_class holds the method codes (E082)
bool hidden(float cls) {
  uint code = uint(cls + 0.5);
  return u_has_class > 0.5 && code < 128u && ((u_hide_mask[code >> 5u] >> (code & 31u)) & 1u) == 1u;
}
uniform float u_z_origin;   // metres, of the tile's block
uniform float u_z_step;     // metres per z code
in vec2 a_corner;
in float a_class;           // class code of the splat (u_has_class says whether the tile has them)
in uvec3 a_rec;             // the 12-byte record as three little-endian words
uniform float u_scale_base; // log2 of the metres of scale code 0
uniform float u_surface;      // E067: 2 in the attribute pass of surface splatting, whose splats come toward the viewer by u_surface_eps
uniform float u_surface_eps;  // the tolerance, in splat radii
uniform float u_depth_k;      // dz/dw of the matrix (surface-splat.ts depthSlope)
uniform float u_w_per_m;      // w units a metre along the camera's forward axis
// \`len\` bits (at most 25) at bit \`off\` of the 96-bit record.
uint bits(uint off, uint len) {
  uint w = off >> 5u;
  uint o = off & 31u;
  uint lo = a_rec[w] >> o;
  uint hi = (o + len > 32u) ? (a_rec[w + 1u] << (32u - o)) : 0u;
  return (lo | hi) & ((1u << len) - 1u);
}
out vec2 v_corner;
out vec3 v_color;
out float v_seed;
out float v_gain;
uniform float u_lowpass;      // E091: the smallest half-extent of a splat on the screen, in pixels (0: off)
uniform vec2 u_viewport;      // the drawing buffer, in pixels
const float QUAT_RANGE = 0.70710678118654752;
void main() {
  if (hidden(a_class)) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 pos = vec3(float(bits(0u, 13u)) / 8192.0, float(bits(13u, 13u)) / 8192.0, u_z_origin + float(bits(26u, 14u)) * u_z_step);
  uint codes[3] = uint[3](bits(40u, 7u), bits(47u, 7u), bits(54u, 7u));
  float sc[3];
  for (int i = 0; i < 3; i++) sc[i] = exp2(u_scale_base + float(codes[i]) / 6.0);
  uint qb = bits(61u, 17u);
  const uint QBITS = 5u;
  const uint QMASK = 31u;
  const float QHALF = 15.0;
  vec3 rgb = vec3(float(bits(78u, 6u)), float(bits(84u, 6u)), float(bits(90u, 6u))) / 63.0;
  // Rotation: columns of the matrix of the unit quaternion (w, x, y, z).
  int largest = int(qb & 3u);
  float q[4];
  float sumSq = 0.0;
  uint shift = 2u;
  for (int i = 0; i < 4; i++) {
    if (i == largest) { q[i] = 0.0; continue; }
    float v = (float((qb >> shift) & QMASK) - QHALF) / QHALF * QUAT_RANGE;
    q[i] = v;
    sumSq += v * v;
    shift += QBITS;
  }
  q[largest] = sqrt(max(0.0, 1.0 - sumSq));
  float inv = 1.0 / length(vec4(q[0], q[1], q[2], q[3]));
  float qw = q[0] * inv, qx = q[1] * inv, qy = q[2] * inv, qz = q[3] * inv;
  vec3 axes[3];
  axes[0] = vec3(1.0 - 2.0 * (qy * qy + qz * qz), 2.0 * (qx * qy + qw * qz), 2.0 * (qx * qz - qw * qy));
  axes[1] = vec3(2.0 * (qx * qy - qw * qz), 1.0 - 2.0 * (qx * qx + qz * qz), 2.0 * (qy * qz + qw * qx));
  axes[2] = vec3(2.0 * (qx * qz + qw * qy), 2.0 * (qy * qz - qw * qx), 1.0 - 2.0 * (qx * qx + qy * qy));
  // Rank of each axis by scale code, shortest first; ties keep index order.
  int rank[3];
  rank[0] = int(codes[1] < codes[0]) + int(codes[2] < codes[0]);
  rank[1] = int(codes[0] <= codes[1]) + int(codes[2] < codes[1]);
  rank[2] = int(codes[0] <= codes[2]) + int(codes[1] <= codes[2]);
  vec3 an, aa, ab;
  float sa = 0.0, sb = 0.0;
  for (int i = 0; i < 3; i++) {
    if (rank[i] == 0) an = axes[i];
    else if (rank[i] == 1) { aa = axes[i]; sa = sc[i]; }
    else { ab = axes[i]; sb = sc[i]; }
  }
  uint cmin = min(codes[0], min(codes[1], codes[2]));
  uint cmax = max(codes[0], max(codes[1], codes[2]));
  vec3 centre = vec3(u_xy * pos.xy, pos.z);
  if (u_has_warp > 0.5) {
    vec3 bx = vec3((2.0 * pos.x - 1.0) * (pos.x - 1.0), 4.0 * pos.x * (1.0 - pos.x), pos.x * (2.0 * pos.x - 1.0));
    vec3 by = vec3((2.0 * pos.y - 1.0) * (pos.y - 1.0), 4.0 * pos.y * (1.0 - pos.y), pos.y * (2.0 * pos.y - 1.0));
    for (int i = 0; i < 3; i++) centre.xy += bx[i] * (by.x * u_warp[3 * i] + by.y * u_warp[3 * i + 1] + by.z * u_warp[3 * i + 2]);
  }
  vec3 u, v;
  float rad = 0.0;
  float shade;
  if (cmax - cmin <= 3u) {
    float r = max(2.0 * sqrt(sa * sb) * u_extent, u_min_radius);
    u = u_right * r;
    v = u_up * r;
    rad = r;
    shade = mix(1.0, 0.8, u_shade);
  } else {
    u = aa * 2.0 * sa;
    v = ab * 2.0 * sb;
    float lu = max(length(u), 1e-9);
    float lv = max(length(v), 1e-9);
    u *= u_extent * max(1.0, u_min_radius / (lu * u_extent));
    v *= u_extent * max(1.0, u_min_radius / (lv * u_extent));
    shade = mix(1.0, 0.35 + 0.65 * abs(dot(normalize(an), u_light)), u_shade);
  }
  vec3 jh = jitterHash(uint(gl_InstanceID));
  centre += (u * (jh.x - 0.5) + v * (jh.y - 0.5)) * u_jitter;
  float jgrow = 1.0 + u_jitter * 0.5 * jh.z;
  u *= jgrow;
  v *= jgrow;
  rad = (cmax - cmin <= 3u) ? rad * jgrow : max(length(u), length(v));
  v_gain = 1.0;
  if (u_lowpass > 0.0) {
    // E091, the screen-space low-pass (Botsch et al. 2005, section 5; Spark's pixel variance): a splat whose half-extent along an axis
    // is under u_lowpass pixels is widened along that axis to it, and its weight falls by the area gained.
    vec4 c0 = u_matrix * vec4(centre, 1.0);
    vec4 cu = u_matrix * vec4(centre + u, 1.0);
    vec4 cv = u_matrix * vec4(centre + v, 1.0);
    if (c0.w > 1e-6 && cu.w > 1e-6 && cv.w > 1e-6) {
      float lu = length((cu.xy / cu.w - c0.xy / c0.w) * u_viewport * 0.5);
      float lv = length((cv.xy / cv.w - c0.xy / c0.w) * u_viewport * 0.5);
      float ku = max(1.0, u_lowpass / max(lu, 1e-4));
      float kv = max(1.0, u_lowpass / max(lv, 1e-4));
      u *= ku;
      v *= kv;
      v_gain = 1.0 / (ku * kv);
    }
  }
  vec3 p = centre + a_corner.x * u + a_corner.y * v;
  gl_Position = u_matrix * vec4(p, 1.0);
  // E067: the attribute pass draws each splat toward the viewer by a tolerance in its own radius, along its ray: the screen position
  // stays, the depth of the plane changes, so the pass accepts what lies within that distance behind the nearest surface.
  if (u_surface > 1.5) gl_Position.z -= u_depth_k * u_surface_eps * rad * u_w_per_m;
  v_corner = a_corner;
  v_seed = float(gl_InstanceID % 1024) * 0.6180339887;
  vec3 base = (u_class_color > 0.5 && u_has_class > 0.5) ? u_palette[min(uint(a_class + 0.5), 127u)] : rgb;
  bool byClass = u_class_color > 0.5 && u_has_class > 0.5;
  if (u_provenance > 0.5) {
    // Method 1 (placeholder color) magenta, 2 (colored from nearby points) orange, any later method yellow.
    v_color = (a_class < 1.5 ? vec3(1.0, 0.1, 0.8) : a_class < 2.5 ? vec3(1.0, 0.55, 0.0) : vec3(1.0, 0.95, 0.1)) * shade;
  } else if (u_tilt_color > 0.5) {
    v_color = tiltColor(an, cmax - cmin <= 3u, dot(rgb, vec3(0.213, 0.715, 0.072))) * shade;
  } else {
    v_color = (byClass ? base : grade(base)) * shade;
  }
}`;

/** Light direction in the local metric frame (east, south, up): from the north-west, above. */
const PALETTE = classPaletteArray();
const NO_HIDDEN_CLASSES = new Uint32Array(4);

/** The 128-bit mask of class codes to skip, as four uint32 words (codes outside 0..127 are ignored). */
export function hideMaskOf(codes: readonly number[]): Uint32Array<ArrayBuffer> {
  const mask = new Uint32Array(4);
  for (const code of codes) if (Number.isInteger(code) && code >= 0 && code < 128) mask[code >> 5]! |= 1 << (code & 31);
  return mask;
}
const LIGHT = normalize3(-0.4, -0.5, 0.75);

export interface SurfelProgram {
  program: WebGLProgram;
  uMatrix: WebGLUniformLocation;
  uXy: WebGLUniformLocation;
  uHasWarp: WebGLUniformLocation;
  uWarp: WebGLUniformLocation;
  uMinRadius: WebGLUniformLocation;
  uLowPass: WebGLUniformLocation;
  uViewport: WebGLUniformLocation;
  uExtent: WebGLUniformLocation;
  uLight: WebGLUniformLocation;
  uRight: WebGLUniformLocation;
  uUp: WebGLUniformLocation;
  uSoft: WebGLUniformLocation;
  uShade: WebGLUniformLocation;
  uVivid: WebGLUniformLocation;
  uJitter: WebGLUniformLocation;
  uHideMask: WebGLUniformLocation;
  uHasClass: WebGLUniformLocation;
  uClassColor: WebGLUniformLocation;
  uTiltColor: WebGLUniformLocation;
  uProvenance: WebGLUniformLocation;
  uPalette: WebGLUniformLocation;
  uFalloff: WebGLUniformLocation;
  uZOrigin: WebGLUniformLocation;
  uZStep: WebGLUniformLocation;
  uScaleBase: WebGLUniformLocation;
  uSurface: WebGLUniformLocation;
  uSurfaceFalloff: WebGLUniformLocation;
  uSurfaceEps: WebGLUniformLocation;
  uDepthK: WebGLUniformLocation;
  uWPerM: WebGLUniformLocation;
  uCore: WebGLUniformLocation;
}

export interface SurfelBuffers {
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  count: number;
  /** The tile has per-splat class codes in the `a_class` attribute. */
  hasClasses?: boolean;
  /** The buffer of the class attribute (inside `buffers`), when there is one. */
  classBuffer?: WebGLBuffer;
  /** E082: the tile's inferred splats, uploaded apart; their class attribute holds the method codes. Freed with the tile. */
  inferred?: SurfelBuffers;
  /** The block's z origin and step (metres) and scale base (log2 metres). */
  z: { origin: number; step: number; scaleBase: number };
}

/** An upper bound on the data in a tile's buffers: 12 bytes of record a splat, 1 of class code (counted even before it arrives), the corners (E055). */
export function surfelBufferBytes(b: Pick<SurfelBuffers, "count" | "inferred">): number {
  return b.count * 13 + 32 + (b.inferred ? surfelBufferBytes(b.inferred) : 0);
}

function normalize3(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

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

// Fixed attribute locations so the VAO does not depend on the program.
const LOC = { corner: 0, record: 1, cls: 7 } as const;

/** The drawing program (VERTEX_SHADER decodes the records). */
export function createSurfelProgram(gl: WebGL2RenderingContext): SurfelProgram {
  const vs = compile(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
  const fs = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
  const program = gl.createProgram();
  if (!program) throw new Error("createProgram failed");
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.bindAttribLocation(program, LOC.corner, "a_corner");
  gl.bindAttribLocation(program, LOC.cls, "a_class");
  gl.bindAttribLocation(program, LOC.record, "a_rec");
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    throw new Error(`program link failed: ${gl.getProgramInfoLog(program)}`);
  }
  const uniform = (name: string): WebGLUniformLocation => {
    const loc = gl.getUniformLocation(program, name);
    if (!loc) throw new Error(`missing uniform ${name}`);
    return loc;
  };
  return {
    program,
    uMatrix: uniform("u_matrix"),
    uXy: uniform("u_xy"),
    uHasWarp: uniform("u_has_warp"),
    uWarp: uniform("u_warp"),
    uMinRadius: uniform("u_min_radius"),
    uExtent: uniform("u_extent"),
    uLight: uniform("u_light"),
    uRight: uniform("u_right"),
    uUp: uniform("u_up"),
    uSoft: uniform("u_soft"),
    uShade: uniform("u_shade"),
    uVivid: uniform("u_vivid"),
    uJitter: uniform("u_jitter"),
    uHideMask: uniform("u_hide_mask"),
    uHasClass: uniform("u_has_class"),
    uClassColor: uniform("u_class_color"),
    uTiltColor: uniform("u_tilt_color"),
    uProvenance: uniform("u_provenance"),
    uPalette: uniform("u_palette"),
    uFalloff: uniform("u_falloff"),
    uZOrigin: uniform("u_z_origin"),
    uZStep: uniform("u_z_step"),
    uScaleBase: uniform("u_scale_base"),
    uSurface: uniform("u_surface"),
    uLowPass: uniform("u_lowpass"),
    uViewport: uniform("u_viewport"),
    uSurfaceFalloff: uniform("u_surface_falloff"),
    uSurfaceEps: uniform("u_surface_eps"),
    uDepthK: uniform("u_depth_k"),
    uWPerM: uniform("u_w_per_m"),
    uCore: uniform("u_core"),
  };
}

/** Upload a block's 12-byte records as they are (PackedBlock in src/surfel-block.ts). */
export function uploadPacked(
  gl: WebGL2RenderingContext, records: Uint8Array, count: number, zOrigin: number, zStep: number, scaleBase: number, classes?: Uint8Array,
): SurfelBuffers {
  const vao = gl.createVertexArray();
  if (!vao) throw new Error("createVertexArray failed");
  gl.bindVertexArray(vao);
  const buffers: WebGLBuffer[] = [];
  const corners = gl.createBuffer();
  const rec = gl.createBuffer();
  if (!corners || !rec) throw new Error("createBuffer failed");
  buffers.push(corners, rec);
  gl.bindBuffer(gl.ARRAY_BUFFER, corners);
  gl.bufferData(gl.ARRAY_BUFFER, Float32Array.of(-1, -1, 1, -1, -1, 1, 1, 1), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(LOC.corner);
  gl.vertexAttribPointer(LOC.corner, 2, gl.FLOAT, false, 0, 0);
  gl.vertexAttribDivisor(LOC.corner, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, rec);
  gl.bufferData(gl.ARRAY_BUFFER, records, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(LOC.record);
  gl.vertexAttribIPointer(LOC.record, 3, gl.UNSIGNED_INT, 12, 0);
  gl.vertexAttribDivisor(LOC.record, 1);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  const out: SurfelBuffers = { vao, buffers, count, z: { origin: zOrigin, step: zStep, scaleBase } };
  if (classes) attachClasses(gl, out, classes);
  return out;
}

export interface DrawOptions {
  /** Local metric frame -> clip, column-major. */
  matrix: Float32Array;
  /** Metres per tile-local unit. */
  tileWidthMetres: number;
  /** Instead of the square of that width: tile-local (x, y) -> metres (east, south), column-major 2 x 2 (EqualTiles experiment). */
  xy?: readonly [number, number, number, number];
  /** With `xy`: the 18 numbers of `frameWarp` (metres), added to the position (EqualTiles, orders below 13). */
  warp?: readonly number[];
  /** Draw only the first `count` instances (default: all). */
  count?: number;
  /** Semi-axis floor in metres (default 0). */
  minRadius?: number;
  /** Factor on every semi-axis (default 1: the 2-sigma ellipse). */
  extent?: number;
  depthTest: boolean;
  /**
   * The soft look (E018): `"core"` draws opaque splats shrunk by `coreScale` (they carry the depth), `"soft"` draws
   * Gaussian-feathered, alpha-blended splats grown by `softScale` on top, testing depth but not writing it. Default
   * `"flat"`: opaque splats of the full extent.
   */
  pass?: "flat" | "core" | "soft" | "visibility" | "attribute" | "stochastic";
  /** E068, the stochastic pass: the radius, as a fraction of the quad's, inside which every fragment is kept (default 0.5). */
  core?: number;
  /** Bit c of the 128 bits: skip the splats of class code c (hideMaskOf; needs the tile's class codes, E021). */
  hideMask?: Uint32Array;
  /** Color by class (palette in class-palette.ts) instead of the stored color, for tiles that have class codes. */
  classColor?: boolean;
  /** Color by the tilt of the splat's normal (`?color=slope` or `aspect`) instead of the stored color; the stored brightness is kept. */
  tiltColor?: "slope" | "aspect";
  /** E082: these buffers are a tile's inferred splats, drawn in the color of their method (`?look=provenance`). */
  provenance?: boolean;
  /** Strength of the shading, 0..1 (default 1: the fixed Lambert light; 0: colors as stored). */
  shade?: number;
  /** Strength of the color grade, 0..: 0 leaves the stored colors, 1 brightens and saturates (see GRADE_GLSL). Default 0. */
  vivid?: number;
  /** Deterministic per-splat shift and growth (JITTER_GLSL); 0 or omitted: as stored. */
  jitter?: number;
  /** Exponent of the Gaussian falloff over the quad in the soft pass (default 3.5 here; the layer uses 6.5, a Gaussian over 3.6 sigma across). */
  falloff?: number;
  /** E067, the attribute pass: the tolerance of the depth test in splat radii (default 0.04) and the exponent of the Gaussian weight (default 4). */
  surfaceEps?: number;
  surfaceFalloff?: number;
  /** E091: the smallest half-extent of a splat on the screen, in pixels (`?lowpass=`; default 0: off), with the drawing buffer's size. */
  lowPass?: number;
  viewport?: readonly [number, number];
}

export function drawSurfels(
  gl: WebGL2RenderingContext, p: SurfelProgram, b: SurfelBuffers, opts: DrawOptions,
): void {
  const { right, up } = cameraAxes(opts.matrix);
  gl.useProgram(p.program);
  gl.uniformMatrix4fv(p.uMatrix, false, opts.matrix);
  gl.uniformMatrix2fv(p.uXy, false, opts.xy ?? [opts.tileWidthMetres, 0, 0, opts.tileWidthMetres]);
  gl.uniform1f(p.uHasWarp, opts.warp ? 1 : 0);
  if (opts.warp) gl.uniform2fv(p.uWarp, opts.warp);
  gl.uniform1f(p.uMinRadius, opts.minRadius ?? 0);
  gl.uniform1f(p.uLowPass, opts.lowPass ?? 0);
  gl.uniform2f(p.uViewport, opts.viewport?.[0] ?? 1, opts.viewport?.[1] ?? 1);
  gl.uniform1f(p.uExtent, opts.extent ?? 1);
  gl.uniform3fv(p.uLight, LIGHT);
  gl.uniform3fv(p.uRight, right);
  gl.uniform3fv(p.uUp, up);
  gl.uniform1f(p.uZOrigin, b.z.origin);
  gl.uniform1f(p.uZStep, b.z.step);
  gl.uniform1f(p.uScaleBase, b.z.scaleBase);
  const soft = opts.pass === "soft";
  const visibility = opts.pass === "visibility", attribute = opts.pass === "attribute";
  gl.uniform1f(p.uSoft, soft ? 1 : 0);
  gl.uniform1f(p.uCore, opts.pass === "stochastic" ? opts.core ?? 0.5 : 0);
  gl.uniform1f(p.uSurface, visibility ? 1 : attribute ? 2 : 0);
  gl.uniform1f(p.uSurfaceFalloff, opts.surfaceFalloff ?? 4);
  gl.uniform1f(p.uSurfaceEps, opts.surfaceEps ?? 0.04);
  const slope = depthSlope(opts.matrix);
  gl.uniform1f(p.uDepthK, slope.k);
  gl.uniform1f(p.uWPerM, slope.wPerMetre);
  gl.uniform1f(p.uShade, opts.shade ?? 1);
  gl.uniform1f(p.uVivid, opts.vivid ?? 0);
  gl.uniform1f(p.uJitter, opts.jitter ?? 0);
  // An inferred part's class attribute holds method codes, not classes: it is never hidden or colored by class.
  const isInferred = opts.provenance !== undefined;
  gl.uniform4uiv(p.uHideMask, opts.hideMask ?? NO_HIDDEN_CLASSES);
  gl.uniform1f(p.uHasClass, b.hasClasses && !isInferred ? 1 : 0);
  gl.uniform1f(p.uProvenance, opts.provenance ? 1 : 0);
  gl.uniform1f(p.uClassColor, opts.classColor ? 1 : 0);
  gl.uniform1f(p.uTiltColor, opts.tiltColor === "slope" ? 1 : opts.tiltColor === "aspect" ? 2 : 0);
  gl.uniform3fv(p.uPalette, PALETTE);
  gl.uniform1f(p.uFalloff, opts.falloff ?? 3.5);
  if (opts.depthTest) {
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(!soft && !attribute);
  } else {
    gl.disable(gl.DEPTH_TEST);
  }
  gl.disable(gl.CULL_FACE); // splats are two-sided
  const blendWas = gl.isEnabled(gl.BLEND);
  if (soft) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied
  } else if (attribute) {
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE); // sums of weighted color and weight (E067)
  } else if (visibility) {
    gl.disable(gl.BLEND);
    gl.colorMask(false, false, false, false);
  }
  gl.bindVertexArray(b.vao);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, Math.min(b.count, opts.count ?? b.count));
  gl.bindVertexArray(null);
  if (soft || attribute || visibility) {
    if (blendWas) gl.enable(gl.BLEND); else gl.disable(gl.BLEND);
    gl.depthMask(true);
    gl.colorMask(true, true, true, true);
  }
}

/** Make `classes` the tile's class attribute (one byte per splat); a class buffer the tile already has is deleted. */
function attachClasses(gl: WebGL2RenderingContext, b: SurfelBuffers, classes: Uint8Array): void {
  const buffer = gl.createBuffer();
  if (!buffer) throw new Error("createBuffer failed");
  if (b.classBuffer) {
    gl.deleteBuffer(b.classBuffer);
    const i = b.buffers.indexOf(b.classBuffer);
    if (i >= 0) b.buffers.splice(i, 1);
  }
  b.buffers.push(buffer);
  b.classBuffer = buffer;
  gl.bindVertexArray(b.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, classes, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(LOC.cls);
  gl.vertexAttribPointer(LOC.cls, 1, gl.UNSIGNED_BYTE, false, 0, 0);
  gl.vertexAttribDivisor(LOC.cls, 1);
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  b.hasClasses = true;
}

/** Give a tile that is already on the GPU its class codes (they arrive after the tile, once the class plane is inflated). */
export function setBufferClasses(gl: WebGL2RenderingContext, b: SurfelBuffers, classes: Uint8Array): void {
  if (classes.byteLength !== b.count) return; // a plane of another block: ignore
  attachClasses(gl, b, classes);
}

export function deleteSurfelBuffers(gl: WebGL2RenderingContext, b: SurfelBuffers): void {
  if (b.inferred) deleteSurfelBuffers(gl, b.inferred);
  for (const buffer of b.buffers) gl.deleteBuffer(buffer);
  gl.deleteVertexArray(b.vao);
}

export function deleteSurfelProgram(gl: WebGL2RenderingContext, p: SurfelProgram): void {
  gl.deleteProgram(p.program);
}
