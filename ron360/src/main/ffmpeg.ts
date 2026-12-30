import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

export interface VideoInfo {
  duration: number
  fps: number
  width: number
  height: number
  /** Video HDR (iPhone hay quay kiểu này), phải đổi về màu thường kẻo bị bạc. */
  hdr: boolean
}

/** Đọc thông tin video từ phần ffmpeg in ra, vì gói kèm app không có ffprobe. */
export function parseInfo(log: string): VideoInfo {
  const d = /Duration: (\d+):(\d+):([\d.]+)/.exec(log)
  const v = log.split('\n').find((l) => /Stream #.*Video:/.test(l) && !/attached pic/.test(l))
  const size = v && /[ ,](\d{2,5})x(\d{2,5})/.exec(v)
  if (!d || !v || !size) throw new Error('File này không phải video đọc được.')
  const fps = /([\d.]+) fps/.exec(v) ?? /([\d.]+) tbr/.exec(v)
  let [width, height] = [Number(size[1]), Number(size[2])]
  const rot = /rotation of (-?[\d.]+) degrees/.exec(log)
  if (rot && Math.abs(Math.round(Number(rot[1]))) % 180 === 90) [width, height] = [height, width]
  return {
    duration: Number(d[1]) * 3600 + Number(d[2]) * 60 + Number(d[3]),
    fps: fps ? Number(fps[1]) : 30,
    width,
    height,
    hdr: /arib-std-b67|smpte2084/.test(v)
  }
}

export class Ffmpeg {
  private running = new Set<ChildProcess>()
  constructor(readonly bin: string) {}

  killAll(): void {
    for (const p of this.running) p.kill('SIGKILL')
  }

  start(args: string[], onLog?: (s: string) => void): { proc: ChildProcess; done: Promise<string> } {
    const proc = spawn(this.bin, ['-hide_banner', '-nostdin', ...args], { stdio: ['pipe', 'ignore', 'pipe'], windowsHide: true })
    this.running.add(proc)
    let log = ''
    proc.stderr!.on('data', (b: Buffer) => {
      const s = b.toString()
      log = (log + s).slice(-20000)
      onLog?.(s)
    })
    // Khi ffmpeg chết giữa chừng, lỗi thật nằm ở "done"; lỗi ghi vào ống chỉ là hệ quả.
    proc.stdin!.on('error', () => undefined)
    const done = new Promise<string>((ok, bad) => {
      proc.once('error', (e) => {
        this.running.delete(proc)
        bad(e)
      })
      proc.once('close', (code) => {
        this.running.delete(proc)
        if (code === 0) ok(log)
        else bad(new Error(`ffmpeg lỗi ${code}: ${log.trim().split('\n').slice(-3).join(' ')}`))
      })
    })
    done.catch(() => undefined)
    return { proc, done }
  }

  async probe(file: string): Promise<VideoInfo> {
    // Không có đầu ra nên ffmpeg luôn thoát với mã lỗi; phần cần đọc vẫn được in.
    let log = ''
    await this.start(['-i', file], (s) => (log += s)).done.catch(() => undefined)
    return parseInfo(log)
  }

  /** Tách clip gốc thành từng ảnh JPEG đứng 9:16, để dựng nhanh chậm và tua ngược tuỳ ý. */
  async extract(
    file: string, dir: string, info: VideoInfo,
    o: { width: number; height: number; fps: number; maxSec: number; rotate: number },
    onProgress: (p: number) => void
  ): Promise<number> {
    fs.mkdirSync(dir, { recursive: true })
    const total = Math.min(info.duration, o.maxSec) * o.fps
    const turn = { 0: [], 90: ['transpose=1'], 180: ['hflip', 'vflip'], 270: ['transpose=2'] }[o.rotate] ?? []
    const vf = [
      `fps=${o.fps}`,
      ...turn,
      ...(info.hdr
        ? ['zscale=t=linear:npl=203', 'format=gbrpf32le', 'zscale=p=bt709', 'tonemap=mobius', 'zscale=t=bt709:m=bt709:r=tv', 'format=yuv420p']
        : []),
      `scale=${o.width}:${o.height}:force_original_aspect_ratio=increase:flags=bicubic:out_color_matrix=bt601:out_range=pc`,
      `crop=${o.width}:${o.height}`,
      'format=yuvj420p'
    ]
    await this.start(
      ['-y', '-t', String(o.maxSec), '-i', file, '-an', '-sn', '-dn', '-map', '0:v:0', '-vf', vf.join(','), '-q:v', '3', path.join(dir, '%06d.jpg')],
      (s) => {
        const m = /frame=\s*(\d+)/.exec(s)
        if (m) onProgress(Math.min(1, Number(m[1]) / total))
      }
    ).done
    const n = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).length
    if (n < 10) throw new Error('Clip quá ngắn, không dựng được.')
    return n
  }

  /** Nhận khung hình RGBA qua stdin (dòng đầu là đáy ảnh, đúng thứ tự WebGL trả về), ra MP4 kèm nhạc. */
  encode(out: string, o: { width: number; height: number; fps: number; seconds: number; music?: string; musicStart: number }) {
    const fade = Math.max(0, o.seconds - 1)
    return this.start([
      '-y', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${o.width}x${o.height}`, '-r', String(o.fps), '-i', 'pipe:0',
      ...(o.music ? ['-stream_loop', '-1', '-ss', String(o.musicStart), '-i', o.music, '-map', '0:v', '-map', '1:a:0'] : []),
      '-vf', 'vflip,scale=out_color_matrix=bt709:out_range=tv,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-maxrate', '14M', '-bufsize', '20M', '-profile:v', 'high',
      '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
      ...(o.music ? ['-af', `afade=t=in:d=0.2,afade=t=out:st=${fade}:d=1`, '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2'] : []),
      '-t', String(o.seconds), '-movflags', '+faststart', out
    ])
  }
}
