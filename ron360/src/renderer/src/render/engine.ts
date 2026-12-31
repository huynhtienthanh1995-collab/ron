import { NO_EFFECTS, type EventConfig, type RenderJob, type Template } from '@shared/types'
import { customTimeline, framesFor, isMotion, makeTimeline, styleAt, type Style, type Timeline } from '@shared/timeline'
import { LOOK, mixLooks } from './looks'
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

/** Mọi thứ cần biết để vẽ từng khung thành phẩm, tính một lần cho cả video. */
export interface Plan {
  tl: Timeline
  outFps: number
  frames: { index: number; weight: number }[][]
  style: (t: number) => Style
  /** Mẫu tự chỉnh: hiệu ứng mạnh đều trong đoạn, không yếu đi theo tốc độ. */
  steady: boolean
}
export function makePlan(
  ev: Pick<EventConfig, 'motion' | 'look' | 'effects'>, template: Template | undefined,
  o: { count: number; fps: number; outFps: number; outSec: number }
): Plan {
  const source = o.count / o.fps
  const tl = template ? customTimeline(template, source) : makeTimeline(isMotion(ev.motion) ? ev.motion : 'ramp', source, o.outSec)
  // Kiểu có sẵn là một đoạn duy nhất mang hiệu ứng của sự kiện.
  const segs = template?.segments ?? [{ sec: o.outSec, speed: 1, fx: { ...NO_EFFECTS, ...ev.effects } }]
  const style = (t: number): Style => styleAt(t, segs, ev.look)
  const frames = Array.from({ length: Math.round(tl.duration * o.outFps) }, (_, n) => {
    const { fx } = style(n / o.outFps)
    return framesFor(tl, n / o.outFps, { fps: o.fps, count: o.count, outFps: o.outFps, blur: fx.blur > 0.5, ghost: fx.ghost })
  })
  return { tl, outFps: o.outFps, frames, style, steady: !!template }
}

/** Bộ vẽ dùng chung cho lúc dựng thật và lúc xem trước, nên xem trước thấy sao thì video ra vậy. */
export class Engine {
  private gl: GL
  private mix; private blur; private fin
  private base: Target; private b1: Target; private b2: Target; private out: Target
  private over: WebGLTexture
  private bitmaps = new Map<number, Promise<ImageBitmap>>()
  private textures = new Map<number, WebGLTexture>()

