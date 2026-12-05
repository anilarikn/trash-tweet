import { FLOATS_PER_PARTICLE, type ParticleSystem } from './particles';
import type { FireRenderer, FrameParams, SceneSetup } from './renderer';
import { BURN_FS, POINTS_FS, POINTS_VS, QUAD_VS } from './shaders';

interface Pending {
  prog: WebGLProgram;
  shaders: WebGLShader[];
}

/** Start compiling + linking without querying status (which would block). */
function startProgram(gl: WebGL2RenderingContext, vs: string, fs: string): Pending {
  const prog = gl.createProgram();
  const shaders: WebGLShader[] = [];
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
    shaders.push(sh);
  }
  gl.linkProgram(prog);
  return { prog, shaders };
}

function finishProgram(gl: WebGL2RenderingContext, p: Pending): boolean {
  const ok = gl.getProgramParameter(p.prog, gl.LINK_STATUS) as boolean;
  if (!ok && !gl.isContextLost()) {
    const logs = p.shaders.map((s) => gl.getShaderInfoLog(s)).join('\n');
    console.warn('Trash Tweet: shader failed to build\n' + logs + gl.getProgramInfoLog(p.prog));
  }
  for (const s of p.shaders) {
    gl.detachShader(p.prog, s);
    gl.deleteShader(s);
  }
  return ok;
}

type Uniforms = Record<string, WebGLUniformLocation | null>;

function uniforms(gl: WebGL2RenderingContext, prog: WebGLProgram, names: string[]): Uniforms {
  const u: Uniforms = {};
  for (const n of names) u[n] = gl.getUniformLocation(prog, n);
  return u;
}

/**
 * GPU renderer (WebGL2). Returns null if WebGL2 is unavailable so the caller
 * can fall back. Shaders compile in parallel where KHR_parallel_shader_compile
 * is available: `ready()` reports when the first frame can be drawn without
 * stalling the page.
 */
