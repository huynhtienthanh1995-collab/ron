import type { EventEmitter } from 'node:events'

export interface PhoneInfo {
  name: string
  battery?: number
  fps?: number
  /** App đang mở camera và quay được ngay. */
  ready: boolean
}
export interface PhoneCommand {
  cmd: 'quay' | 'nghi'
  id?: string
  giay?: number
}

interface Job {
  id: string
  started: boolean
  onStart: () => void
  onProgress: (p: number) => void
  done: (file: string) => void
  fail: (e: Error) => void
  timer?: NodeJS.Timeout
}

/**
 * iPhone chạy app Ron360 làm máy quay. iPhone luôn giữ sẵn một yêu cầu "chờ lệnh" tới máy tính,
 * nên máy tính bấm quay là iPhone nhận ngay mà không cần biết địa chỉ của iPhone.
 */
export class PhoneCamera {
  info: PhoneInfo | null = null
  private waiting: { give: (c: PhoneCommand) => void; timer: NodeJS.Timeout } | null = null
  private next: PhoneCommand | null = null
  private seen = 0
  private job: Job | null = null
  private received = new Set<string>()

  constructor(
    private onChange: () => void,
    private opts = { poll: 20000, lost: 6000, start: 6000, stall: 45000 }
  ) {}

  get connected(): boolean {
    return !!this.info && (!!this.waiting || !!this.job || Date.now() - this.seen < this.opts.lost)
  }

  /** iPhone xin lệnh kế tiếp. Trả lời ngay khi có lệnh, không thì trả "nghỉ" sau một lúc để giữ đường nối. */
  wait(info: PhoneInfo, req: EventEmitter): Promise<PhoneCommand> {
    const changed = !this.connected || JSON.stringify(info) !== JSON.stringify(this.info)
    this.info = info
    this.seen = Date.now()
    this.waiting?.give({ cmd: 'nghi' })
    if (this.next) {
      const c = this.next
      this.next = null
      return Promise.resolve(c)
    }
    return new Promise((ok) => {
      const give = (c: PhoneCommand): void => {
        clearTimeout(me.timer)
        req.off('close', gone)
        if (this.waiting === me) this.waiting = null
        this.seen = Date.now()
        ok(c)
      }
      const gone = (): void => {
        give({ cmd: 'nghi' })
        setTimeout(this.onChange, this.opts.lost + 100)
      }
      const me = { give, timer: setTimeout(gone, this.opts.poll) }
      this.waiting = me
      req.once('close', gone)
      if (changed) this.onChange()
    })
  }

  /** Bảo iPhone quay rồi đợi clip tự sang. Trả về file đã nhận. */
  record(seconds: number, id: string, onStart: () => void, onProgress: (p: number) => void): Promise<string> {
    if (!this.connected || !this.info?.ready) return Promise.reject(new Error('iPhone chưa sẵn sàng. Mở app Ron360 trên iPhone.'))
    if (this.job) return Promise.reject(new Error('iPhone đang bận.'))
    return new Promise<string>((ok, bad) => {
      const end = (): void => {
        clearTimeout(job.timer)
        if (this.job === job) this.job = null
        this.next = null
      }
      const job: Job = {
        id, started: false, onStart, onProgress,
        done: (f) => { end(); ok(f) },
        fail: (e) => { end(); bad(e) }
      }
      this.job = job
      this.arm(job, this.opts.start, 'iPhone không trả lời lệnh quay. Kiểm tra app Ron360 trên iPhone còn mở không.')
      const c: PhoneCommand = { cmd: 'quay', id, giay: seconds }
      if (this.waiting) this.waiting.give(c)
      else this.next = c
      this.length = seconds
    })
  }
  private length = 0

  private arm(job: Job, ms: number, why: string): void {
    clearTimeout(job.timer)
    job.timer = setTimeout(() => job.fail(new Error(why)), ms)
  }
  private late = 'iPhone đã quay nhưng clip chưa sang được. App trên iPhone giữ clip và tự gửi lại khi có mạng.'

  started(id: string): void {
    this.seen = Date.now()
    if (this.job?.id !== id || this.job.started) return
    this.job.started = true
    this.arm(this.job, this.length * 1000 + this.opts.stall, this.late)
    this.job.onStart()
  }

  failed(id: string, why: string): void {
    this.seen = Date.now()
    if (this.job?.id === id) this.job.fail(new Error(`iPhone không quay được: ${why.slice(0, 200)}`))
  }

  progress(id: string, p: number): void {
    this.seen = Date.now()
    if (this.job?.id !== id) return
    this.arm(this.job, this.opts.stall, this.late)
    this.job.onProgress(p)
  }

  /** Clip này đã nhận rồi: iPhone gửi lại vì chưa nghe được câu trả lời lần trước. */
  has(id: string): boolean {
    return this.received.has(id)
  }

  /** Trả về false khi không ai đang đợi clip này (sang muộn), để bên ngoài tự đưa vào hàng dựng. */
  arrived(id: string, file: string): boolean {
    this.seen = Date.now()
    this.received.add(id)
    if (this.job?.id !== id) return false
    this.job.done(file)
    return true
  }
}
