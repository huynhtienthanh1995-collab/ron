/** Chia tờ in cho nhiều máy in cùng khổ: tờ mới ra máy ít việc nhất và không bị lỗi. */
export interface QueueState {
  /** Mã các lệnh đang chờ hoặc đang in, cũ nhất trước. */
  jobs: string[]
  /** Lý do máy không in được, trống nếu bình thường. */
  problem?: string
}

/** Một tờ A4 chất lượng cao cũng hiếm khi quá 4 phút: lệnh đầu hàng đứng yên lâu hơn thì coi như kẹt. */
export const STUCK_MS = 4 * 60000
const POLL_MS = 30000

/** Lỗi sau khi hệ thống đã nhận lệnh: tờ có thể đã in, gửi lại sẽ ra thừa. */
export class MaybePrinted extends Error {}

export interface SheetResult {
  /** Số tờ đã gửi tới từng máy. */
  sent: Record<string, number>
  /** Máy bị bỏ qua và lý do. */
  skipped: Record<string, string>
  /** Lỗi khi không gửi hết số tờ. */
  error?: string
}

export class PrintPool {
  /** Tờ đang gửi, chưa kịp hiện trong hàng chờ của hệ thống. */
  private sending = new Map<string, number>()
  private lastUsed = new Map<string, number>()
  private front = new Map<string, { id: string; since: number }>()
  private turn: Promise<unknown> = Promise.resolve()
  private clock = 0
  private timer: NodeJS.Timeout | null = null

  constructor(
    private read: (names: string[]) => Promise<Record<string, QueueState>>,
    private now: () => number = Date.now
  ) {}

  /** Đọc hàng chờ và ghi nhận lệnh đầu hàng đứng yên bao lâu. Không đọc được thì coi như không biết gì. */
  private async states(names: string[]): Promise<Record<string, QueueState>> {
    const all = await this.read(names).catch((): Record<string, QueueState> => ({}))
    const out: Record<string, QueueState> = {}
    for (const n of names) {
      const s = all[n] ?? { jobs: [] }
      const id = s.jobs[0]
      if (!id) this.front.delete(n)
      else if (this.front.get(n)?.id !== id) this.front.set(n, { id, since: this.now() })
      const f = this.front.get(n)
      const stuck = f && this.now() - f.since >= STUCK_MS ? 'lệnh in đứng yên quá 4 phút' : undefined
      out[n] = { jobs: s.jobs, problem: s.problem ?? stuck }
    }
    return out
  }

