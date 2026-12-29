import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'
// @ts-expect-error file .mjs không có kiểu
import { cpuTemp, createCalm } from '../server/calm.mjs'

afterEach(() => void vi.useRealTimers())

it('đọc nhiệt độ CPU, bỏ qua ổ đĩa và số vô lý; không có thì trả về null', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ron-nhiet-'))
  const put = (d: string, files: object) => {
    fs.mkdirSync(path.join(dir, d), { recursive: true })
    for (const [n, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, d, n), `${v}\n`)
  }
  expect(cpuTemp(dir)).toBeNull()
  put('hwmon/hwmon0', { name: 'drivetemp', temp1_input: 99000 })
  expect(cpuTemp(dir)).toBeNull()
  put('hwmon/hwmon1', { name: 'k10temp', temp1_input: 61500, temp2_input: 0 })
  put('thermal/thermal_zone0', { type: 'x86_pkg_temp', temp: 64200 })
  expect(cpuTemp(dir)).toBe(64)
  fs.rmSync(dir, { recursive: true })
})

it('nóng tới 80 độ thì nghỉ, chỉ làm tiếp khi xuống 70; tạm dừng tay luôn được giữ', () => {
  vi.useFakeTimers()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  let [c, held]: [number | null, boolean] = [60, false]
  const calm = createCalm({ temp: () => c, held: () => held, hold: (on: boolean) => (held = on) })
  const at = (n: number | null) => {
    c = n
    vi.advanceTimersByTime(6000)
    return calm.blocked()
  }
  expect([60, 79, 80, 75, 71, 70, 79].map(at)).toEqual([false, false, true, true, true, false, false])
  expect(at(null)).toBe(false)
  calm.hold(true)
  expect(at(50)).toBe(true)
})
