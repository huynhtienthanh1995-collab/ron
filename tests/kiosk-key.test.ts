import { describe, expect, it } from 'vitest'
import { isKioskKey } from '../src/main/kiosk-key'

const key = (key: string, mods = {}): Parameters<typeof isKioskKey>[0] => ({ key, control: false, meta: false, alt: false, shift: false, ...mods })

describe('phím tắt kiosk', () => {
  it('nhận F11 trên mọi máy', () => {
    expect(isKioskKey(key('F11'), 'win32')).toBe(true)
    expect(isKioskKey(key('F11'), 'darwin')).toBe(true)
    expect(isKioskKey(key('F11', { alt: true }), 'win32')).toBe(false)
  })
  it('Control + Command + F chỉ dùng trên Mac', () => {
    const f = key('f', { control: true, meta: true })
    expect(isKioskKey(f, 'darwin')).toBe(true)
    expect(isKioskKey(f, 'win32')).toBe(false)
    expect(isKioskKey(key('f'), 'darwin')).toBe(false)
  })
})
