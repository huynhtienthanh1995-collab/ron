import { describe, expect, it } from 'vitest'
import { friendlyError } from '../src/renderer/src/lib/errors'

describe('câu báo lỗi cho khách', () => {
  it('bỏ phần kỹ thuật', () => {
    expect(friendlyError(new Error("Error invoking remote method 'camera:capture': Error: EDSDK 0x00008D01 (không lấy nét được)"))).toBe('Không lấy nét được')
    expect(friendlyError(new Error("Error invoking remote method 'camera:props': Error: Chưa kết nối máy ảnh"))).toBe('Chưa kết nối máy ảnh')
    expect(friendlyError(new Error('Chưa kết nối: EDSDK 0x00000080'))).toBe('Chưa kết nối')
  })
})