  /** Theo dõi tới khi hết việc, để biết máy nào đang kẹt trước khi có tờ tiếp theo. */
  private watch(names: string[]): void {
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      void this.states(names).then((s) => {
        if (names.some((n) => s[n].jobs.length)) this.watch(names)
      })
    }, POLL_MS)
    this.timer.unref?.()
  }

  /** In `copies` tờ, mỗi tờ một lệnh. Các lượt in xếp hàng khi chọn máy để không cùng chọn một máy. */
  async print(names: string[], copies: number, send: (printer: string) => Promise<void>): Promise<SheetResult> {
    const result: SheetResult = { sent: {}, skipped: {} }
    let error: string | undefined
    const plan = this.turn.then(async () => {
      const states = await this.states(names)
      const failed = new Set<string>()
      const load = (n: string): number => states[n].jobs.length + (this.sending.get(n) ?? 0)
      const choose = (): string | undefined => {
        const left = names.filter((n) => !failed.has(n))
        const good = left.filter((n) => !states[n].problem)
        // Mọi máy đều báo lỗi: vẫn gửi vào máy ít việc nhất, tờ sẽ in khi máy được sửa.
        return [...(good.length ? good : left)].sort((a, b) => load(a) - load(b) || (this.lastUsed.get(a) ?? 0) - (this.lastUsed.get(b) ?? 0))[0]
      }
      const take = (n: string): void => {
        this.sending.set(n, (this.sending.get(n) ?? 0) + 1)
        this.lastUsed.set(n, ++this.clock)
      }
      for (const n of names) if (states[n].problem) result.skipped[n] = states[n].problem!
      const first = Array.from({ length: copies }, () => {
        const n = choose()!
        take(n)
        return n
      })
      return { first, failed, choose, take }
    })
    this.turn = plan.catch(() => undefined)
    const { first, failed, choose, take } = await plan
    const run = async (start: string): Promise<void> => {
      let n: string | undefined = start
      while (n) {
        const name: string = n
        try {
          await send(name)
          result.sent[name] = (result.sent[name] ?? 0) + 1
          return
        } catch (e) {
          failed.add(name)
          result.skipped[name] = (e as Error).message
          // Tờ có thể đã ra ở máy này: tính là đã gửi và nhắc nhân viên xem, không in lại ở máy kia.
          if (e instanceof MaybePrinted) {
            result.sent[name] = (result.sent[name] ?? 0) + 1
            return
          }
          error = (e as Error).message
        } finally {
          this.sending.set(name, (this.sending.get(name) ?? 1) - 1)
        }
        n = choose()
        if (n) take(n)
      }
      result.error = error
    }
    // Mỗi máy nhận các tờ của mình lần lượt, hai máy chạy cùng lúc.
    await Promise.all(names.map(async (m) => { for (const n of first.filter((x) => x === m)) await run(n) }))
    this.watch(names)
    return result
  }
}

/** Câu báo cho khách và nhân viên: lấy ảnh ở máy nào, máy nào cần xem lại. */
export function poolNote(r: SheetResult): { guest: string; staff?: string } {
  const to = Object.entries(r.sent).map(([n, c]) => (Object.keys(r.sent).length > 1 ? `${n} (${c} tờ)` : n))
  const bad = Object.entries(r.skipped).map(([n, why]) => `${n}: ${why}`)
  // Nói luôn trên màn hình booth, vì nhân viên tại chỗ không thấy báo lỗi ở trang quản lý từ xa.
  const ask = bad.length ? `. Nhờ nhân viên xem máy ${bad.join('; ')}` : ''
  return { guest: `Ảnh in ở máy ${to.join(' và ')}${ask}`, ...(bad.length ? { staff: `Máy in A4 cần xem lại. ${bad.join('; ')}` } : {}) }
}

/** Trạng thái hàng in trên Mac từ `lpstat -o` và `lpoptions -p`. */
export function parseCupsState(jobs: string, options: string, name: string): QueueState {
  const ids = jobs.split(/\r?\n/).map((l) => l.split(/\s+/)[0]).filter((id) => id.startsWith(`${name}-`))
  ids.sort((a, b) => Number(a.slice(name.length + 1)) - Number(b.slice(name.length + 1)))
  const opt = (k: string): string => new RegExp(`(?:^|\\s)${k}=(\\S+)`).exec(options)?.[1] ?? ''
  if (opt('printer-state') === '5' || opt('printer-is-accepting-jobs') === 'false') return { jobs: ids, problem: 'hàng in đang tạm dừng' }
  // Lý do lỗi của lần in trước còn nằm lại khi máy rảnh, nên chỉ tính khi đang có lệnh chờ.
  const why = ids.length ? cupsProblem(opt('printer-state-reasons')) : undefined
  return { jobs: ids, ...(why ? { problem: why } : {}) }
}

function cupsProblem(reasons: string): string | undefined {
  const known: [RegExp, string][] = [
    [/media-(empty|needed)/, 'hết giấy'],
    [/media-jam/, 'kẹt giấy'],
    [/cover-open|door-open/, 'nắp đang mở'],
    [/marker-supply-empty/, 'hết mực'],
    [/offline|shutdown|connecting-to-device|timed-out/, 'máy tắt hoặc mất kết nối']
  ]
  return known.find(([re]) => re.test(reasons))?.[1]
}