  constructor(
    canvas: OffscreenCanvas | HTMLCanvasElement, private W: number, private H: number,
    private source: FrameIO['frame'], private cache: number
  ) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' }) as GL | null
    if (!gl) throw new Error('Máy này không mở được card đồ hoạ (WebGL2).')
    this.gl = gl
    const quad = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, quad)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    this.mix = program(gl, MIX)
    this.blur = program(gl, BLUR)
    this.fin = program(gl, FINAL)
    this.base = target(gl, W, H)
    this.b1 = target(gl, W >> 2, H >> 2)
    this.b2 = target(gl, W >> 2, H >> 2)
    this.out = target(gl, W, H)
    this.over = texture(gl)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
  }

  setOverlay(c: HTMLCanvasElement): void {
    const { gl } = this
    this.bind(0, this.over)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  }

  private bind(unit: number, tex: WebGLTexture): void {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit)
    this.gl.bindTexture(this.gl.TEXTURE_2D, tex)
  }
  private pass(t: Target | null): void {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, t?.fb ?? null)
    gl.viewport(0, 0, t?.w ?? this.W, t?.h ?? this.H)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  private want(i: number): Promise<ImageBitmap> {
    let b = this.bitmaps.get(i)
    if (!b) {
      b = this.source(i).then((d) => createImageBitmap(new Blob([d], { type: 'image/jpeg' }), { colorSpaceConversion: 'none' }))
      b.catch(() => undefined)
      this.bitmaps.set(i, b)
    }
    return b
  }
  private async load(i: number, keep: Set<number>): Promise<WebGLTexture> {
    const { gl, textures, bitmaps } = this
    const have = textures.get(i)
    if (have) {
      textures.delete(i)
      textures.set(i, have)
      return have
    }
    const bmp = await this.want(i)
    bitmaps.delete(i)
    const old = textures.size >= this.cache ? [...textures.keys()].find((k) => !keep.has(k)) : undefined
    let t: WebGLTexture
    if (old !== undefined) {
      t = textures.get(old)!
      textures.delete(old)
    } else t = texture(gl)
    this.bind(0, t)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
    bmp.close()
    textures.set(i, t)
    return t
  }

  /** Vẽ khung thứ n. Có pixels thì đọc kết quả ra đó, không thì vẽ thẳng lên canvas. */
  async draw(plan: Plan, n: number, ahead: number, pixels?: Uint8Array): Promise<void> {
    const { gl, mix, blur, fin, base, b1, b2 } = this
    if (gl.isContextLost()) throw new Error('Card đồ hoạ bị ngắt giữa chừng. Bấm Dựng lại.')
    // Đọc và giải nén trước vài khung thành phẩm, vì phần này chạy song song được.
    const soon = new Set<number>()
    for (let k = n; k < Math.min(plan.frames.length, n + ahead); k++) for (const f of plan.frames[k]) soon.add(f.index)
    for (const [i, b] of this.bitmaps) {
      // Tua sang chỗ khác khi xem trước: bỏ các hình đã giải nén mà không dùng tới nữa.
      if (!soon.has(i)) {
        this.bitmaps.delete(i)
        void b.then((x) => x.close(), () => undefined)
      }
    }
    for (const i of soon) if (!this.textures.has(i)) void this.want(i)
    const need = plan.frames[n]
    const keep = new Set(need.map((f) => f.index))
    const weights = new Float32Array(8)
    const tex: WebGLTexture[] = []
    for (const [k, f] of need.entries()) {
      tex.push(await this.load(f.index, keep))
      weights[k] = f.weight
    }
    const t = n / plan.outFps
    const { fx, looks, push } = plan.style(t)
    gl.useProgram(mix.p)
    for (let k = 0; k < 8; k++) {
      this.bind(k, tex[k] ?? tex[0])
      gl.uniform1i(mix.u(`f${k}`), k)
    }
    gl.uniform1fv(mix.u('w'), weights)
    this.pass(base)

    if (fx.glow > 0) {
      gl.useProgram(blur.p)
      gl.uniform1i(blur.u('src'), 0)
      this.bind(0, base.tex)
      gl.uniform1f(blur.u('cut'), 0.62)
      gl.uniform2f(blur.u('dir'), 1.6 / b1.w, 0)
      this.pass(b1)
      this.bind(0, b1.tex)
      gl.uniform1f(blur.u('cut'), 0)
      gl.uniform2f(blur.u('dir'), 0, 1.6 / b1.h)
      this.pass(b2)
    }

    const { steady } = plan
    const fast = Math.min(1, Math.max(0, (Math.abs(plan.tl.speed(t)) - 1.4) / 2))
    // Mỗi lần đổi nhịp: chớp sáng tắt dần và khung hình bung ra rồi co lại.
    let hit = 0
    for (const at of plan.tl.hits) if (t >= at) hit = Math.max(hit, Math.exp(-(t - at) * 7))
    if (!steady) hit *= fx.flash
    const look = mixLooks(looks.map((l) => [LOOK[l.id], l.weight]))
    gl.useProgram(fin.p)
    this.bind(0, base.tex)
    this.bind(1, b2.tex)
    this.bind(2, this.over)
    gl.uniform1i(fin.u('img'), 0)
    gl.uniform1i(fin.u('bloom'), 1)
    gl.uniform1i(fin.u('over'), 2)
    gl.uniform2f(fin.u('res'), this.W, this.H)
    const f1 = (k: string, v: number): void => gl.uniform1f(fin.u(k), v)
    f1('time', t)
    f1('zoom', 1 + 0.09 * hit + 0.05 * fast + 0.32 * push + 0.05 * fx.shake)
    gl.uniform2f(fin.u('shake'),
      fx.shake * (0.012 * Math.sin(t * 57) + 0.007 * Math.sin(t * 91 + 1)), fx.shake * (0.008 * Math.sin(t * 67 + 2) + 0.005 * Math.sin(t * 103)))
    f1('mirror', fx.mirror)
    f1('spin', 0.16 * fast * fx.blur)
    f1('glow', (0.55 + 0.35 * fast) * fx.glow)
    f1('flash', 0.6 * hit * hit)
    f1('rgb', (steady ? 0.02 : 0.004 + 0.022 * Math.max(fast, hit)) * fx.rgb)
    f1('sparkle', (steady ? 1 : 1 - 0.8 * fast) * fx.sparkle)
    f1('leak', 0.45 * fx.leak)
    f1('grain', look.grain)
    f1('vign', look.vign)
    gl.uniform3fv(fin.u('gain'), look.gain)
    gl.uniform3fv(fin.u('lift'), look.lift)
    f1('sat', look.sat)
    f1('con', look.con)
    f1('gam', look.gam)
    this.pass(pixels ? this.out : null)
    if (pixels) gl.readPixels(0, 0, this.W, this.H, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const err = gl.getError()
    if (err) throw new Error(`Card đồ hoạ báo lỗi ${err}.`)
  }

  /** Trả bộ nhớ card đồ hoạ ngay, vì mỗi sự kiện dựng cả trăm clip. */
  close(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** Giữ ít khung hình trong card đồ hoạ: mỗi khung 1080x1920 tốn 8 MB. */
const CACHE = 24

export async function render(job: RenderJob, io: FrameIO): Promise<void> {
  const { width: W, height: H, event: ev } = job
  const engine = new Engine(new OffscreenCanvas(W, H), W, H, io.frame, CACHE)
  try {
    engine.setOverlay(await drawOverlay(ev, W, H, job.framePng, job.logo))
    const plan = makePlan(ev, job.template, { count: job.frameCount, fps: job.fps, outFps: job.outFps, outSec: job.outFrames / job.outFps })
    const pixels = new Uint8Array(W * H * 4)
    for (let n = 0; n < job.outFrames; n++) {
      // Lệch một khung vì làm tròn thì lặp khung cuối, để video đủ thời lượng.
      await engine.draw(plan, Math.min(n, plan.frames.length - 1), 4, pixels)
      await io.write(n, pixels)
    }
  } finally {
    engine.close()
  }
}