export function createWebGLRenderer(canvas: HTMLCanvasElement, s: SceneSetup): FireRenderer | null {
  let gl: WebGL2RenderingContext | null = null;
  try {
    gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'default',
    });
  } catch {
    gl = null;
  }
  if (!gl) return null;
  const g = gl;
  const parallel = g.getExtension('KHR_parallel_shader_compile') as { COMPLETION_STATUS_KHR: number } | null;

  const burnP = startProgram(g, QUAD_VS, BURN_FS);
  const ptsP = startProgram(g, POINTS_VS, POINTS_FS);
  const burnProg = burnP.prog;
  const ptsProg = ptsP.prog;

  let lost = false;
  const onLost = (e: Event) => {
    e.preventDefault();
    lost = true;
  };
  canvas.addEventListener('webglcontextlost', onLost);

  // Resources that don't depend on the programs being linked.
  const quadVao = g.createVertexArray();
  const quadBuf = g.createBuffer();
  const ptsVao = g.createVertexArray();
  const ptsBuf = g.createBuffer();
  const tex = g.createTexture();
  g.bindTexture(g.TEXTURE_2D, tex);
  g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
  // RG16F: ignition time + gradient. Half-float linear filtering is core in WebGL2.
  const n = s.field.data.length;
  const packed = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    packed[i * 2] = s.field.data[i];
    packed[i * 2 + 1] = s.field.grad[i];
  }
  g.texImage2D(g.TEXTURE_2D, 0, g.RG16F, s.field.cols, s.field.rows, 0, g.RG, g.FLOAT, packed);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);

  let state: 'pending' | 'ready' | 'failed' = 'pending';
  let bu: Uniforms = {};
  let ptsCapacity = 0;

  /** Program-dependent setup, run once both programs have linked. */
  const finish = () => {
    const ok = finishProgram(g, burnP) && finishProgram(g, ptsP);
    if (!ok) {
      state = 'failed';
      return;
    }
    g.bindVertexArray(quadVao);
    g.bindBuffer(g.ARRAY_BUFFER, quadBuf);
    g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const aPos = g.getAttribLocation(burnProg, 'a_pos');
    g.enableVertexAttribArray(aPos);
    g.vertexAttribPointer(aPos, 2, g.FLOAT, false, 0, 0);

    g.bindVertexArray(ptsVao);
    g.bindBuffer(g.ARRAY_BUFFER, ptsBuf);
    const stride = FLOATS_PER_PARTICLE * 4;
    const attrib = (name: string, size: number, offset: number) => {
      const loc = g.getAttribLocation(ptsProg, name);
      if (loc < 0) return;
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, size, g.FLOAT, false, stride, offset * 4);
    };
    attrib('a_pos', 2, 0);
    attrib('a_size', 1, 2);
    attrib('a_kind', 1, 3);
    attrib('a_color', 4, 4);
    g.bindVertexArray(null);

    bu = uniforms(g, burnProg, [
      'u_field', 'u_res', 'u_scale', 'u_rect', 'u_radius', 'u_f', 'u_u', 'u_time', 'u_bg', 'u_dark',
      'u_seed', 'u_origin', 'u_fx', 'u_flameH', 'u_smokeH', 'u_smoke', 'u_intensity',
    ]);
    const pu = uniforms(g, ptsProg, ['u_res', 'u_scale']);
    g.useProgram(burnProg);
    g.uniform1i(bu.u_field, 0);
    g.uniform2f(bu.u_res, canvas.width, canvas.height);
    g.uniform1f(bu.u_scale, s.scale);
    g.uniform1f(bu.u_radius, s.radius);
    g.uniform3f(bu.u_bg, s.bg[0], s.bg[1], s.bg[2]);
    g.uniform1f(bu.u_dark, s.dark ? 1 : 0);
    g.uniform1f(bu.u_seed, (s.seed % 1000) / 37.3);
    g.uniform1f(bu.u_fx, s.fx ? 1 : 0);
    g.uniform1f(bu.u_flameH, s.flameH);
    g.uniform1f(bu.u_smokeH, s.smokeH);
    g.uniform1f(bu.u_smoke, s.smoke);
    g.uniform1f(bu.u_intensity, s.intensity);
    g.useProgram(ptsProg);
    g.uniform2f(pu.u_res, canvas.width, canvas.height);
    g.uniform1f(pu.u_scale, s.scale);

    g.viewport(0, 0, canvas.width, canvas.height);
    g.enable(g.BLEND);
    g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
    g.clearColor(0, 0, 0, 0);
    state = 'ready';
  };

  return {
    ready() {
      if (state === 'pending') {
        if (lost) return 'failed';
        const done =
          !parallel ||
          (g.getProgramParameter(burnProg, parallel.COMPLETION_STATUS_KHR) &&
            g.getProgramParameter(ptsProg, parallel.COMPLETION_STATUS_KHR));
        if (done) finish();
      }
      return state === 'pending' ? false : state === 'ready' ? true : 'failed';
    },
    render(fr: FrameParams, particles: ParticleSystem | null) {
      if (lost || state !== 'ready') return;
      g.clear(g.COLOR_BUFFER_BIT);

      g.useProgram(burnProg);
      g.activeTexture(g.TEXTURE0);
      g.bindTexture(g.TEXTURE_2D, tex);
      g.uniform4f(bu.u_rect, fr.rect.x, fr.rect.y, fr.rect.w, fr.rect.h);
      g.uniform1f(bu.u_f, fr.f);
      g.uniform1f(bu.u_u, fr.u);
      g.uniform1f(bu.u_time, fr.time);
      g.uniform2f(bu.u_origin, fr.origin.x, fr.origin.y);
      g.bindVertexArray(quadVao);
      g.drawArrays(g.TRIANGLES, 0, 3);

      if (particles && particles.count > 0) {
        const count = particles.writeVertices(fr.time, s.height, s.dark);
        g.useProgram(ptsProg);
        g.bindVertexArray(ptsVao);
        g.bindBuffer(g.ARRAY_BUFFER, ptsBuf);
        if (ptsCapacity < particles.vertices.length) {
          ptsCapacity = particles.vertices.length;
          g.bufferData(g.ARRAY_BUFFER, ptsCapacity * 4, g.DYNAMIC_DRAW);
        }
        g.bufferSubData(g.ARRAY_BUFFER, 0, particles.vertices, 0, count * FLOATS_PER_PARTICLE);
        g.drawArrays(g.POINTS, 0, count);
      }
      g.bindVertexArray(null);
    },
    dispose() {
      canvas.removeEventListener('webglcontextlost', onLost);
      if (!g.isContextLost()) {
        g.deleteTexture(tex);
        g.deleteBuffer(quadBuf);
        g.deleteBuffer(ptsBuf);
        g.deleteVertexArray(quadVao);
        g.deleteVertexArray(ptsVao);
        g.deleteProgram(burnProg);
        g.deleteProgram(ptsProg);
      }
      // Release the context immediately instead of waiting for GC.
      g.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
