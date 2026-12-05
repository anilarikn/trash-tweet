import { BANDS, MIN_GRAD } from './field';

const f = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export const QUAD_VS = /* glsl */ `#version 300 es
in vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

/**
 * Burn compositor. One pass over the overlay, premultiplied output:
 *   material (scorch → char → glowing edge → hole) inside the element,
 *   then semi-transparent smoke, then flames licking up from the burning edge.
 * The element's real pixels stay underneath; the hole is filled with the
 * page background so the element appears to be consumed.
 */
export const BURN_FS = /* glsl */ `#version 300 es
precision highp float;

uniform sampler2D u_field;
uniform vec2 u_res;
uniform float u_scale;
uniform vec4 u_rect;
uniform float u_radius;
uniform float u_f;
uniform float u_u;
uniform float u_time;
uniform vec3 u_bg;
uniform float u_dark;
uniform float u_seed;
uniform vec2 u_origin;
uniform float u_fx;
uniform float u_flameH;
uniform float u_smokeH;
uniform float u_smoke;
uniform float u_intensity;

out vec4 o;

#define SCORCH ${f(BANDS.scorchStart)}
#define CHAR ${f(BANDS.charStart)}
#define GLOW ${f(BANDS.glowStart)}
#define HOLE ${f(BANDS.hole)}
#define MIN_GRAD ${MIN_GRAD}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), q = fract(p);
  vec2 u = q * q * (3.0 - 2.0 * q);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = m * p; a *= 0.5; }
  return s / 0.9375;
}
float sdRoundRect(vec2 p, vec2 c, vec2 h, float r) {
  vec2 q = abs(p - c) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float inRect(vec2 p) {
  return step(sdRoundRect(p, u_rect.xy + u_rect.zw * 0.5, u_rect.zw * 0.5, u_radius), 0.0);
}
// r = ignition time, g = |grad t| per css px
float fieldAt(vec2 p) {
  return texture(u_field, (p - u_rect.xy) / u_rect.zw).r;
}
// Signed distance in css px past the burn front (positive = burnt).
float distAt(vec2 p) {
  vec2 v = texture(u_field, (p - u_rect.xy) / u_rect.zw).rg;
  return (u_f - v.x) / max(v.y, MIN_GRAD);
}
vec4 over(vec4 top, vec4 under) { return top + under * (1.0 - top.a); }

vec3 fireRamp(float x) {
  vec3 c = mix(vec3(0.55, 0.04, 0.0), vec3(1.0, 0.36, 0.02), smoothstep(0.0, 0.4, x));
  c = mix(c, vec3(1.0, 0.72, 0.22), smoothstep(0.4, 0.75, x));
  return mix(c, vec3(1.0, 0.9, 0.62), smoothstep(0.9, 1.0, x));
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_scale;
  float t = u_time;
  vec4 col = vec4(0.0);

  // ---------- material ----------
  float inside = inRect(p);
  if (inside > 0.5) {
    float d = distAt(p)
            + (fbm(p * 0.045 + u_seed) - 0.5) * 16.0
            + (vnoise(p * 0.35 + u_seed * 3.1) - 0.5) * 2.5;
    if (d > SCORCH) {
      float holeD = HOLE + (vnoise(p * 0.08 + 7.0 + u_seed) - 0.5) * 6.0;
      // scorch: warm brown tint deepening towards the front
      float aS = smoothstep(SCORCH, CHAR, d) * 0.55;
      col = vec4(vec3(0.38, 0.2, 0.07) * aS, aS);
      // char: blistered, nearly black
      float aC = smoothstep(CHAR, GLOW - 1.0, d);
      float blister = 0.7 + 0.6 * vnoise(p * 0.3 + u_seed);
      col = mix(col, vec4(vec3(0.05, 0.035, 0.03) * blister, 0.97), aC);
      // glowing cracks inside fresh char
      float crack = smoothstep(0.62, 0.7, fbm(p * 0.09 + u_seed * 1.7)) * aC;
      float pulse = 0.6 + 0.4 * sin(t * 9.0 + hash(floor(p * 0.25)) * 6.28);
      col.rgb += vec3(1.0, 0.3, 0.02) * crack * pulse * 0.75;
      // incandescent rim right before the hole
      float heat = smoothstep(GLOW, holeD, d);
      float flick = 0.8 + 0.2 * vnoise(p * 0.2 + vec2(0.0, t * 7.0));
      col.rgb = mix(col.rgb, fireRamp(heat * flick), smoothstep(0.0, 0.25, heat) * col.a);
      // consumed
      col = mix(col, vec4(u_bg, 1.0), smoothstep(holeD, holeD + 1.3, d));
    }
  }

  if (u_fx > 0.5) {
    // heat shimmer applied to the flame & smoke lookups
    vec2 hp = p;
    hp.x += (vnoise(vec2(p.y * 0.07 - t * 4.0, p.x * 0.03)) - 0.5) * 7.0;

    // ---------- smoke ----------
    float smoke = 0.0;
    for (int i = 1; i <= 6; i++) {
      float h = float(i) / 6.0;
      vec2 q = hp + vec2(sin(t * 1.3 + h * 4.0 + p.y * 0.02) * 16.0 * h, h * u_smokeH);
      if (inRect(q) < 0.5) continue;
      float sq = u_f - fieldAt(q);
      smoke += smoothstep(0.0, 0.06, sq) * (1.0 - smoothstep(0.1, 0.5, sq)) * (1.0 - h * 0.5);
    }
    smoke /= 4.25;
    float sn = fbm(vec2(p.x * 0.017, (p.y + t * 48.0) * 0.022) + u_seed * 2.0);
    smoke *= smoothstep(0.3, 0.8, sn);
    float sa = clamp(smoke, 0.0, 1.0) * 0.36 * u_smoke;
    vec3 sc = u_dark > 0.5 ? vec3(0.46, 0.44, 0.42) : vec3(0.30, 0.28, 0.27);
    col = over(vec4(sc * sa, sa), col);

    // ---------- flames ----------
    // Vertical blur of the burning edge, advected upward and cut into
    // tongues by stretched, rising noise.
    float flame = 0.0;
    for (int i = 1; i <= 10; i++) {
      float h = float(i) / 10.0;
      float wob = vnoise(vec2(float(i) * 1.7 + p.x * 0.015, t * 2.2)) - 0.5;
      vec2 q = hp + vec2(wob * 14.0 * h, h * u_flameH);
      if (inRect(q) < 0.5) continue;
      float dq = distAt(q);
      flame += smoothstep(-16.0, 0.0, dq) * (1.0 - smoothstep(4.0, 20.0, dq)) * (1.0 - h * 0.85);
    }
    flame /= 4.0;
    float rise = p.y + t * 120.0;
    float tongues = fbm(vec2(p.x * 0.065 + u_seed, rise * 0.022));
    float detail = vnoise(vec2(p.x * 0.16, (p.y + t * 190.0) * 0.07));
    float shape = smoothstep(0.3, 0.72, tongues) * (0.65 + 0.7 * detail);
    flame = clamp(flame * (0.25 + 1.6 * shape) * u_intensity, 0.0, 1.4);
    float fl = smoothstep(0.22, 1.0, flame);
    float fa = smoothstep(0.0, 0.35, fl) * (u_dark > 0.5 ? 0.85 : 0.95);
    vec3 fcol = mix(vec3(0.9, 0.18, 0.02), vec3(1.0, 0.55, 0.08), smoothstep(0.15, 0.55, fl));
    fcol = mix(fcol, vec3(1.0, 0.85, 0.42), smoothstep(0.6, 0.95, fl));
    col = over(vec4(fcol * fa, fa), col);

    // ---------- ignition flare ----------
    float d = length(p - u_origin);
    float flare = exp(-d * d / 700.0) * smoothstep(0.0, 0.03, u_u) * (1.0 - smoothstep(0.05, 0.2, u_u));
    col.rgb += vec3(1.0, 0.7, 0.3) * flare * 0.9;
    col.a = max(col.a, flare * 0.6);
  }

  o = clamp(col, 0.0, 1.0);
}
`;

export const POINTS_VS = /* glsl */ `#version 300 es
in vec2 a_pos;
in float a_size;
in float a_kind;
in vec4 a_color;
uniform vec2 u_res;
uniform float u_scale;
out vec4 v_color;
out float v_kind;
void main() {
  vec2 px = a_pos * u_scale;
  gl_Position = vec4(px.x / u_res.x * 2.0 - 1.0, 1.0 - px.y / u_res.y * 2.0, 0.0, 1.0);
  // embers get a halo, so their sprite is larger than their core
  gl_PointSize = a_size * u_scale * (a_kind < 1.0 ? 3.0 : 1.0);
  v_color = a_color;
  v_kind = a_kind;
}
`;

export const POINTS_FS = /* glsl */ `#version 300 es
precision mediump float;
in vec4 v_color;
in float v_kind;
out vec4 o;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  float a;
  if (v_kind < 1.0) {
    float core = 1.0 - smoothstep(0.08, 0.17, r);
    float halo = (1.0 - smoothstep(0.0, 0.5, r));
    a = core + halo * halo * 0.45;
  } else {
    float seed = fract(v_kind) * 40.0;
    float ang = atan(c.y, c.x);
    float edge = 0.33 + 0.1 * sin(ang * 3.0 + seed) + 0.06 * sin(ang * 5.0 + seed * 1.7);
    a = 1.0 - smoothstep(edge - 0.07, edge, r);
  }
  o = v_color * clamp(a, 0.0, 1.0);
}
`;
