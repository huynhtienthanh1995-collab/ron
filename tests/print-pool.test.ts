import { describe, expect, it, vi } from 'vitest'
import { MaybePrinted, parseCupsState, poolNote, PrintPool, STUCK_MS, type QueueState } from '../src/main/print-pool'

vi.mock('electron', () => ({ BrowserWindow: class {}, app: {}, ipcMain: {}, nativeImage: {} }))
const { a4Printers } = await import('../src/main/remote-run')

const T530 = 'T530'
const T226 = 'T226'
function rig(q: Record<string, QueueState> = {}) {
  const state: Record<string, QueueState> = { [T530]: { jobs: [] }, [T226]: { jobs: [] }, ...q }
  let time = 0
  const log: string[] = []
  const pool = new PrintPool(async () => structuredClone(state), () => time)
  const send = async (n: string): Promise<void> => void log.push(n)
  return { pool, state, log, send, tick: (ms: number) => (time += ms), print: (copies = 1, f = send) => pool.print([T530, T226], copies, f) }
}

describe('in song song hai máy A4', () => {
  it('hai máy rảnh thì luân phiên, nhiều bản thì chia đều', async () => {
    const r = rig()
    for (let i = 0; i < 4; i++) await r.print()
    expect(r.log).toEqual([T530, T226, T530, T226])
    expect((await r.print(4)).sent).toEqual({ [T530]: 2, [T226]: 2 })
  })

  it('máy ít việc hơn nhận tờ mới, kể cả khi lệnh gửi cùng lúc', async () => {
    const r = rig({ [T530]: { jobs: ['7', '8'] } })
    await r.print(2)
    expect(r.log).toEqual([T226, T226])
    const two = rig()
    await Promise.all([two.print(), two.print()])
    expect(two.log.sort()).toEqual([T226, T530])
  })

  it('máy tắt hoặc hết giấy thì mọi tờ sang máy kia và có báo', async () => {
    const r = rig({ [T226]: { jobs: [], problem: 'hết giấy' } })
    const x = await r.print(3)
    expect(x.sent).toEqual({ [T530]: 3 })
    expect(poolNote(x)).toEqual({ guest: 'Ảnh in ở máy T530. Nhờ nhân viên xem máy T226: hết giấy', staff: 'Máy in A4 cần xem lại. T226: hết giấy' })
  })

  it('cả hai máy báo lỗi thì vẫn gửi, không làm mất tờ', async () => {
    const r = rig({ [T226]: { jobs: ['1'], problem: 'kẹt giấy' }, [T530]: { jobs: [], problem: 'hết giấy' } })
    expect((await r.print()).sent).toEqual({ [T530]: 1 })
  })

  it('gửi lỗi thì thử máy kia đúng một lần, lỗi cả hai thì báo lỗi', async () => {
    const r = rig()
    const x = await r.print(2, async (n) => { if (n === T226) throw new Error('mất cáp'); r.log.push(n) })
    expect(x).toMatchObject({ sent: { [T530]: 2 }, skipped: { [T226]: 'mất cáp' } })
    expect(x.error).toBeUndefined()
    expect(r.log).toEqual([T530, T530])
    const all = await r.print(2, async () => { throw new Error('hỏng') })
    expect(all).toMatchObject({ sent: {}, error: 'hỏng' })
    // Lỗi xong không để lại "đang gửi" làm lệch lần chia sau.
    r.log.length = 0
    await r.print(2)
    expect(r.log.sort()).toEqual([T226, T530])
  })

  it('máy phản hồi chậm nhưng có thể đã in: không gửi lại tờ đó sang máy kia', async () => {
    const r = rig()
    const x = await r.print(2, async (n) => { r.log.push(n); if (n === T226) throw new MaybePrinted('chậm') })
    expect(r.log.sort()).toEqual([T226, T530])
    expect(x).toMatchObject({ sent: { [T530]: 1, [T226]: 1 }, skipped: { [T226]: 'chậm' } })
    expect(x.error).toBeUndefined()
  })

  it('lệnh đầu hàng đứng yên quá lâu thì coi là kẹt, chạy lại thì dùng lại', async () => {
    const r = rig({ [T226]: { jobs: ['5'] }, [T530]: { jobs: ['1', '2', '3'] } })
    await r.print()
    expect(r.log).toEqual([T226])
    r.state[T530].jobs = ['2', '3', '4']
    r.tick(STUCK_MS)
    expect((await r.print()).skipped[T226]).toContain('đứng yên')
    expect(r.log.at(-1)).toBe(T530)
    r.state[T226].jobs = []
    await r.print()
    expect(r.log.at(-1)).toBe(T226)
  })

  it('không đọc được hàng chờ thì vẫn in, luân phiên hai máy', async () => {
    const log: string[] = []
    const pool = new PrintPool(async () => { throw new Error('lỗi') })
    for (let i = 0; i < 2; i++) await pool.print([T530, T226], 1, async (n) => void log.push(n))
    expect(log).toEqual([T530, T226])
  })

  it('đọc trạng thái hàng in trên Mac', () => {
    const jobs = 'T530-10 a 1024 Sat\nT530-9 a 1024 Sat\nT530B-3 a 1 Sat'
    expect(parseCupsState(jobs, 'printer-state=4 printer-state-reasons=media-empty-error printer-is-accepting-jobs=true', T530)).toEqual({ jobs: ['T530-9', 'T530-10'], problem: 'hết giấy' })
    // Báo offline cũ còn nằm lại khi máy rảnh không được tính là lỗi.
    expect(parseCupsState('', 'printer-state=3 printer-state-reasons=offline-report', T530)).toEqual({ jobs: [] })
    expect(parseCupsState('', 'printer-state=5', T530).problem).toBeTruthy()
  })

  it('chỉ chia khi đã chọn hai máy A4 khác nhau', () => {
    const p = { enabled: true, name: 'DNP', sizes: { A4: { name: T530, devmode: 'a' } } }
    expect(a4Printers(p)).toHaveLength(1)
    expect(a4Printers({ ...p, a4Second: { name: T226, devmode: 'b' } })).toEqual([{ name: T530, devmode: 'a' }, { name: T226, devmode: 'b' }])
    expect(a4Printers({ ...p, a4Second: { name: T530 } })).toHaveLength(1)
    // Chưa chọn máy A4 thứ nhất thì không được chia ra máy DNP khổ 4x6.
    expect(a4Printers({ enabled: true, name: 'DNP', a4Second: { name: T226 } })).toEqual([{ name: 'DNP' }])
  })
})
