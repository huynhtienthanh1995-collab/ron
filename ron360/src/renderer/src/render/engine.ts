import type { RenderJob } from '@shared/types'
import { framesFor, makeTimeline } from '@shared/timeline'
import { LOOK } from './looks'
import { drawOverlay } from './overlay'
import { BLUR, FINAL, MIX, VERT } from './shaders'

type GL = WebGL2RenderingContext
interface Target { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }

function program(gl: GL, frag: string): { p: WebGLProgram; u: (n: string) => WebGLUniformLocation | null } {
  const p = gl.createProgram()
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!
    gl.shaderSource(s, src)
    gl.compileShader(s)
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Card đồ hoạ không chạy được hiệu ứng: ${gl.getShaderInfoLog(s)}`)
    gl.attachShader(p, s)
  }
  gl.bindAttribLocation(p, 0, 'p')
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Card đồ hoạ không chạy được hiệu ứng: ${gl.getProgramInfoLog(p)}`)
  const cache = new Map<string, WebGLUniformLocation | null>()
  return { p, u: (n) => (cache.has(n) ? cache.get(n)! : (cache.set(n, gl.getUniformLocation(p, n)), cache.get(n)!)) }
}

function texture(gl: GL): WebGLTexture {
  const t = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, t)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return t
}

function target(gl: GL, w: number, h: number): Target {
  const tex = texture(gl)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const fb = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  return { fb, tex, w, h }
}

export interface FrameIO {
  frame(i: number): Promise<Uint8Array<ArrayBuffer>>
  write(n: number, rgba: Uint8Array): Promise<void>
}

/** Giữ ít khung hình trong card đồ hoạ: mỗi khung 1080x1920 tốn 8 MB. */
const CACHE = 24

export async function render(job: RenderJob, io: FrameIO): Promise<void> {
  const { width: W, height: H, event: ev } = job
  const canvas = new OffscreenCanvas(W, H)
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' })
  if (!gl) throw new Error('Máy này không mở được card đồ hoạ (WebGL2).')
  try {
    const quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const mix = program(gl, MIX)
    const blur = program(gl, BLUR)
    const fin = program(gl, FINAL)
    const base = target(gl, W, H)
    const b1 = target(gl, W >> 2, H >> 2)
    const b2 = target(gl, W >> 2, H >> 2)
    const out = target(gl, W, H)
    const draw = (t: Target): void => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
      gl.viewport(0, 0, t.w, t.h)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    const bind = (unit: number, tex: WebGLTexture): void => {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, tex)
    }

    const over = texture(gl)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, await drawOverlay(ev, W, H, job.framePng, job.logo))
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)

    const tl = makeTimeline(ev.motion, job.frameCount / job.fps, job.outFrames / job.outFps)
    const plan = Array.from({ length: job.outFrames }, (_, n) =>
      framesFor(tl, n / job.outFps, { fps: job.fps, count: job.frameCount, outFps: job.outFps, blur: ev.effects.blur })
    )

    // Đọc và giải nén trước vài khung thành phẩm, vì phần này chạy song song được.
    const bitmaps = new Map<number, Promise<ImageBitmap>>()
    const want = (i: number): Promise<ImageBitmap> => {
      let b = bitmaps.get(i)
      if (!b) {
        b = io.frame(i).then((d) => createImageBitmap(new Blob([d], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' }))
        b.catch(() => undefined)
        bitmaps.set(i, b)
      }
      return b
    }
    const textures = new Map<number, WebGLTexture>()
    const load = async (i: number, keep: Set<number>): Promise<WebGLTexture> => {
      let t = textures.get(i)
      if (t) {
        textures.delete(i)
        textures.set(i, t)
        return t
      }
      const old = textures.size >= CACHE ? [...textures.keys()].find((k) => !keep.has(k)) : undefined
      if (old !== undefined) {
        t = textures.get(old)!
        textures.delete(old)
      } else t = texture(gl)
      const bmp = await want(i)
      bitmaps.delete(i)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, t)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      bmp.close()
      textures.set(i, t)
      return t
    }

    const fx = ev.effects
    const look = LOOK[ev.look]
    const pixels = new Uint8Array(W * H * 4)
    for (let n = 0; n < job.outFrames; n++) {
      if (gl.isContextLost()) throw new Error('Card đồ hoạ bị ngắt giữa chừng. Bấm Dựng lại.')
      for (let k = n; k < Math.min(job.outFrames, n + 4); k++) for (const f of plan[k]) if (!textures.has(f.index)) void want(f.index)
      const need = plan[n]
      const keep = new Set(need.map((f) => f.index))
      const weights = new Float32Array(8)
      const tex: WebGLTexture[] = []
      for (const [k, f] of need.entries()) {
        tex.push(await load(f.index, keep))
        weights[k] = f.weight
      }
      gl.useProgram(mix.p)
      for (let k = 0; k < 8; k++) {
        bind(k, tex[k] ?? tex[0])
        gl.uniform1i(mix.u(`f${k}`), k)
      }
      gl.uniform1fv(mix.u('w'), weights)
      draw(base)

      if (fx.glow) {
        gl.useProgram(blur.p)
        gl.uniform1i(blur.u('src'), 0)
        bind(0, base.tex)
        gl.uniform1f(blur.u('cut'), 0.62)
        gl.uniform2f(blur.u('dir'), 1.6 / b1.w, 0)
        draw(b1)
        bind(0, b1.tex)
        gl.uniform1f(blur.u('cut'), 0)
        gl.uniform2f(blur.u('dir'), 0, 1.6 / b1.h)
        draw(b2)
      }

      const t = n / job.outFps
      const fast = Math.min(1, Math.max(0, (Math.abs(tl.speed(t)) - 1.4) / 2))
      // Mỗi lần đổi nhịp: chớp sáng tắt dần và khung hình bung ra rồi co lại.
      let hit = 0
      for (const at of tl.hits) if (t >= at) hit = Math.max(hit, Math.exp(-(t - at) * 7))
      gl.useProgram(fin.p)
      bind(0, base.tex)
      bind(1, b2.tex)
      bind(2, over)
      gl.uniform1i(fin.u('img'), 0)
      gl.uniform1i(fin.u('bloom'), 1)
      gl.uniform1i(fin.u('over'), 2)
      gl.uniform2f(fin.u('res'), W, H)
      const f1 = (k: string, v: number): void => gl.uniform1f(fin.u(k), v)
      f1('time', t)
      f1('zoom', 1 + (fx.flash ? 0.09 * hit : 0) + 0.05 * fast)
      f1('spin', fx.blur ? 0.16 * fast : 0)
      f1('glow', fx.glow ? 0.55 + 0.35 * fast : 0)
      f1('flash', fx.flash ? 0.6 * hit * hit : 0)
      f1('rgb', fx.rgb ? 0.004 + 0.022 * Math.max(fast, hit) : 0)
      f1('sparkle', fx.sparkle ? 1 - 0.8 * fast : 0)
      f1('leak', fx.leak ? 0.45 : 0)
      f1('grain', look.grain)
      f1('vign', look.vign)
      gl.uniform3fv(fin.u('gain'), look.gain)
      gl.uniform3fv(fin.u('lift'), look.lift)
      f1('sat', look.sat)
      f1('con', look.con)
      f1('gam', look.gam)
      draw(out)
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const err = gl.getError()
      if (err) throw new Error(`Card đồ hoạ báo lỗi ${err}.`)
      await io.write(n, pixels)
    }
  } finally {
    // Trả bộ nhớ card đồ hoạ ngay, vì mỗi sự kiện dựng cả trăm clip.
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
